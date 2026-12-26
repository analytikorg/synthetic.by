const dark = matchMedia("(prefers-color-scheme: dark)");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const caches = new WeakMap();

function paths(lines, closed = false) {
  const shape = new Path2D();
  for (const points of lines) {
    if (points.length < (closed ? 6 : 4)) continue;
    shape.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) shape.lineTo(points[i], points[i + 1]);
    if (closed) shape.closePath();
  }
  return shape;
}

const polygonPath = polygons => paths(polygons.flat(), true);

function mapPaths(data) {
  const cached = caches.get(data);
  if (cached) return cached;
  const result = {};
  for (const type of ["major", "street", "bridge", "rail", "river"]) result[type] = paths(data[type]);
  for (const type of ["green", "water", "fabric"]) result[type] = polygonPath(data[type]);
  caches.set(data, result);
  return result;
}

function insideRing(x, y, ring) {
  let inside = false;
  for (let a = 0, b = ring.length - 2; a < ring.length; b = a, a += 2) {
    const [ax, ay, bx, by] = [ring[a], ring[a + 1], ring[b], ring[b + 1]];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

const contains = ({ shape }, x, y) => shape.some(poly => insideRing(x, y, poly[0]) &&
  !poly.slice(1).some(ring => insideRing(x, y, ring)));

function paletteFor(stage) {
  const style = getComputedStyle(stage);
  return {
    base: style.getPropertyValue("--map-base").trim(),
    intensities: Array.from({ length: 5 }, (_, i) => style.getPropertyValue(`--count-${i}`).trim()),
    ink: style.getPropertyValue("--map-ink").trim(),
    ...(dark.matches ? {
      fabric: "#3d443d", park: "#293d34", street: "#485049", roadEdge: "#686e62",
      road: "#555c50", water: "#2c4b50", rail: "#62645d", label: "#c5cfc4", district: "#8fa794",
    } : {
      fabric: "#d7dcd3", park: "#d8e6d9", street: "#fafbf7", roadEdge: "#c8cfc4",
      road: "#fffefa", water: "#c7dce0", rail: "#9ba396", label: "#505b51", district: "#607d67",
    }),
  };
}

export function cityMap({ canvas, markerLayer, tooltip, popover, ruler, meter, onView, onRegion, onHouse, onPoint }) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");
  const stage = canvas.parentElement;
  let scene;
  let map;
  let palette = paletteFor(stage);
  let items = [];
  let points = [];
  let width = 0;
  let height = 0;
  let density = 1;
  let camera;
  let active;
  let changed = 0;
  let zoomFactor = 1;
  let animation = 0;
  let hovered = null;
  let selectedPoint = null;
  let drag = null;
  let suppressClick = false;

  function frame(bounds, ratio = 1) {
    const [x0, y0, x1, y1] = bounds;
    const inset = width < 500 ? 18 : 34;
    return {
      x: (x0 + x1) / 2,
      y: (y0 + y1) / 2,
      scale: Math.max(.002, Math.min((width - inset) / Math.max(x1 - x0, 1), (height - inset) / Math.max(y1 - y0, 1))) * ratio,
    };
  }

  function resize() {
    const rect = stage.getBoundingClientRect();
    const positioned = Boolean(camera);
    width = Math.round(rect.width);
    height = Math.round(rect.height);
    density = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    if (!scene || !width || !height) return;
    stopMotion();
    const fitted = frame(scene.bounds, zoomFactor);
    if (positioned && active) {
      fitted.x = active.x;
      fitted.y = active.y;
    }
    active = camera = fitted;
    draw();
  }

  function stopMotion() {
    cancelAnimationFrame(animation);
    stage.dataset.moving = "false";
  }

  function move(view, animate = true) {
    stopMotion();
    hovered = null;
    active = view;
    if (!camera || !width || reduced.matches || !animate) {
      camera = view;
      draw();
      return;
    }
    const from = camera;
    const began = performance.now();
    stage.dataset.moving = "true";
    function step(time) {
      const t = Math.min((time - began) / 420, 1);
      const ease = 1 - (1 - t) ** 3;
      camera = {
        x: from.x + (view.x - from.x) * ease,
        y: from.y + (view.y - from.y) * ease,
        scale: from.scale * (view.scale / from.scale) ** ease,
      };
      draw();
      if (t < 1) animation = requestAnimationFrame(step);
      else stage.dataset.moving = "false";
    }
    animation = requestAnimationFrame(step);
  }

  function announce() {
    const canDrag = scene.mode !== "city" || zoomFactor > 1;
    stage.dataset.draggable = String(canDrag);
    onView({ zoomIn: zoomFactor < 3.2, zoomOut: zoomFactor > 1, panned: changed > 0 });
  }

  function transform() {
    const { x, y, scale } = camera;
    return { left: width / 2 - x * scale, top: height / 2 - y * scale, scale };
  }

  function tint(count, maximum) {
    return palette.intensities[Math.min(4, Math.ceil(count * 4 / Math.max(maximum, 1)))];
  }

  function fill(shape, color) {
    ctx.fillStyle = color;
    ctx.fill(shape, "evenodd");
  }

  function stroke(shape, color, size) {
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.stroke(shape);
  }

  function drawLabels(scale, left, top) {
    if (scene.mode === "points") return;
    const accepted = [];
    for (const [label, x, y] of scene.data.labels) {
      const sx = left + x * scale;
      const sy = top + y * scale;
      const margin = width < 500 ? 24 : 43;
      if (sx < margin || sx > width - margin || sy < 18 || sy > height - 12) continue;
      if (accepted.some(([px, py]) => Math.abs(px - sx) < 70 && Math.abs(py - sy) < 18)) continue;
      accepted.push([sx, sy]);
      ctx.font = `500 ${(width < 500 ? 9 : 11) / scale}px "Golos Text", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.strokeStyle = palette.base;
      ctx.fillStyle = palette.label;
      ctx.lineWidth = 2.8 / scale;
      ctx.strokeText(label, x, y);
      ctx.fillText(label, x, y);
    }
  }

  function placeMarker(button, x, y) {
    button.hidden = x < 5 || x > width - 5 || y < 5 || y > height - 5;
    if (!button.hidden) {
      button.style.left = `${x}px`;
      button.style.top = `${y}px`;
    }
  }

  function showTooltip(text, x, y) {
    tooltip.hidden = false;
    if (tooltip.textContent !== text) tooltip.textContent = text;
    tooltip.style.left = `${clamp(x - tooltip.offsetWidth / 2, 8, Math.max(8, width - tooltip.offsetWidth - 8))}px`;
    tooltip.style.top = `${y < 46 ? y + 15 : y - tooltip.offsetHeight - 13}px`;
  }

  function positionPopover() {
    if (popover.hidden) return;
    const item = points.find(p => p.model.id === selectedPoint);
    if (!item) return;
    if (item.button.hidden) {
      popover.style.visibility = "hidden";
      return;
    }
    popover.style.visibility = "";
    const x = item.x;
    const y = item.y;
    const w = popover.offsetWidth;
    const right = x + 17 + w <= width - 7;
    const leftSide = x - w - 17 >= 7;
    let left, top;
    if (right || leftSide) {
      popover.style.maxHeight = `${height - 14}px`;
      left = right ? x + 17 : x - w - 17;
      top = y - Math.min(34, popover.offsetHeight / 3);
    } else {
      const below = height - y - 24;
      const above = y - 24;
      const placeBelow = below >= above;
      popover.style.maxHeight = `${Math.max(85, placeBelow ? below : above)}px`;
      left = x - w / 2;
      top = placeBelow ? y + 17 : y - popover.offsetHeight - 17;
    }
    const h = popover.offsetHeight;
    popover.style.left = `${clamp(left, 7, Math.max(7, width - w - 7))}px`;
    popover.style.top = `${clamp(top, 7, Math.max(7, height - h - 7))}px`;
  }

  function positionPoints(left, top, scale) {
    if (!points.length) return;
    const [hx, hy] = scene.house.center;
    const cx = left + hx * scale;
    const cy = top + hy * scale;
    const columns = Math.min(Math.max(1, Math.floor((width - 32) / 29)), Math.ceil(Math.sqrt(points.length * 1.25)));
    const rows = Math.ceil(points.length / columns);
    const pitch = Math.min(30, (height - 35) / Math.max(rows, 1));
    for (let i = 0; i < points.length; i++) {
      const row = Math.floor(i / columns);
      const rowSize = Math.min(columns, points.length - row * columns);
      const x = cx + (i % columns - (rowSize - 1) / 2) * pitch;
      const y = cy + (row - (rows - 1) / 2) * pitch;
      Object.assign(points[i], { x, y });
      placeMarker(points[i].button, x, y);
    }
    positionPopover();
  }

  function draw() {
    if (!scene || !camera || !width || !height) return;
    const { left, top, scale } = transform();
    ctx.setTransform(density, 0, 0, density, 0, 0);
    ctx.fillStyle = palette.base;
    ctx.fillRect(0, 0, width, height);
    ctx.translate(left, top);
    ctx.scale(scale, scale);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    fill(map.green, palette.park);
    stroke(map.street, palette.street, 3.2);
    stroke(map.major, palette.roadEdge, 10.5);
    stroke(map.major, palette.road, 8);
    stroke(map.rail, palette.rail, 2.3);
    fill(map.fabric, palette.fabric);
    stroke(map.river, palette.water, 10);
    fill(map.water, palette.water);
    stroke(map.bridge, palette.roadEdge, 11);
    stroke(map.bridge, palette.road, 7.5);

    if (scene.mode === "city") {
      for (const item of items) {
        const hot = item.model.id === hovered;
        ctx.globalAlpha = hot ? .44 : .22;
        fill(item.path, tint(item.model.count, scene.maximum));
        ctx.globalAlpha = 1;
        stroke(item.path, hot ? palette.ink : palette.district, (hot ? 1.6 : .88) / scale);
      }
    } else {
      stroke(scene.regionPath, palette.district, 1 / scale);
      if (scene.housePath) {
        fill(scene.housePath, tint(scene.house.count, scene.maximum));
        stroke(scene.housePath, palette.ink, 1.8 / scale);
      }
    }
    drawLabels(scale, left, top);

    let show = false;
    for (const item of items) {
      const { model, button, path } = item;
      const [x, y] = model.center;
      const px = left + x * scale;
      const py = top + y * scale;
      placeMarker(button, px, py);
      if (button.hidden) continue;
      const hot = hovered === model.id;
      if (scene.mode === "houses") {
        const color = tint(model.count, scene.maximum);
        fill(path, color);
        const dot = new Path2D();
        const radius = (model.count ? 3.2 + Number(hot) * 1.5 : 2) / scale;
        dot.arc(x, y, radius, 0, Math.PI * 2);
        fill(dot, color);
        stroke(dot, hot ? palette.ink : palette.base, (hot ? 1.5 : .55) / scale);
      }
      if (hot) {
        showTooltip(`${model.title} · n = ${model.count.toLocaleString("ru-BY")}`, px, py);
        show = true;
      }
    }
    if (!show) tooltip.hidden = true;
    positionPoints(left, top, scale);
    const desired = 84 * meter / scale;
    const options = [25, 50, 100, 250, 500, 1000, 2000, 5000];
    const distance = options.filter(n => n <= desired).at(-1) ?? options[0];
    const text = distance >= 1000 ? `${distance / 1000} км` : `${distance} м`;
    if (ruler.textContent !== text) ruler.textContent = text;
    ruler.style.setProperty("--ruler-width", `${distance / meter * scale}px`);
  }

  function marker(model, mode) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = mode === "city" ? "district-marker" : "house-marker";
    if (mode === "city") button.textContent = model.short;
    button.setAttribute("aria-label", `${model.title}, n = ${model.count}`);
    const focus = id => { hovered = id; draw(); };
    button.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") focus(model.id); });
    button.addEventListener("pointerleave", () => focus(null));
    button.addEventListener("focus", () => focus(model.id));
    button.addEventListener("blur", () => focus(null));
    button.addEventListener("click", event => (mode === "city" ? onRegion : onHouse)(model, event.detail === 0));
    return { model, button, path: polygonPath(model.shape) };
  }

  function pointMarker(model) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "point-marker";
    button.setAttribute("aria-label", `Респондент № ${model.number}, возраст ${model.age}`);
    button.setAttribute("aria-controls", "profile");
    button.setAttribute("aria-expanded", String(selectedPoint === model.id));
    button.addEventListener("click", event => onPoint(model, event.detail === 0));
    return { model, button };
  }

  function setScene(next, refit = true) {
    scene = {
      ...next,
      regionPath: next.region && polygonPath(next.region.shape),
      housePath: next.house && polygonPath(next.house.shape),
    };
    map = mapPaths(scene.data);
    selectedPoint = scene.selectedPoint;
    items = scene.models.map(model => marker(model, scene.mode));
    points = scene.profiles.map(pointMarker);
    markerLayer.replaceChildren(...items.map(item => item.button), ...points.map(point => point.button));
    markerLayer.setAttribute("aria-label", scene.mode === "city" ? "Районы на карте" : scene.mode === "houses" ? "Дома на карте" : "Точки респондентов");
    if (refit) {
      zoomFactor = 1;
      changed = 0;
      move(frame(scene.bounds));
    } else {
      draw();
    }
    announce();
  }

  function selectPoint(id) {
    selectedPoint = id;
    for (const point of points) point.button.setAttribute("aria-expanded", String(point.model.id === id));
    positionPopover();
  }

  function zoomBy(factor) {
    if (!scene || !active) return;
    zoomFactor = clamp(zoomFactor * factor, 1, 3.2);
    const next = frame(scene.bounds, zoomFactor);
    if (zoomFactor === 1) changed = 0;
    move(next);
    announce();
  }

  function pan(dx, dy, start = camera) {
    if (!start) return;
    const [x0, y0, x1, y1] = scene.bounds;
    camera = active = {
      x: clamp(start.x - dx / start.scale, x0, x1),
      y: clamp(start.y - dy / start.scale, y0, y1),
      scale: start.scale,
    };
    changed++;
    draw();
  }

  stage.addEventListener("pointerdown", event => {
    suppressClick = false;
    if (event.button !== 0 || !scene || stage.dataset.moving === "true" || stage.dataset.draggable !== "true" || event.target !== canvas) return;
    stopMotion();
    active = camera;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, camera };
  });
  stage.addEventListener("pointermove", event => {
    if (event.pointerId === drag?.id) {
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!suppressClick && Math.hypot(dx, dy) < 4) return;
      if (!suppressClick) {
        suppressClick = true;
        hovered = null;
        stage.setPointerCapture(event.pointerId);
        stage.dataset.dragging = "true";
        announce();
      }
      pan(dx, dy, drag.camera);
      return;
    }
    if (event.target !== canvas || !scene || scene.mode !== "city" || event.pointerType !== "mouse") return;
    const rect = stage.getBoundingClientRect();
    const { left, top, scale } = transform();
    const hit = items.find(item => contains(item.model, (event.clientX - rect.x - left) / scale, (event.clientY - rect.y - top) / scale));
    if (hovered !== (hit?.model.id ?? null)) {
      hovered = hit?.model.id ?? null;
      draw();
    }
  });
  function release() {
    drag = null;
    stage.dataset.dragging = "false";
    if (scene) announce();
  }
  stage.addEventListener("pointerup", release);
  stage.addEventListener("pointercancel", release);
  stage.addEventListener("lostpointercapture", release);
  stage.addEventListener("pointerleave", () => {
    if (!suppressClick && drag) release();
    if (hovered !== null) { hovered = null; draw(); }
  });
  canvas.addEventListener("click", event => {
    if (suppressClick || stage.dataset.moving === "true" || !scene || scene.mode !== "city") return;
    const rect = stage.getBoundingClientRect();
    const { left, top, scale } = transform();
    const hit = items.find(item => contains(item.model, (event.clientX - rect.x - left) / scale, (event.clientY - rect.y - top) / scale));
    if (hit) onRegion(hit.model, false);
  });
  stage.addEventListener("keydown", event => {
    if (event.target !== stage || stage.dataset.draggable !== "true") return;
    const delta = { ArrowLeft: [36, 0], ArrowRight: [-36, 0], ArrowUp: [0, 36], ArrowDown: [0, -36] }[event.key];
    if (!delta) return;
    event.preventDefault();
    stopMotion();
    pan(...delta);
    announce();
  });

  document.fonts.ready.then(draw);
  new ResizeObserver(resize).observe(stage);
  new ResizeObserver(positionPopover).observe(popover);
  dark.addEventListener("change", () => { palette = paletteFor(stage); draw(); });
  return { setScene, selectPoint, zoomBy, pointButton: id => points.find(p => p.model.id === id)?.button };
}
