const dark = matchMedia("(prefers-color-scheme: dark)");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function paths(lines, closed = false) {
  const path = new Path2D();
  for (const points of lines) {
    path.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) path.lineTo(points[i], points[i + 1]);
    if (closed) path.closePath();
  }
  return path;
}

function housePath(house) {
  return paths(house.polygons.flatMap(polygon => polygon.map(ring => ring.flat())), true);
}

function mapPaths(data) {
  return {
    street: paths(data.roads.street),
    major: paths(data.roads.major),
    bridge: paths(data.roads.bridge),
    path: paths(data.roads.path),
    rail: paths(data.rail),
    river: paths(data.river),
    buildings: paths(data.footprints, true),
    green: data.green.map(rings => paths(rings, true)),
    water: data.water.map(rings => paths(rings, true)),
  };
}

export function cityMap(canvas, markerLayer, tooltip, data, maxCount, onSelect, onView) {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable");
  const stage = canvas.parentElement;
  const ruler = stage.querySelector(".map-ruler");
  const [worldWidth, worldHeight] = data.viewport;
  const metersPerUnit = (data.bounds[3] - data.bounds[1]) * 111132 / worldHeight;
  const wholeCity = { x: worldWidth / 2, y: worldHeight / 2, zoom: 1 };
  const maxZoom = 6;
  const map = mapPaths(data);
  const items = data.houses.map(house => {
    const marker = document.createElement("button");
    marker.type = "button";
    marker.className = "house-marker";
    marker.dataset.house = house.id;
    marker.setAttribute("aria-controls", "house-detail");
    marker.addEventListener("pointerenter", event => {
      if (event.pointerType === "mouse") highlight(house.id);
    });
    marker.addEventListener("pointerleave", () => highlight(null));
    marker.addEventListener("focus", () => highlight(house.id));
    marker.addEventListener("blur", () => highlight(null));
    marker.addEventListener("click", () => onSelect(house.id));
    markerLayer.append(marker);
    return { house, marker, path: housePath(house) };
  });
  let camera = { ...wholeCity };
  let target = camera;
  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let animation = 0;
  let selected = null;
  let hovered = null;
  let drag = null;
  let counts = new Map();
  let palette;

  function readColors() {
    const style = getComputedStyle(stage);
    palette = {
      base: style.getPropertyValue("--map-base").trim(),
      intensity: Array.from({ length: 5 }, (_, i) => style.getPropertyValue(`--count-${i}`).trim()),
      ink: style.getPropertyValue("--map-ink").trim(),
      ...(dark.matches ? {
        fabric: "#3d443d", park: "#293d34", path: "#445247", street: "#485049", roadEdge: "#686e62",
        road: "#555c50", water: "#2c4b50", waterEdge: "#385b5f", rail: "#62645d", label: "#c5cfc4", parkLabel: "#a7bdac", waterLabel: "#9fc2c7",
      } : {
        fabric: "#d7dcd3", park: "#d8e6d9", path: "#c8d6ca", street: "#fafbf7", roadEdge: "#c8cfc4",
        road: "#fffefa", water: "#c7dce0", waterEdge: "#bed2d4", rail: "#9ba396", label: "#505b51", parkLabel: "#486855", waterLabel: "#3c6471",
      }),
    };
  }

  function scaleAt(zoom) {
    const padding = width < 500 ? 18 : 28;
    return Math.max(.01, Math.min((width - padding) / worldWidth, (height - padding) / worldHeight)) * zoom;
  }

  function fit(view) {
    const horizontal = Math.min(worldWidth / 2, width / (2 * scaleAt(view.zoom)));
    const vertical = Math.min(worldHeight / 2, height / (2 * scaleAt(view.zoom)));
    return {
      x: clamp(view.x, horizontal * .8, worldWidth - horizontal * .8),
      y: clamp(view.y, vertical * .8, worldHeight - vertical * .8),
      zoom: view.zoom,
    };
  }

  function resize() {
    const rect = stage.getBoundingClientRect();
    width = Math.round(rect.width);
    height = Math.round(rect.height);
    pixelRatio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    draw();
  }

  function fill(path, color, rule = "nonzero") {
    context.fillStyle = color;
    context.fill(path, rule);
  }

  function stroke(path, color, size) {
    context.strokeStyle = color;
    context.lineWidth = size;
    context.stroke(path);
  }

  function labels(scale, left, top) {
    const mobile = width < 490;
    for (const [name, x, y, kind] of data.labels) {
      if (left + x * scale < 30 || left + x * scale > width - 32 || top + y * scale < 38 || top + y * scale > height - 31) continue;
      if (mobile && scale < .5 && (kind === "road" || name === "Парк Янки Купалы" || name === "Октябрьская площадь")) continue;
      const size = kind === "road" ? 9 : mobile ? 10 : 12;
      context.font = `500 ${size / scale}px "Golos Text", system-ui, sans-serif`;
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.lineWidth = 3.2 / scale;
      context.strokeStyle = kind === "water" ? palette.water : palette.base;
      context.fillStyle = kind === "water" ? palette.waterLabel : kind === "park" ? palette.parkLabel : palette.label;
      context.strokeText(name, x, y);
      context.fillText(name, x, y);
    }
  }

  function showTooltip(item, left, top) {
    tooltip.hidden = false;
    const message = `${item.house.address} · n = ${counts.get(item.house.id) ?? 0}`;
    if (tooltip.textContent !== message) tooltip.textContent = message;
    tooltip.style.left = `${Math.max(8, Math.min(left - tooltip.offsetWidth / 2, width - tooltip.offsetWidth - 8))}px`;
    tooltip.style.top = `${top < 46 ? top + 14 : top - tooltip.offsetHeight - 13}px`;
  }

  function draw() {
    if (!width || !height) return;
    const scale = scaleAt(camera.zoom);
    const left = width / 2 - camera.x * scale;
    const top = height / 2 - camera.y * scale;
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.fillStyle = palette.base;
    context.fillRect(0, 0, width, height);
    context.translate(left, top);
    context.scale(scale, scale);
    context.lineJoin = "round";
    context.lineCap = "round";

    for (const path of map.green) fill(path, palette.park, "evenodd");
    if (camera.zoom > 1.25) stroke(map.path, palette.path, 1.25);
    stroke(map.street, palette.street, 3.05);
    stroke(map.major, palette.roadEdge, 8.6);
    stroke(map.major, palette.road, 6.7);
    stroke(map.rail, palette.rail, 1.4);
    fill(map.buildings, palette.fabric);
    stroke(map.river, palette.water, 7);
    for (const path of map.water) {
      fill(path, palette.water, "evenodd");
      stroke(path, palette.waterEdge, 1);
    }
    stroke(map.bridge, palette.roadEdge, 7.6);
    stroke(map.bridge, palette.road, 5.2);
    labels(scale, left, top);

    let activeTooltip = false;
    for (const item of items) {
      const { house, marker, path } = item;
      const x = house.center[0] * scale + left;
      const y = house.center[1] * scale + top;
      marker.hidden = x < 5 || x > width - 5 || y < 5 || y > height - 5;
      if (marker.hidden) continue;
      const count = counts.get(house.id) ?? 0;
      const emphasis = house.id === selected || house.id === hovered;
      const bucket = Math.min(4, Math.ceil(count * 4 / Math.max(maxCount, 1)));
      fill(path, palette.intensity[bucket], "evenodd");
      stroke(path, emphasis ? palette.ink : palette.base, (emphasis ? 1.7 : .85) / scale);
      if (camera.zoom <= 2.15 && count > 0) {
        const point = new Path2D();
        const radius = (2.65 + bucket * .43 + Number(emphasis)) / scale;
        point.arc(...house.center, radius, 0, Math.PI * 2);
        fill(point, palette.intensity[bucket]);
        stroke(point, emphasis ? palette.ink : palette.base, .8 / scale);
      }
      const [x0, y0, x1, y1] = house.bounds;
      marker.style.left = `${x}px`;
      marker.style.top = `${y}px`;
      marker.style.width = `${clamp((x1 - x0) * scale + 4, camera.zoom < 2 ? 15 : 24, 58)}px`;
      marker.style.height = `${clamp((y1 - y0) * scale + 4, camera.zoom < 2 ? 15 : 24, 58)}px`;
      if (hovered === house.id) {
        showTooltip(item, x, y);
        activeTooltip = true;
      }
    }
    if (!activeTooltip) tooltip.hidden = true;
    const approximateMeters = 100 / scale * metersPerUnit;
    const metric = approximateMeters < 140 ? 100 : approximateMeters < 350 ? 250 : 500;
    ruler.style.setProperty("--ruler-width", `${metric / metersPerUnit * scale}px`);
    const distance = `${metric} м`;
    if (ruler.textContent !== distance) ruler.textContent = distance;
  }

  function highlight(id) {
    hovered = id;
    draw();
  }

  function update(nextCounts, nextSelected) {
    counts = nextCounts;
    selected = nextSelected;
    for (const { house, marker } of items) {
      marker.setAttribute("aria-label", `${house.address}, n = ${counts.get(house.id) ?? 0}`);
      marker.setAttribute("aria-pressed", String(house.id === selected));
    }
    draw();
  }

  function announce() {
    stage.dataset.zoomed = String(target.zoom > 1);
    onView({ zoomIn: target.zoom < maxZoom, zoomOut: target.zoom > 1 });
  }

  function move(view) {
    cancelAnimationFrame(animation);
    target = view;
    hovered = null;
    announce();
    if (reduceMotion.matches || !width) {
      camera = { ...target };
      draw();
      return;
    }
    const from = { ...camera };
    const start = performance.now();
    function frame(time) {
      const t = Math.min(1, (time - start) / 420);
      const ease = 1 - (1 - t) ** 3;
      camera = {
        x: from.x + (target.x - from.x) * ease,
        y: from.y + (target.y - from.y) * ease,
        zoom: from.zoom + (target.zoom - from.zoom) * ease,
      };
      draw();
      if (t < 1) animation = requestAnimationFrame(frame);
    }
    animation = requestAnimationFrame(frame);
  }

  function focus(house) {
    move(house ? { x: house.center[0], y: house.center[1], zoom: Math.max(target.zoom, width < 490 ? 4.3 : 3.65) } : wholeCity);
  }

  function zoomBy(factor) {
    const zoom = clamp(target.zoom * factor, 1, maxZoom);
    move(zoom === 1 ? wholeCity : fit({ ...target, zoom }));
  }

  stage.addEventListener("pointerdown", event => {
    if (event.button !== 0 || camera.zoom <= 1 || event.target.closest("button")) return;
    cancelAnimationFrame(animation);
    target = camera;
    highlight(null);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, camera };
    stage.setPointerCapture(event.pointerId);
    stage.dataset.dragging = "true";
    announce();
  });
  stage.addEventListener("pointermove", event => {
    if (event.pointerId !== drag?.id) return;
    const scale = scaleAt(drag.camera.zoom);
    camera = fit({
      x: drag.camera.x - (event.clientX - drag.x) / scale,
      y: drag.camera.y - (event.clientY - drag.y) / scale,
      zoom: drag.camera.zoom,
    });
    target = camera;
    draw();
  });
  stage.addEventListener("lostpointercapture", () => {
    drag = null;
    stage.dataset.dragging = "false";
  });

  readColors();
  document.fonts.ready.then(draw);
  new ResizeObserver(resize).observe(stage);
  dark.addEventListener("change", () => {
    readColors();
    draw();
  });
  return { update, focus, zoomBy };
}
