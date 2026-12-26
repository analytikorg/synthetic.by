"""Pack the OpenStreetMap Minsk area for the static atlas.

Run with osmium and shapely installed:
  python tools/build-minsk-map.py belarus-latest.osm.pbf
  node tools/index-minsk-map.mjs
"""

from collections import defaultdict
import json
from pathlib import Path
import sys

import osmium
from shapely import union_all
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import polygonize
from shapely.strtree import STRtree


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "research/map/city-data"
CITY = 59195
DISTRICTS = [
    (59249, "central", "Центральный"),
    (59250, "soviet", "Советский"),
    (59252, "pervomaisky", "Первомайский"),
    (59257, "partizansky", "Партизанский"),
    (59209, "zavodsky", "Заводской"),
    (59202, "leninsky", "Ленинский"),
    (59199, "oktyabrsky", "Октябрьский"),
    (59208, "moskovsky", "Московский"),
    (59246, "frunzensky", "Фрунзенский"),
]
METERS_PER_UNIT = 4
WEST, NORTH = 27.35, 54.0
X_SCALE = 65540 / METERS_PER_UNIT
Y_SCALE = 111132 / METERS_PER_UNIT
AREAS = [(27.346, 53.77, 27.81, 53.998), (27.87, 53.82, 28.108, 53.99)]
MAJOR = {"trunk", "primary", "secondary", "tertiary", "trunk_link", "primary_link", "secondary_link"}
STREET = {"residential", "unclassified", "living_street", "service", "pedestrian"}
HOMES = {"apartments", "residential", "dormitory", "house", "detached", "semidetached_house", "terrace"}


def project(lon, lat):
    return ((lon - WEST) * X_SCALE, (NORTH - lat) * Y_SCALE)


def name(tags):
    return tags.get("name:ru") or tags.get("name") or ""


def allowed(lon, lat):
    return any(w <= lon <= e and s <= lat <= n for w, s, e, n in AREAS)


def pack(points):
    rounded = []
    for point in points:
        coord = tuple(round(v) for v in point)
        if not rounded or rounded[-1] != coord:
            rounded.append(coord)
    return [v for coord in rounded for v in coord]


def parts(shape, kind):
    if shape.is_empty:
        return
    if shape.geom_type == kind:
        yield shape
    elif hasattr(shape, "geoms"):
        for child in shape.geoms:
            yield from parts(child, kind)


def shapes(geometry, tolerance=0):
    geometry = geometry.simplify(tolerance, preserve_topology=True)
    return [
        [pack(polygon.exterior.coords), *[pack(ring.coords) for ring in polygon.interiors]]
        for polygon in parts(geometry, "Polygon")
        if polygon.area >= 4
    ]


def extent(shape):
    return [round(v) for v in shape.bounds]


def load(pbf):
    keys = {CITY, *(relation for relation, _, _ in DISTRICTS)}
    boundaries = {}
    for relation in osmium.FileProcessor(pbf, osmium.osm.RELATION):
        if relation.id in keys:
            boundaries[relation.id] = [(m.ref, m.role) for m in relation.members if m.type == "w"]
    if keys != set(boundaries):
        raise ValueError(f"Missing administrative relations: {keys - set(boundaries)}")

    boundary_nodes = {way for members in boundaries.values() for way, _ in members}
    segments = {}
    lines = defaultdict(list)
    areas = defaultdict(list)
    candidates = []
    translated = {}
    for way in osmium.FileProcessor(pbf).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)):
        tags = way.tags
        highway = tags.get("highway")
        building = tags.get("building")
        natural = tags.get("natural")
        waters = tags.get("waterway") in {"river", "canal"}
        parks = tags.get("leisure") in {"park", "garden", "nature_reserve"} or tags.get("landuse") in {"forest", "recreation_ground"} or natural == "wood"
        rails = tags.get("railway") in {"tram", "rail", "light_rail"}
        if way.id not in boundary_nodes and not (highway in MAJOR | STREET or building or natural == "water" or waters or parks or rails):
            continue
        raw = [(n.lon, n.lat) for n in way.nodes if n.location.valid()]
        if len(raw) != len(way.nodes) or len(raw) < 2:
            continue
        if way.id not in boundary_nodes and not any(allowed(*point) for point in raw):
            continue
        points = [project(*point) for point in raw]
        if way.id in boundary_nodes:
            segments[way.id] = LineString(points)
        if highway and tags.get("name") and tags.get("name:ru"):
            translated[tags["name"]] = tags["name:ru"]
        if highway in MAJOR | STREET and tags.get("tunnel") not in {"yes", "building_passage", "culvert"} and tags.get("area") != "yes":
            kind = "bridge" if tags.get("bridge") not in (None, "no") else "major" if highway in MAJOR else "street"
            lines[kind].append(LineString(points))
        if waters and tags.get("tunnel") not in {"yes", "culvert"}:
            lines["river"].append(LineString(points))
        if rails and tags.get("tunnel") != "yes":
            lines["rail"].append(LineString(points))
        if len(points) < 4 or points[0] != points[-1] or not (building or parks or natural == "water"):
            continue
        poly = Polygon(points)
        if not poly.is_valid:
            poly = poly.buffer(0)
        if poly.is_empty or poly.area < 3:
            continue
        if building:
            areas["fabric"].append((way.id, poly))
            street = tags.get("addr:street") or tags.get("addr:place")
            number = tags.get("addr:housenumber")
            if building in HOMES and street and number and len(street) < 100 and len(number) < 16:
                candidates.append((way.id, street, tags.get("addr:street:ru"), number, tags.get("building:levels"), poly))
        elif natural == "water":
            areas["water"].append((way.id, poly))
        elif parks:
            areas["green"].append((way.id, poly))

    regions = {}
    for key, members in boundaries.items():
        outer = union_all(list(polygonize(segments[ref] for ref, role in members if role != "inner" and ref in segments)))
        inner = union_all(list(polygonize(segments[ref] for ref, role in members if role == "inner" and ref in segments)))
        boundary = outer.difference(inner)
        if boundary.is_empty:
            raise ValueError(f"Administrative boundary {key} has no polygons")
        regions[key] = boundary
    return regions, lines, areas, candidates, translated


def make_layers(lines, areas):
    line_indexes = {key: STRtree(values) for key, values in lines.items()}
    area_indexes = {key: STRtree([v[1] for v in values]) for key, values in areas.items()}

    def layers(view, overview=False):
        frame = box(*view)
        span = max(view[2] - view[0], view[3] - view[1])
        frame = frame.buffer(span * .12, join_style=2)
        tolerance = 7 if overview else 2
        result = {}
        for key in ("major", "street", "bridge", "rail", "river"):
            if key not in line_indexes or (overview and key == "street"):
                result[key] = []
                continue
            minimum = 15 if overview else 14 if key == "street" else 5
            result[key] = [
                coords
                for index in line_indexes[key].query(frame, predicate="intersects")
                for geom in parts(lines[key][index].intersection(frame).simplify(tolerance), "LineString")
                if geom.length >= minimum
                if len(coords := pack(geom.coords)) >= 4
            ]
        for key in ("green", "water", "fabric"):
            if key not in area_indexes or (overview and key == "fabric"):
                result[key] = []
                continue
            slots = area_indexes[key].query(frame, predicate="intersects")
            if key == "fabric":
                slots = sorted(slots, key=lambda i: (areas[key][i][0] * 2654435761) & 0xFFFFFFFF)[:1750]
            minimum = (950 if key == "green" else 80) if overview else 10
            result[key] = [
                ring_set
                for index in slots
                if areas[key][index][1].area >= minimum
                for ring_set in shapes(areas[key][index][1].intersection(frame), tolerance)
            ]
        return result

    return layers


def spaced_sample(items, preferred, limit):
    chosen = [v for v in items if v["id"] in preferred]
    rest = [v for v in items if v["id"] not in preferred]
    if not chosen and rest:
        chosen.append(rest.pop(0))
    def distance(a, b):
        return (a["center"][0] - b["center"][0])**2 + (a["center"][1] - b["center"][1])**2
    distances = [min(distance(v, other) for other in chosen) for v in rest]
    while rest and len(chosen) < limit:
        i = max(range(len(rest)), key=distances.__getitem__)
        last = rest.pop(i)
        distances.pop(i)
        chosen.append(last)
        distances = [min(old, distance(v, last)) for old, v in zip(distances, rest)]
    return sorted(chosen, key=lambda v: v["id"])


def write(filename, data):
    path = OUT / filename
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{filename}: {path.stat().st_size:,} bytes", flush=True)


def main(pbf):
    OUT.mkdir(exist_ok=True)
    regions, lines, areas, candidates, translated = load(pbf)
    print("Read OSM boundaries and", len(candidates), "residential address candidates", flush=True)
    city_main = max(parts(regions[CITY], "Polygon"), key=lambda p: p.area)
    district_parts = []
    districts = []
    for relation, slug, label in DISTRICTS:
        polygons = list(parts(regions[relation], "Polygon"))
        primary = [p for p in polygons if city_main.buffer(8).covers(p.representative_point())]
        remote = [p for p in polygons if p not in primary]
        chunks = []
        for part_id, title, components in [("main", "", primary), ("remote", "Сокол и аэропорт", remote)]:
            if not components:
                continue
            geometry = union_all(components)
            inner = geometry.representative_point()
            chunks.append({"id": part_id, "title": title, "bounds": extent(geometry), "center": [round(inner.x), round(inner.y)], "shape": shapes(geometry, 4)})
            district_parts.append((slug, part_id, geometry))
        districts.append({"id": slug, "title": f"{label} район", "parts": chunks})

    index = STRtree([p[2] for p in district_parts])
    grouped = defaultdict(list)
    used = set()
    for osm_id, street, russian, number, levels, poly in sorted(candidates, key=lambda c: c[0]):
        inside = poly.representative_point()
        address = f"{russian or translated.get(street, street)}, {number}"
        hits = index.query(inside, predicate="covered_by")
        if len(hits) == 0:
            continue
        slug, part_id, _ = district_parts[hits[0]]
        key = (slug, address.casefold())
        if key in used:
            continue
        rings = shapes(poly, .45)
        if not rings:
            continue
        used.add(key)
        grouped[slug, part_id].append({
            "id": f"osm-{osm_id}", "address": address, "bounds": extent(poly),
            "center": [round(inside.x), round(inside.y)], "shape": rings,
            "levels": min(20, int(levels)) if levels and levels.isdigit() else 4,
        })

    previous = json.loads((ROOT / "research/map/map-data/houses.geojson").read_bytes())
    preferred = {f["id"] for f in previous["features"]}
    layers = make_layers(lines, areas)
    settlements = [
        ["Ждановичи", 27.4297, 53.9479], ["Зелёный Луг", 27.6011, 53.9605],
        ["Уручье", 27.6887, 53.9437], ["Каменная Горка", 27.4331, 53.9068],
        ["Малиновка", 27.4560, 53.8534], ["Лошица", 27.5888, 53.8447],
        ["Шабаны", 27.7028, 53.8471], ["Серебрянка", 27.607, 53.862],
        ["Свислочь", 27.551, 53.938], ["Площадь Победы", 27.5757, 53.9108],
        ["Сокол", 27.9892, 53.8533], ["Национальный аэропорт", 28.0331, 53.8956],
    ]
    labels = [[label, *(round(v) for v in project(lon, lat))] for label, lon, lat in settlements]
    for slug, part_id, region in district_parts:
        view = extent(region)
        houses = spaced_sample(grouped[slug, part_id], preferred, 36 if part_id == "remote" else 124)
        packed = layers(view)
        packed.update({"bounds": view, "houses": houses, "labels": [item for item in labels if box(*view).covers(Point(item[1], item[2]))]})
        write(f"{slug}-{part_id}.json", packed)
        print(f"  {len(houses)} profiles-bearing addresses of {len(grouped[slug, part_id])} mapped", flush=True)

    view = extent(city_main)
    overview = layers(view, overview=True)
    overview.update({
        "bounds": view, "metersPerUnit": METERS_PER_UNIT, "districts": districts,
        "shape": shapes(city_main, 4),
        "labels": [item for item in labels if box(*view).covers(Point(item[1], item[2]))],
    })
    write("city.json", overview)


if __name__ == "__main__":
    main(sys.argv[1])
