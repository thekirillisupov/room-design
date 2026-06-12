// 2D floor-plan editor: trace walls over the uploaded image, place doors and
// windows, calibrate the scale. All geometry is in image-pixel coordinates.

import {
  state, uid, emitChange, onChange, wallById, wallLength,
  pxToMeters, metersToPx, defaultWallThicknessPx, removeWall,
  DOOR, WINDOW, loadImage,
} from './state.js';
import { detectWalls } from './detect.js';
import { CATALOG } from './furniture.js';

const SNAP_PX = 12;          // screen px
const HIT_PX = 8;

let canvas, ctx, wrap, statusEl;
let view = { x: 0, y: 0, zoom: 1 };
let dpr = 1;

let tool = 'select';
let selection = null;        // {kind:'wall'|'opening', id}
let hover = { x: 0, y: 0 };  // world coords
let mouseScreen = { x: 0, y: 0 };

let drawingFrom = null;      // wall chain anchor {x,y}
let calibPoints = [];        // calibration clicks
let shiftDown = false;
let spaceDown = false;
let panning = null;          // {startX, startY, viewX, viewY}
let dragging = null;         // select-tool drag state

export function initEditor2d() {
  wrap = document.getElementById('canvas2d-wrap');
  canvas = document.getElementById('canvas2d');
  ctx = canvas.getContext('2d');
  statusEl = document.getElementById('status2d');

  new ResizeObserver(resize).observe(wrap);
  resize();

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('dblclick', () => { drawingFrom = null; render(); });

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', e => {
    if (e.key === 'Shift') shiftDown = false;
    if (e.code === 'Space') spaceDown = false;
  });

  // toolbar
  document.querySelectorAll('#toolbar-2d .tool-btn[data-tool]').forEach(btn => {
    btn.addEventListener('click', () => setTool(btn.dataset.tool));
  });
  document.getElementById('btn-detect').addEventListener('click', runDetection);
  document.getElementById('plan-input').addEventListener('change', e => {
    if (e.target.files[0]) loadPlanFile(e.target.files[0]);
    e.target.value = '';
  });

  // drag & drop a plan image
  wrap.addEventListener('dragover', e => e.preventDefault());
  wrap.addEventListener('drop', e => {
    e.preventDefault();
    const file = [...e.dataTransfer.files].find(f => f.type.startsWith('image/'));
    if (file) loadPlanFile(file);
  });

  // plan settings panel
  bindNumber('inp-wall-height', () => state.wallHeight, v => { state.wallHeight = v; });
  bindNumber('inp-wall-thick',
    () => Math.round(state.wallThicknessM * 100),
    v => { state.wallThicknessM = v / 100; });
  const opacityInp = document.getElementById('inp-img-opacity');
  opacityInp.value = state.imageOpacity;
  opacityInp.addEventListener('input', () => {
    state.imageOpacity = parseFloat(opacityInp.value);
    render();
  });
  document.getElementById('btn-del-sel').addEventListener('click', deleteSelection);

  onChange(what => {
    if (what === 'project') {
      selection = null;
      drawingFrom = null;
      calibPoints = [];
      syncPanel();
      fitView();
    } else if (what === 'restore') {
      // selection may reference deleted entities after undo/redo
      syncPanel();
    }
    render();
  });

  syncPanel();
  render();
}

function bindNumber(id, get, set) {
  const inp = document.getElementById(id);
  inp.value = get();
  inp.addEventListener('change', () => {
    const v = parseFloat(inp.value);
    if (Number.isFinite(v)) { set(v); emitChange('settings'); }
    inp.value = get();
  });
  onChange(() => { if (document.activeElement !== inp) inp.value = get(); });
}

async function loadPlanFile(file) {
  const dataUrl = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
  state.imageDataUrl = dataUrl;
  state.image = await loadImage(dataUrl);
  fitView();
  emitChange('image');
  setStatus('Plan loaded. Set the Scale, then trace walls with the Wall tool.');
}

function runDetection() {
  if (!state.image) {
    setStatus('Upload a floor plan image first.');
    return;
  }
  const found = detectWalls(state.image);
  if (!found.length) {
    setStatus('No walls detected — trace them manually with the Wall tool.');
    return;
  }
  state.walls.push(...found);
  emitChange('walls');
  setStatus(`Detected ${found.length} wall segments (experimental) — review and clean up with Select/Del.`);
}

// ---------- view transform ----------

function resize() {
  dpr = window.devicePixelRatio || 1;
  canvas.width = wrap.clientWidth * dpr;
  canvas.height = wrap.clientHeight * dpr;
  render();
}

const toScreen = p => ({ x: (p.x - view.x) * view.zoom, y: (p.y - view.y) * view.zoom });
const toWorld = p => ({ x: p.x / view.zoom + view.x, y: p.y / view.zoom + view.y });

function fitView() {
  let minX = 0, minY = 0, maxX = 1000, maxY = 700;
  if (state.image) {
    maxX = state.image.naturalWidth;
    maxY = state.image.naturalHeight;
  } else if (state.walls.length) {
    minX = Math.min(...state.walls.flatMap(w => [w.x1, w.x2]));
    maxX = Math.max(...state.walls.flatMap(w => [w.x1, w.x2]));
    minY = Math.min(...state.walls.flatMap(w => [w.y1, w.y2]));
    maxY = Math.max(...state.walls.flatMap(w => [w.y1, w.y2]));
  }
  const cw = wrap.clientWidth || 800, ch = wrap.clientHeight || 600;
  const pad = 40;
  view.zoom = Math.min((cw - pad * 2) / (maxX - minX || 1), (ch - pad * 2) / (maxY - minY || 1));
  view.zoom = Math.max(0.02, Math.min(view.zoom, 4));
  view.x = minX - (cw / view.zoom - (maxX - minX)) / 2;
  view.y = minY - (ch / view.zoom - (maxY - minY)) / 2;
}

function onWheel(e) {
  e.preventDefault();
  const factor = Math.exp(-e.deltaY * 0.0015);
  const before = toWorld({ x: e.offsetX, y: e.offsetY });
  view.zoom = Math.max(0.02, Math.min(8, view.zoom * factor));
  const after = toWorld({ x: e.offsetX, y: e.offsetY });
  view.x += before.x - after.x;
  view.y += before.y - after.y;
  render();
}

// ---------- tools ----------

export function setTool(t) {
  tool = t;
  drawingFrom = null;
  calibPoints = [];
  document.querySelectorAll('#toolbar-2d .tool-btn[data-tool]').forEach(btn =>
    btn.classList.toggle('active', btn.dataset.tool === t));
  canvas.classList.toggle('tool-select', t === 'select');
  const tips = {
    select: 'Click to select. Drag walls/endpoints/openings to move them.',
    wall: 'Click to start a wall, click again to finish. Esc ends the chain, Shift = free angle.',
    door: 'Click on a wall to place a door.',
    window: 'Click on a wall to place a window.',
    calibrate: 'Click two points over a known distance on the plan (e.g. a dimension line).',
  };
  setStatus(tips[t] ?? '');
  render();
}

function onKeyDown(e) {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (!document.getElementById('view-2d').classList.contains('active')) return;
  if (e.key === 'Shift') shiftDown = true;
  if (e.code === 'Space') { spaceDown = true; e.preventDefault(); }
  if (e.key === 'Escape') { drawingFrom = null; calibPoints = []; selection = null; syncPanel(); render(); }
  if (e.key === 'Delete' || e.key === 'Backspace') deleteSelection();
  const keys = { v: 'select', w: 'wall', d: 'door', n: 'window', c: 'calibrate' };
  const t = keys[e.key.toLowerCase()];
  if (t && !e.ctrlKey && !e.metaKey) setTool(t);
}

function deleteSelection() {
  if (!selection) return;
  if (selection.kind === 'wall') removeWall(selection.id);
  else state.openings = state.openings.filter(o => o.id !== selection.id);
  selection = null;
  syncPanel();
  emitChange('walls');
}

// ---------- pointer handling ----------

function onPointerDown(e) {
  canvas.setPointerCapture(e.pointerId);
  const w = toWorld({ x: e.offsetX, y: e.offsetY });

  if (e.button === 1 || e.button === 2 || spaceDown) {
    panning = { startX: e.offsetX, startY: e.offsetY, viewX: view.x, viewY: view.y };
    if (e.button === 2 && tool === 'wall') drawingFrom = null; // right click also ends chain
    return;
  }
  if (e.button !== 0) return;

  switch (tool) {
    case 'wall': {
      const p = snapPoint(w);
      if (!drawingFrom) {
        drawingFrom = p;
      } else {
        const end = applyAngleSnap(drawingFrom, p);
        if (Math.hypot(end.x - drawingFrom.x, end.y - drawingFrom.y) > 2) {
          state.walls.push({
            id: uid(),
            x1: drawingFrom.x, y1: drawingFrom.y, x2: end.x, y2: end.y,
            thickness: defaultWallThicknessPx(),
          });
          emitChange('walls');
        }
        drawingFrom = end; // continue the chain
      }
      break;
    }
    case 'door':
    case 'window': {
      const hit = nearestWallPoint(w, HIT_PX * 3 / view.zoom);
      if (hit) {
        const widthM = tool === 'door' ? DOOR.widthM : WINDOW.widthM;
        const o = { id: uid(), wallId: hit.wall.id, t: hit.t, type: tool, width: metersToPx(widthM) };
        clampOpening(o);
        state.openings.push(o);
        selection = { kind: 'opening', id: o.id };
        syncPanel();
        emitChange('openings');
      } else {
        setStatus('Click closer to a wall to place it.');
      }
      break;
    }
    case 'calibrate': {
      calibPoints.push(w);
      if (calibPoints.length === 2) finishCalibration();
      break;
    }
    case 'select': {
      beginSelectDrag(w);
      break;
    }
  }
  render();
}

function beginSelectDrag(w) {
  const tol = HIT_PX / view.zoom;

  // openings first (drawn on top)
  const o = hitOpening(w, tol);
  if (o) {
    selection = { kind: 'opening', id: o.id };
    dragging = { kind: 'opening', id: o.id };
    syncPanel(); return;
  }
  // wall endpoints
  for (const wall of state.walls) {
    for (const end of ['1', '2']) {
      const p = { x: wall['x' + end], y: wall['y' + end] };
      if (Math.hypot(p.x - w.x, p.y - w.y) < tol * 1.5) {
        selection = { kind: 'wall', id: wall.id };
        dragging = { kind: 'endpoint', id: wall.id, end };
        syncPanel(); return;
      }
    }
  }
  // wall body
  const wall = hitWall(w, tol);
  if (wall) {
    selection = { kind: 'wall', id: wall.id };
    dragging = { kind: 'wall', id: wall.id, last: w };
    syncPanel(); return;
  }
  selection = null;
  dragging = null;
  syncPanel();
}

function onPointerMove(e) {
  mouseScreen = { x: e.offsetX, y: e.offsetY };
  const w = toWorld(mouseScreen);
  hover = w;

  if (panning) {
    view.x = panning.viewX - (e.offsetX - panning.startX) / view.zoom;
    view.y = panning.viewY - (e.offsetY - panning.startY) / view.zoom;
    render();
    return;
  }

  if (dragging) {
    if (dragging.kind === 'endpoint') {
      const wall = wallById(dragging.id);
      if (wall) {
        const p = snapPoint(w, wall.id);
        wall['x' + dragging.end] = p.x;
        wall['y' + dragging.end] = p.y;
        clampWallOpenings(wall);
      }
    } else if (dragging.kind === 'wall') {
      const wall = wallById(dragging.id);
      if (wall) {
        const dx = w.x - dragging.last.x, dy = w.y - dragging.last.y;
        wall.x1 += dx; wall.y1 += dy; wall.x2 += dx; wall.y2 += dy;
        dragging.last = w;
      }
    } else if (dragging.kind === 'opening') {
      const o = state.openings.find(x => x.id === dragging.id);
      const wall = o && wallById(o.wallId);
      if (o && wall) {
        o.t = projectOnWall(wall, w).t;
        clampOpening(o);
      }
    }
    syncPanel();
    render();
    return;
  }

  if (tool === 'wall' && drawingFrom) {
    const p = applyAngleSnap(drawingFrom, snapPoint(w));
    setStatus(`Wall: ${fmtM(pxToMeters(Math.hypot(p.x - drawingFrom.x, p.y - drawingFrom.y)))}`);
  } else if (tool === 'calibrate' && calibPoints.length === 1) {
    setStatus(`Distance: ${Math.hypot(w.x - calibPoints[0].x, w.y - calibPoints[0].y).toFixed(0)} px — click the second point`);
  }
  render();
}

function onPointerUp(e) {
  panning = null;
  if (dragging) {
    dragging = null;
    emitChange('walls');
  }
}

function finishCalibration() {
  const [a, b] = calibPoints;
  const px = Math.hypot(b.x - a.x, b.y - a.y);
  calibPoints = [];
  const input = prompt('Real distance of the drawn line, in meters:', '4.0');
  const m = parseFloat((input || '').replace(',', '.'));
  if (Number.isFinite(m) && m > 0 && px > 1) {
    const old = state.pxPerMeter;
    state.pxPerMeter = px / m;
    // keep existing wall thickness sensible after (re)calibration
    if (!old) for (const wall of state.walls) wall.thickness = defaultWallThicknessPx();
    emitChange('scale');
    setStatus(`Scale set: ${state.pxPerMeter.toFixed(1)} px = 1 m`);
    setTool('wall');
  } else {
    setStatus('Calibration cancelled.');
  }
  syncPanel();
}

// ---------- geometry helpers ----------

function snapPoint(p, ignoreWallId = null) {
  const tol = SNAP_PX / view.zoom;
  let best = null, bestD = tol;
  for (const w of state.walls) {
    if (w.id === ignoreWallId) continue;
    for (const q of [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }]) {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bestD) { bestD = d; best = q; }
    }
  }
  return best ? { ...best } : { ...p };
}

function applyAngleSnap(from, to) {
  if (shiftDown) return to;
  const dx = to.x - from.x, dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return to;
  const angle = Math.atan2(dy, dx);
  const step = Math.PI / 4;
  const snapped = Math.round(angle / step) * step;
  if (Math.abs(angle - snapped) < 0.14) {
    return { x: from.x + Math.cos(snapped) * len, y: from.y + Math.sin(snapped) * len };
  }
  return to;
}

function projectOnWall(wall, p) {
  const dx = wall.x2 - wall.x1, dy = wall.y2 - wall.y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((p.x - wall.x1) * dx + (p.y - wall.y1) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return {
    t: t * Math.sqrt(len2),
    x: wall.x1 + dx * t,
    y: wall.y1 + dy * t,
    dist: Math.hypot(wall.x1 + dx * t - p.x, wall.y1 + dy * t - p.y),
  };
}

function nearestWallPoint(p, tol) {
  let best = null;
  for (const wall of state.walls) {
    const pr = projectOnWall(wall, p);
    const lim = tol + wall.thickness / 2;
    if (pr.dist < lim && (!best || pr.dist < best.dist)) best = { wall, ...pr };
  }
  return best;
}

function hitWall(p, tol) {
  const hit = nearestWallPoint(p, tol);
  return hit ? hit.wall : null;
}

function hitOpening(p, tol) {
  for (const o of state.openings) {
    const wall = wallById(o.wallId);
    if (!wall) continue;
    const pos = openingCenter(o, wall);
    const pr = projectOnWall(wall, p);
    if (Math.abs(pr.t - o.t) < o.width / 2 + tol && pr.dist < wall.thickness / 2 + tol) return o;
    if (Math.hypot(pos.x - p.x, pos.y - p.y) < o.width / 2 + tol) return o;
  }
  return null;
}

function openingCenter(o, wall) {
  const len = wallLength(wall) || 1;
  const t = o.t / len;
  return { x: wall.x1 + (wall.x2 - wall.x1) * t, y: wall.y1 + (wall.y2 - wall.y1) * t };
}

function clampOpening(o) {
  const wall = wallById(o.wallId);
  if (!wall) return;
  const len = wallLength(wall);
  o.width = Math.min(o.width, Math.max(10, len - 4));
  o.t = Math.max(o.width / 2, Math.min(len - o.width / 2, o.t));
}

function clampWallOpenings(wall) {
  for (const o of state.openings) if (o.wallId === wall.id) clampOpening(o);
}

// ---------- properties panel ----------

function syncPanel() {
  const scaleEl = document.getElementById('scale-display');
  scaleEl.textContent = state.pxPerMeter
    ? `${state.pxPerMeter.toFixed(1)} px / m`
    : 'not set';
  scaleEl.style.color = state.pxPerMeter ? '' : '#e0a955';

  const box = document.getElementById('sel-props');
  const body = document.getElementById('sel-props-body');
  if (!selection) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  body.innerHTML = '';

  if (selection.kind === 'wall') {
    const wall = wallById(selection.id);
    if (!wall) { box.classList.add('hidden'); return; }
    body.appendChild(propRow('Wall length', fmtM(pxToMeters(wallLength(wall)))));
    body.appendChild(propInput('Thickness, cm',
      Math.round(pxToMeters(wall.thickness) * 100),
      v => { wall.thickness = metersToPx(v / 100); emitChange('walls'); },
      { min: 5, max: 80 }));
  } else {
    const o = state.openings.find(x => x.id === selection.id);
    if (!o) { box.classList.add('hidden'); return; }
    body.appendChild(propRow('Type', o.type === 'door' ? 'Door' : 'Window'));
    body.appendChild(propInput('Width, m', pxToMeters(o.width).toFixed(2),
      v => { o.width = metersToPx(v); clampOpening(o); emitChange('openings'); },
      { min: 0.3, max: 6, step: 0.05 }));
  }
}

function propRow(label, value) {
  const div = document.createElement('div');
  div.className = 'prop-row';
  div.innerHTML = `<label></label><div class="value"></div>`;
  div.querySelector('label').textContent = label;
  div.querySelector('.value').textContent = value;
  return div;
}

function propInput(label, value, apply, attrs = {}) {
  const div = document.createElement('div');
  div.className = 'prop-row';
  const lab = document.createElement('label');
  lab.textContent = label;
  const inp = document.createElement('input');
  inp.type = 'number';
  Object.assign(inp, attrs);
  inp.value = value;
  inp.addEventListener('change', () => {
    const v = parseFloat(inp.value);
    if (Number.isFinite(v)) apply(v);
  });
  div.append(lab, inp);
  return div;
}

const fmtM = m => `${m.toFixed(2)} m`;

function setStatus(text) { statusEl.textContent = text; }

// ---------- rendering ----------

export function render() {
  if (!ctx) return;
  const cw = canvas.width, ch = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0e1013';
  ctx.fillRect(0, 0, cw, ch);

  ctx.setTransform(dpr * view.zoom, 0, 0, dpr * view.zoom, -view.x * view.zoom * dpr, -view.y * view.zoom * dpr);

  document.getElementById('drop-hint').classList.toggle(
    'hidden', !!(state.image || state.walls.length));

  if (state.image) {
    ctx.globalAlpha = state.imageOpacity;
    ctx.drawImage(state.image, 0, 0);
    ctx.globalAlpha = 1;
  }

  // walls
  for (const wall of state.walls) {
    const sel = selection?.kind === 'wall' && selection.id === wall.id;
    ctx.strokeStyle = sel ? '#4f8cff' : 'rgba(72, 81, 94, 0.92)';
    ctx.lineWidth = wall.thickness;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(wall.x1, wall.y1);
    ctx.lineTo(wall.x2, wall.y2);
    ctx.stroke();
  }
  // wall endpoints (select tool)
  if (tool === 'select') {
    ctx.fillStyle = '#9fb8e6';
    for (const wall of state.walls) {
      for (const p of [[wall.x1, wall.y1], [wall.x2, wall.y2]]) {
        ctx.beginPath();
        ctx.arc(p[0], p[1], 3.5 / view.zoom, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // openings
  for (const o of state.openings) {
    const wall = wallById(o.wallId);
    if (!wall) continue;
    const c = openingCenter(o, wall);
    const ang = Math.atan2(wall.y2 - wall.y1, wall.x2 - wall.x1);
    const sel = selection?.kind === 'opening' && selection.id === o.id;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(ang);
    // gap
    ctx.fillStyle = sel ? '#dce8ff' : '#f3efe7';
    ctx.fillRect(-o.width / 2, -wall.thickness / 2 - 0.5, o.width, wall.thickness + 1);
    if (o.type === 'door') {
      ctx.strokeStyle = sel ? '#4f8cff' : '#b08968';
      ctx.lineWidth = Math.max(1.5 / view.zoom, 1);
      ctx.beginPath();
      ctx.moveTo(-o.width / 2, -wall.thickness / 2);
      ctx.lineTo(-o.width / 2, -wall.thickness / 2 - o.width);
      ctx.arc(-o.width / 2, -wall.thickness / 2, o.width, -Math.PI / 2, 0);
      ctx.stroke();
    } else {
      ctx.strokeStyle = sel ? '#4f8cff' : '#5b8fd9';
      ctx.lineWidth = Math.max(1.5 / view.zoom, 1);
      for (const k of [-0.25, 0.25]) {
        ctx.beginPath();
        ctx.moveTo(-o.width / 2, wall.thickness * k);
        ctx.lineTo(o.width / 2, wall.thickness * k);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // furniture footprints (placed in 3D, shown here for reference)
  for (const f of state.furniture) {
    const def = CATALOG[f.type];
    if (!def) continue;
    const s = f.scale || 1;
    const w = metersToPx(def.w * s), d = metersToPx(def.d * s);
    ctx.save();
    ctx.translate(metersToPx(f.x), metersToPx(f.z));
    ctx.rotate(-(f.rotY || 0)); // three.js Y-rotation is CCW seen from above
    ctx.fillStyle = 'rgba(79, 140, 255, 0.12)';
    ctx.strokeStyle = 'rgba(110, 164, 255, 0.6)';
    ctx.lineWidth = 1.2 / view.zoom;
    ctx.fillRect(-w / 2, -d / 2, w, d);
    ctx.strokeRect(-w / 2, -d / 2, w, d);
    // tick marking the front side
    ctx.beginPath();
    ctx.moveTo(0, d / 2);
    ctx.lineTo(0, d / 2 - Math.min(d * 0.3, 8 / view.zoom));
    ctx.stroke();
    if (w * view.zoom > 42) {
      ctx.fillStyle = 'rgba(190, 208, 235, 0.85)';
      ctx.font = `${11 / view.zoom}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(def.label, 0, 4 / view.zoom);
    }
    ctx.restore();
  }

  // wall preview while drawing
  if (tool === 'wall' && drawingFrom) {
    const p = applyAngleSnap(drawingFrom, snapPoint(hover));
    ctx.strokeStyle = 'rgba(79,140,255,0.8)';
    ctx.lineWidth = defaultWallThicknessPx();
    ctx.beginPath();
    ctx.moveTo(drawingFrom.x, drawingFrom.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.fillStyle = '#4f8cff';
    ctx.beginPath();
    ctx.arc(drawingFrom.x, drawingFrom.y, 4 / view.zoom, 0, Math.PI * 2);
    ctx.fill();
  }

  // calibration line
  if (tool === 'calibrate' && calibPoints.length === 1) {
    ctx.strokeStyle = '#e0a955';
    ctx.lineWidth = 2 / view.zoom;
    ctx.setLineDash([6 / view.zoom, 4 / view.zoom]);
    ctx.beginPath();
    ctx.moveTo(calibPoints[0].x, calibPoints[0].y);
    ctx.lineTo(hover.x, hover.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}
