import { contextBuildings, landmarks, mainRoads, parks, river, smallRoads, world } from "./data.mjs";

const dark = matchMedia("(prefers-color-scheme: dark)");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

function line(points, close = false) {
  const path = new Path2D();
  path.moveTo(...points[0]);
  for (const point of points.slice(1)) path.lineTo(...point);
  if (close) path.closePath();
  return path;
}

function smoothLine(points) {
  const path = new Path2D();
  path.moveTo(...points[0]);
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    path.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  path.lineTo(...points.at(-1));
  return path;
}

const streets = mainRoads.map(linePoints => smoothLine(linePoints));
const sideStreets = smallRoads.map(points => line(points));
const parkPaths = parks.map(points => line(points, true));
const fabric = new Path2D();
for (const polygon of contextBuildings) fabric.addPath(line(polygon, true));
const water = smoothLine(river);

function buildingPath(polygons) {
  const path = new Path2D();
  for (const polygon of polygons) {
    for (const ring of polygon) path.addPath(line(ring, true));
  }
  return path;
}

const wholeCity = { x: world.width / 2, y: world.height / 2, zoom: 1 };

export function cityMap(canvas, markerLayer, tooltip, houses, maxCount, onSelect) {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable");
  const stage = canvas.parentElement;
  const items = houses.map(house => {
    const marker = document.createElement("button");
    marker.type = "button";
    marker.className = "house-marker";
    marker.dataset.house = house.id;
    marker.setAttribute("aria-controls", "house-detail");
    marker.addEventListener("pointerenter", () => highlight(house.id));
    marker.addEventListener("pointerleave", () => highlight(null));
    marker.addEventListener("focus", () => highlight(house.id));
    marker.addEventListener("blur", () => highlight(null));
    marker.addEventListener("click", () => onSelect(house.id));
    markerLayer.append(marker);
    return { house, marker, path: buildingPath(house.polygons) };
  });
  let camera = { ...wholeCity };
  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let animation = 0;
  let selected = null;
  let hovered = null;
  let counts = new Map();
  let colors;

  function readColors() {
    const style = getComputedStyle(stage);
    colors = {
      base: style.getPropertyValue("--map-base").trim(),
      scale: Array.from({ length: 5 }, (_, i) => style.getPropertyValue(`--count-${i}`).trim()),
      ink: style.getPropertyValue("--map-ink").trim(),
      fabric: dark.matches ? "#343a31" : "#d9dcd2",
      park: dark.matches ? "#303b2e" : "#dce5d6",
      street: dark.matches ? "#383d34" : "#e3e3d8",
      roadEdge: dark.matches ? "#4c5146" : "#d7dace",
      road: dark.matches ? "#272d25" : "#f6f5ee",
      waterEdge: dark.matches ? "#4a5b59" : "#c0cec8",
      water: dark.matches ? "#37494a" : "#cfdbd6",
      label: dark.matches ? "#c4cbbd" : "#5c6559",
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

  function fill(path, color) {
    context.fillStyle = color;
    context.fill(path, "evenodd");
  }

  function stroke(path, color, size) {
    context.strokeStyle = color;
    context.lineWidth = size;
    context.stroke(path);
  }

  function label(name, x, y, scale) {
    const size = Math.max(width < 450 ? 9 : 11, Math.min(20 * scale, 15));
    context.font = `500 ${size / scale}px Inter, system-ui, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.lineWidth = 3.1 / scale;
    context.strokeStyle = colors.base;
    context.fillStyle = colors.label;
    context.strokeText(name, x, y);
    context.fillText(name, x, y);
  }

  function tooltipFor(item, left, top) {
    const count = counts.get(item.house.id) ?? 0;
    tooltip.hidden = false;
    const message = `${item.house.address} · n = ${count}`;
    if (tooltip.textContent !== message) tooltip.textContent = message;
    tooltip.style.left = `${Math.max(8, Math.min(left - tooltip.offsetWidth / 2, width - tooltip.offsetWidth - 8))}px`;
    tooltip.style.top = `${Math.max(8, top - tooltip.offsetHeight - 15)}px`;
  }

  function draw() {
    if (!width || !height) return;
    const padding = width < 450 ? 16 : 28;
    const scale = Math.min((width - padding) / world.width, (height - padding) / world.height) * camera.zoom;
    const left = width / 2 - camera.x * scale;
    const top = height / 2 - camera.y * scale;
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.fillStyle = colors.base;
    context.fillRect(0, 0, width, height);
    context.translate(left, top);
    context.scale(scale, scale);
    context.lineJoin = "round";
    context.lineCap = "round";
    for (const path of parkPaths) fill(path, colors.park);
    fill(fabric, colors.fabric);
    for (const path of sideStreets) stroke(path, colors.street, 4);
    for (const path of streets) {
      stroke(path, colors.roadEdge, 15);
      stroke(path, colors.road, 12);
    }
    stroke(water, colors.waterEdge, 32);
    stroke(water, colors.water, 29);
    for (const [name, x, y] of landmarks) label(name, x, y, scale);
    let activeTooltip = false;
    for (const item of items) {
      const { house, marker, path } = item;
      const count = counts.get(house.id) ?? 0;
      const emphasis = house.id === selected || house.id === hovered;
      const level = Math.min(4, Math.ceil(count * 4 / Math.max(maxCount, 1)));
      fill(path, colors.scale[level]);
      stroke(path, emphasis ? colors.ink : colors.base, (emphasis ? 2 : 1) / scale);
      const x = house.center[0] * scale + left;
      const y = house.center[1] * scale + top;
      marker.style.left = `${x}px`;
      marker.style.top = `${y}px`;
      marker.hidden = x < 0 || x > width || y < 0 || y > height;
      if (hovered === house.id && !marker.hidden) {
        tooltipFor(item, x, y);
        activeTooltip = true;
      }
    }
    if (!activeTooltip) tooltip.hidden = true;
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

  function focus(house) {
    cancelAnimationFrame(animation);
    hovered = null;
    const target = house ? { x: house.center[0], y: house.center[1], zoom: width < 450 ? 2.45 : 2.65 } : wholeCity;
    if (reduceMotion.matches || !width) {
      camera = { ...target };
      draw();
      return;
    }
    const from = { ...camera };
    const start = performance.now();
    function frame(time) {
      const t = Math.min(1, (time - start) / 520);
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

  readColors();
  new ResizeObserver(resize).observe(stage);
  dark.addEventListener("change", () => {
    readColors();
    draw();
  });
  return { update, focus };
}
