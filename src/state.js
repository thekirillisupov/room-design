// Central project state + persistence.
//
// Units: the 2D plan lives in *image pixels*. `pxPerMeter` converts the plan
// to real-world meters for the 3D scene. Furniture is stored directly in
// meters (3D world space, X/Z on the floor, origin = plan image origin).

let idCounter = 1;
export const uid = () => `id${Date.now().toString(36)}${(idCounter++).toString(36)}`;

export const state = {
  imageDataUrl: null,     // floor plan bitmap (data URL, kept in saves)
  image: null,            // decoded HTMLImageElement (runtime only)
  pxPerMeter: null,       // scale; null until calibrated
  wallHeight: 2.7,        // meters
  wallThicknessM: 0.15,   // default for new walls, meters
  imageOpacity: 0.85,

  // walls: {id, x1,y1,x2,y2 (image px), thickness (image px)}
  walls: [],
  // openings: {id, wallId, t (px along wall, center), width (px),
  //            type: 'door'|'window'}
  openings: [],
  // furniture: {id, type, x, z (meters), rotY (radians), color (hex string)}
  furniture: [],

  wallColor: '#e8e4dc',
  floorKind: 'wood',      // wood | tile | dark-tile | concrete | carpet
  floorColor: '#b08968',
};

export const DOOR = { widthM: 0.9, heightM: 2.05 };
export const WINDOW = { widthM: 1.4, heightM: 1.5, sillM: 0.85 };

const listeners = new Set();
export function onChange(fn) { listeners.add(fn); }
export function emitChange(what = 'any') {
  for (const fn of listeners) fn(what);
  scheduleAutosave();
  if (!restoring) recordHistory(what);
}

// ---------- undo / redo ----------
// Snapshot-per-change history. The plan image is shared by reference
// (immutable string), so snapshots stay cheap even with a large bitmap.

const HISTORY_LIMIT = 60;
let history = [];
let hIndex = -1;
let restoring = false;

function takeSnapshot() {
  return {
    imageDataUrl: state.imageDataUrl,
    pxPerMeter: state.pxPerMeter,
    wallHeight: state.wallHeight,
    wallThicknessM: state.wallThicknessM,
    walls: structuredClone(state.walls),
    openings: structuredClone(state.openings),
    furniture: structuredClone(state.furniture),
    wallColor: state.wallColor,
    floorKind: state.floorKind,
    floorColor: state.floorColor,
  };
}

function recordHistory(what) {
  if (what === 'project') {
    history = [takeSnapshot()];
    hIndex = 0;
    return;
  }
  history = history.slice(0, hIndex + 1);
  history.push(takeSnapshot());
  if (history.length > HISTORY_LIMIT) history.shift();
  hIndex = history.length - 1;
}

async function applySnapshot(s) {
  restoring = true;
  const imageChanged = s.imageDataUrl !== state.imageDataUrl;
  state.imageDataUrl = s.imageDataUrl;
  state.pxPerMeter = s.pxPerMeter;
  state.wallHeight = s.wallHeight;
  state.wallThicknessM = s.wallThicknessM;
  state.walls = structuredClone(s.walls);
  state.openings = structuredClone(s.openings);
  state.furniture = structuredClone(s.furniture);
  state.wallColor = s.wallColor;
  state.floorKind = s.floorKind;
  state.floorColor = s.floorColor;
  if (imageChanged) {
    state.image = s.imageDataUrl ? await loadImage(s.imageDataUrl) : null;
  }
  emitChange('restore');
  restoring = false;
}

export function undo() {
  if (hIndex > 0) applySnapshot(history[--hIndex]);
}

export function redo() {
  if (hIndex < history.length - 1) applySnapshot(history[++hIndex]);
}

export function wallById(id) { return state.walls.find(w => w.id === id); }

export function wallLength(w) { return Math.hypot(w.x2 - w.x1, w.y2 - w.y1); }

export function metersToPx(m) { return state.pxPerMeter ? m * state.pxPerMeter : m * 100; }
export function pxToMeters(px) { return state.pxPerMeter ? px / state.pxPerMeter : px / 100; }

export function defaultWallThicknessPx() {
  return metersToPx(state.wallThicknessM);
}

export function removeWall(id) {
  state.walls = state.walls.filter(w => w.id !== id);
  state.openings = state.openings.filter(o => o.wallId !== id);
}

// ---------- serialization ----------

export function serialize() {
  return {
    version: 1,
    imageDataUrl: state.imageDataUrl,
    pxPerMeter: state.pxPerMeter,
    wallHeight: state.wallHeight,
    wallThicknessM: state.wallThicknessM,
    imageOpacity: state.imageOpacity,
    walls: state.walls,
    openings: state.openings,
    furniture: state.furniture,
    wallColor: state.wallColor,
    floorKind: state.floorKind,
    floorColor: state.floorColor,
  };
}

export async function deserialize(data) {
  state.imageDataUrl = data.imageDataUrl ?? null;
  state.pxPerMeter = data.pxPerMeter ?? null;
  state.wallHeight = data.wallHeight ?? 2.7;
  state.wallThicknessM = data.wallThicknessM ?? 0.15;
  state.imageOpacity = data.imageOpacity ?? 0.85;
  state.walls = data.walls ?? [];
  state.openings = data.openings ?? [];
  state.furniture = data.furniture ?? [];
  state.wallColor = data.wallColor ?? '#e8e4dc';
  state.floorKind = data.floorKind ?? 'wood';
  state.floorColor = data.floorColor ?? '#b08968';
  state.image = state.imageDataUrl ? await loadImage(state.imageDataUrl) : null;
  emitChange('project');
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export function clearProject() {
  state.imageDataUrl = null;
  state.image = null;
  state.pxPerMeter = null;
  state.walls = [];
  state.openings = [];
  state.furniture = [];
  emitChange('project');
}

// Base snapshot of the empty project so the very first change is undoable.
recordHistory('project');

// ---------- autosave ----------

const LS_KEY = 'roomdesign-project';
let saveTimer = null;

function scheduleAutosave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(serialize()));
    } catch {
      // image too large for localStorage — save everything except the bitmap
      try {
        localStorage.setItem(LS_KEY, JSON.stringify({ ...serialize(), imageDataUrl: null }));
      } catch { /* storage unavailable */ }
    }
  }, 800);
}

export async function tryRestoreAutosave() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    const hasContent = data.walls?.length || data.furniture?.length || data.imageDataUrl;
    if (!hasContent) return false;
    await deserialize(data);
    return true;
  } catch {
    return false;
  }
}

// ---------- demo project ----------

export async function loadDemo() {
  // A small two-room apartment, drawn at 100 px per meter.
  const s = 100;
  const W = (x1, y1, x2, y2) => ({
    id: uid(), x1: x1 * s, y1: y1 * s, x2: x2 * s, y2: y2 * s, thickness: 0.16 * s,
  });
  const walls = [
    W(0, 0, 9.6, 0),        // top
    W(9.6, 0, 9.6, 6.4),    // right
    W(9.6, 6.4, 0, 6.4),    // bottom
    W(0, 6.4, 0, 0),        // left
    W(4.2, 0, 4.2, 4.4),    // bedroom divider
    W(0, 4.4, 4.2, 4.4),    // bedroom bottom
    W(6.4, 4.4, 9.6, 4.4),  // bathroom top
    W(6.4, 4.4, 6.4, 6.4),  // bathroom left
  ];
  const op = (wall, tM, type, widthM) => ({
    id: uid(), wallId: wall.id, t: tM * s, type, width: widthM * s,
  });
  const openings = [
    op(walls[4], 3.6, 'door', 0.9),   // bedroom door (on divider wall)
    op(walls[7], 1.2, 'door', 0.8),   // bathroom door
    op(walls[2], 4.5, 'door', 1.0),   // entrance on bottom wall
    op(walls[0], 2.1, 'window', 1.6), // bedroom window
    op(walls[0], 6.9, 'window', 1.8), // living room window
    op(walls[1], 2.2, 'window', 1.4), // right window
  ];
  const f = (type, x, z, rotY = 0, color = null) =>
    ({ id: uid(), type, x, z, rotY, color });
  const furniture = [
    f('bed-double', 1.45, 1.3, 0, '#7d9bba'),
    f('wardrobe', 3.7, 2.2, Math.PI / 2),
    f('plant', 3.7, 0.5),
    f('sofa', 6.9, 0.85, 0, '#5d7052'),
    f('coffee-table', 6.9, 2.2),
    f('tv-stand', 6.9, 4.0, Math.PI),
    f('dining-table', 5.4, 3.2),
    f('kitchen', 8.9, 2.4, -Math.PI / 2),
    f('fridge', 8.95, 0.65, -Math.PI / 2),
    f('toilet', 9.1, 5.0, -Math.PI / 2),
    f('bathtub', 7.9, 6.0, 0),
    f('rug', 6.9, 1.9, 0, '#9a8c98'),
    f('floor-lamp', 5.6, 0.5),
  ];
  await deserialize({
    pxPerMeter: s,
    walls, openings, furniture,
    wallHeight: 2.7,
    floorKind: 'wood', floorColor: '#b08968', wallColor: '#e8e4dc',
  });
}
