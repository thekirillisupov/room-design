// 3D view: builds walls/floor from the 2D plan and lets the user furnish the
// rooms — place, drag, rotate, recolor and delete furniture, restyle walls
// and floor.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  state, uid, emitChange, onChange, wallById, wallLength, pxToMeters,
  DOOR, WINDOW,
} from './state.js';
import { CATALOG, createFurniture, applyTint } from './furniture.js';

let renderer, scene, camera, controls, wrap, canvas, statusEl;
let structureGroup;          // walls + floor
let wallsGroup;              // just the walls (for the low-walls toggle)
let furnitureGroup;
let selectionHelper;
let active = false;
let needsStructureRebuild = true;

let selected = null;         // {kind:'furniture', id} | {kind:'walls'} | {kind:'floor'}
let placing = null;          // furniture type being placed
let ghost = null;
let dragging = null;         // {id, group, offset:{x,z}}
let lowWalls = false;
let framedOnce = false;

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

const PALETTE = ['#f4f4f2', '#e8e4dc', '#d9c8b4', '#b08968', '#8a6748', '#5d7052',
  '#4a6b8a', '#7d9bba', '#9a8c98', '#b55a4f', '#c9a44a', '#3b3f46'];

export function initScene3d() {
  wrap = document.getElementById('canvas3d-wrap');
  canvas = document.getElementById('canvas3d');
  statusEl = document.getElementById('status3d');

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x181b20);

  camera = new THREE.PerspectiveCamera(55, 1, 0.1, 500);
  camera.position.set(8, 9, 12);

  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI / 2 - 0.02;

  // lights
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3c3a36, 0.85));
  const sun = new THREE.DirectionalLight(0xfff1da, 2.2);
  sun.position.set(10, 16, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  scene.add(sun);
  scene.userData.sun = sun;

  structureGroup = new THREE.Group();
  furnitureGroup = new THREE.Group();
  scene.add(structureGroup, furnitureGroup);

  selectionHelper = new THREE.BoxHelper(undefined, 0x4f8cff);
  selectionHelper.visible = false;
  scene.add(selectionHelper);

  new ResizeObserver(resize).observe(wrap);
  resize();

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('contextmenu', e => { e.preventDefault(); cancelPlacing(); });
  window.addEventListener('keydown', onKeyDown);

  buildCatalogUI();

  document.getElementById('btn-walls-full').addEventListener('click', () => setWallMode('full'));
  document.getElementById('btn-walls-low').addEventListener('click', () => setWallMode('low'));
  document.getElementById('btn-top-view').addEventListener('click', topView);
  document.getElementById('btn-shot').addEventListener('click', exportSnapshot);

  onChange(what => {
    if (['walls', 'openings', 'scale', 'settings', 'project', 'style', 'restore'].includes(what)) {
      needsStructureRebuild = true;
    }
    if (active) {
      if (needsStructureRebuild) rebuildStructure();
      syncFurniture();
    }
    if (what === 'project') { selected = null; framedOnce = false; syncPropsPanel(); }
    if (what === 'restore') syncPropsPanel(); // selection may be gone after undo
  });

  renderer.setAnimationLoop(tick);
}

export function activate3d() {
  active = true;
  if (needsStructureRebuild) rebuildStructure();
  syncFurniture();
  frameCameraIfFar();
  if (!state.pxPerMeter && state.walls.length) {
    setStatus('Scale is not set — assuming 100 px = 1 m. Use the Scale tool in 2D for real dimensions.');
  } else if (!state.walls.length) {
    setStatus('No walls yet. Draw them in the 2D Plan view, or press Demo.');
  } else {
    setStatus('Click furniture in the catalog, then click in the room to place it.');
  }
  syncPropsPanel();
}

export function deactivate3d() {
  active = false;
  cancelPlacing();
}

function resize() {
  const w = wrap.clientWidth || 1, h = wrap.clientHeight || 1;
  renderer.setSize(w, h, false);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

function tick() {
  if (!active) return;
  controls.update();
  if (selected?.kind === 'furniture') {
    const g = furnitureGroup.children.find(c => c.userData.furnitureId === selected.id);
    if (g) { selectionHelper.setFromObject(g); selectionHelper.visible = true; }
    else selectionHelper.visible = false;
  } else {
    selectionHelper.visible = false;
  }
  renderer.render(scene, camera);
}

// ---------- coordinate helpers ----------

// image px -> meters; plan X -> world X, plan Y -> world Z
const M = px => pxToMeters(px);

function planBoundsMeters() {
  if (!state.walls.length) return { minX: 0, minZ: 0, maxX: 10, maxZ: 8 };
  const xs = state.walls.flatMap(w => [M(w.x1), M(w.x2)]);
  const zs = state.walls.flatMap(w => [M(w.y1), M(w.y2)]);
  return {
    minX: Math.min(...xs), maxX: Math.max(...xs),
    minZ: Math.min(...zs), maxZ: Math.max(...zs),
  };
}

// ---------- structure (walls + floor) ----------

function rebuildStructure() {
  needsStructureRebuild = false;
  disposeGroup(structureGroup);
  structureGroup.clear();

  const wallMat = new THREE.MeshStandardMaterial({
    color: state.wallColor, roughness: 0.92, metalness: 0,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xbfd9e8, roughness: 0.05, metalness: 0.1,
    transparent: true, opacity: 0.32,
  });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.7 });
  const H = state.wallHeight;

  wallsGroup = new THREE.Group();
  wallsGroup.userData.isWalls = true;

  for (const wall of state.walls) {
    const len = M(wallLength(wall));
    if (len < 0.05) continue;
    const t = Math.max(0.04, M(wall.thickness));
    const cx = M((wall.x1 + wall.x2) / 2);
    const cz = M((wall.y1 + wall.y2) / 2);
    const ang = Math.atan2(M(wall.y2 - wall.y1), M(wall.x2 - wall.x1));

    const wallNode = new THREE.Group();
    wallNode.position.set(cx, 0, cz);
    wallNode.rotation.y = -ang;

    // collect openings on this wall as [start, end] in meters along the wall
    const ops = state.openings
      .filter(o => o.wallId === wall.id)
      .map(o => ({
        a: Math.max(0, M(o.t - o.width / 2)),
        b: Math.min(len, M(o.t + o.width / 2)),
        type: o.type,
      }))
      .filter(o => o.b - o.a > 0.05)
      .sort((p, q) => p.a - q.a);

    const addPiece = (a, b, y0, y1) => {
      if (b - a < 0.01 || y1 - y0 < 0.01) return;
      const m = new THREE.Mesh(new THREE.BoxGeometry(b - a, y1 - y0, t), wallMat);
      m.position.set(a + (b - a) / 2 - len / 2, y0 + (y1 - y0) / 2, 0);
      m.castShadow = true; m.receiveShadow = true;
      m.userData.isWall = true;
      wallNode.add(m);
    };

    let cursor = 0;
    for (const o of ops) {
      addPiece(cursor, o.a, 0, H);
      if (o.type === 'door') {
        addPiece(o.a, o.b, Math.min(DOOR.heightM, H - 0.05), H);   // lintel
        // closed door slab
        const slab = new THREE.Mesh(
          new THREE.BoxGeometry(o.b - o.a - 0.04, Math.min(DOOR.heightM, H) - 0.02, 0.045),
          doorMat);
        slab.position.set((o.a + o.b) / 2 - len / 2, Math.min(DOOR.heightM, H) / 2, 0);
        slab.castShadow = true;
        slab.userData.isWall = true;
        wallNode.add(slab);
      } else {
        const sill = Math.min(WINDOW.sillM, H - 0.3);
        const top = Math.min(sill + WINDOW.heightM, H - 0.1);
        addPiece(o.a, o.b, 0, sill);
        addPiece(o.a, o.b, top, H);
        const glass = new THREE.Mesh(
          new THREE.BoxGeometry(o.b - o.a, top - sill, 0.04), glassMat);
        glass.position.set((o.a + o.b) / 2 - len / 2, (sill + top) / 2, 0);
        glass.userData.isWall = true;
        wallNode.add(glass);
        // window frame
        const frame = new THREE.Mesh(
          new THREE.BoxGeometry(o.b - o.a, 0.05, t * 0.6),
          new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }));
        frame.position.set((o.a + o.b) / 2 - len / 2, sill + 0.025, 0);
        frame.userData.isWall = true;
        wallNode.add(frame);
      }
      cursor = Math.max(cursor, o.b);
    }
    addPiece(cursor, len, 0, H);

    wallsGroup.add(wallNode);
  }
  wallsGroup.scale.y = lowWalls ? 0.32 : 1;
  structureGroup.add(wallsGroup);

  // floor
  const b = planBoundsMeters();
  const fw = Math.max(1, b.maxX - b.minX);
  const fd = Math.max(1, b.maxZ - b.minZ);
  const floorMat = new THREE.MeshStandardMaterial({
    map: makeFloorTexture(state.floorKind, state.floorColor, fw, fd),
    roughness: state.floorKind === 'tile' || state.floorKind === 'dark-tile' ? 0.35 : 0.85,
  });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(fw, 0.1, fd), floorMat);
  floor.position.set(b.minX + fw / 2, -0.05, b.minZ + fd / 2);
  floor.receiveShadow = true;
  floor.userData.isFloor = true;
  structureGroup.add(floor);

  // ground shadow catcher
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(Math.max(fw, fd) * 2.2, 48),
    new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(b.minX + fw / 2, -0.11, b.minZ + fd / 2);
  ground.receiveShadow = true;
  structureGroup.add(ground);

  // aim the sun & its shadow camera at the plan
  const sun = scene.userData.sun;
  const cx = b.minX + fw / 2, cz = b.minZ + fd / 2;
  const r = Math.max(fw, fd) * 0.75 + 2;
  sun.position.set(cx + r * 0.7, r * 1.4, cz + r * 0.5);
  sun.target.position.set(cx, 0, cz);
  scene.add(sun.target);
  Object.assign(sun.shadow.camera, { left: -r * 1.6, right: r * 1.6, top: r * 1.6, bottom: -r * 1.6, far: r * 6 });
  sun.shadow.camera.updateProjectionMatrix();
}

function makeFloorTexture(kind, color, wMeters, dMeters) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const c = cv.getContext('2d');
  const base = color || '#b08968';
  c.fillStyle = base;
  c.fillRect(0, 0, 512, 512);

  const shade = (hex, k) => {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.min(255, Math.max(0, ((n >> 16) & 255) * k));
    const g = Math.min(255, Math.max(0, ((n >> 8) & 255) * k));
    const b = Math.min(255, Math.max(0, (n & 255) * k));
    return `rgb(${r | 0},${g | 0},${b | 0})`;
  };

  if (kind === 'wood') {
    const plank = 512 / 8;
    for (let i = 0; i < 8; i++) {
      c.fillStyle = shade(base, 0.85 + (i * 0.37 % 1) * 0.3);
      c.fillRect(i * plank, 0, plank - 2, 512);
      // plank joints
      c.fillStyle = shade(base, 0.6);
      const off = (i * 197) % 512;
      c.fillRect(i * plank, off, plank - 2, 3);
      c.fillRect(i * plank, (off + 256) % 512, plank - 2, 3);
    }
  } else if (kind === 'tile' || kind === 'dark-tile') {
    const n = 6;
    const s = 512 / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        c.fillStyle = shade(base, 0.93 + ((i * 7 + j * 13) % 5) * 0.03);
        c.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
      }
  } else if (kind === 'carpet') {
    for (let i = 0; i < 6000; i++) {
      c.fillStyle = shade(base, 0.8 + Math.random() * 0.4);
      c.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
    }
  } else { // concrete
    for (let i = 0; i < 2500; i++) {
      c.fillStyle = shade(base, 0.85 + Math.random() * 0.3);
      c.globalAlpha = 0.3;
      c.fillRect(Math.random() * 512, Math.random() * 512, 4, 4);
    }
    c.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(Math.max(1, wMeters / 2.5), Math.max(1, dMeters / 2.5));
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function disposeGroup(group) {
  group.traverse(obj => {
    if (obj.isMesh) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) { m?.map?.dispose(); m?.dispose(); }
    }
  });
}

// ---------- furniture sync ----------

function syncFurniture() {
  const have = new Map(furnitureGroup.children.map(c => [c.userData.furnitureId, c]));
  const want = new Set(state.furniture.map(f => f.id));

  for (const [id, group] of have) {
    if (!want.has(id)) { disposeGroup(group); furnitureGroup.remove(group); }
  }
  for (const f of state.furniture) {
    let g = have.get(f.id);
    if (!g) {
      g = createFurniture(f.type, f.color);
      if (!g) continue;
      g.userData.furnitureId = f.id;
      furnitureGroup.add(g);
    }
    g.position.set(f.x, 0, f.z);
    g.rotation.y = f.rotY || 0;
    g.scale.setScalar(f.scale || 1);
    if (f.color) applyTint(g, f.color);
  }
}

// Snap a furniture center to the nearest wall: back flush against the wall
// face, rotated to face away from it. Returns null when no wall is close.
function snapToWalls(x, z, depth) {
  let best = null;
  for (const wall of state.walls) {
    const ax = M(wall.x1), az = M(wall.y1), bx = M(wall.x2), bz = M(wall.y2);
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz;
    if (len2 < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
    const px = ax + dx * t, pz = az + dz * t;
    const dist = Math.hypot(x - px, z - pz);
    const th = Math.max(0.04, M(wall.thickness));
    if (dist > th / 2 + depth / 2 + 0.35) continue;
    if (best && dist >= best.dist) continue;
    const len = Math.sqrt(len2);
    let nx = -dz / len, nz = dx / len;             // wall normal
    if ((x - px) * nx + (z - pz) * nz < 0) { nx = -nx; nz = -nz; } // toward item
    const off = th / 2 + depth / 2 + 0.01;
    best = { dist, x: px + nx * off, z: pz + nz * off, rotY: Math.atan2(nx, nz) };
  }
  return best;
}

function furnitureDepth(f) {
  return (CATALOG[f.type]?.d ?? 0.6) * (f.scale || 1);
}

// ---------- catalog UI ----------

function buildCatalogUI() {
  const box = document.getElementById('catalog-items');
  for (const [type, def] of Object.entries(CATALOG)) {
    const btn = document.createElement('button');
    btn.className = 'cat-item';
    btn.dataset.type = type;
    btn.innerHTML = `<span class="emoji"></span><span></span>`;
    btn.querySelector('.emoji').textContent = def.emoji;
    btn.querySelector('span:last-child').textContent = def.label;
    btn.addEventListener('click', () => {
      if (placing === type) cancelPlacing();
      else startPlacing(type);
    });
    box.appendChild(btn);
  }
}

function startPlacing(type) {
  cancelPlacing();
  placing = type;
  document.querySelectorAll('.cat-item').forEach(b =>
    b.classList.toggle('active', b.dataset.type === type));
  ghost = createFurniture(type, CATALOG[type].color);
  ghost.traverse(o => {
    if (o.isMesh) {
      o.material = o.material.clone();
      o.material.transparent = true;
      o.material.opacity = 0.55;
      o.castShadow = false;
    }
  });
  ghost.visible = false;
  scene.add(ghost);
  setStatus(`Placing: ${CATALOG[type].label}. Click to place, right-click or Esc to stop.`);
}

function cancelPlacing() {
  placing = null;
  document.querySelectorAll('.cat-item').forEach(b => b.classList.remove('active'));
  if (ghost) { disposeGroup(ghost); scene.remove(ghost); ghost = null; }
}

// ---------- picking & interaction ----------

function setPointer(e) {
  const r = canvas.getBoundingClientRect();
  pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
  pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
}

function floorPoint() {
  const p = new THREE.Vector3();
  return raycaster.ray.intersectPlane(floorPlane, p) ? p : null;
}

function furnitureRootAt() {
  const hits = raycaster.intersectObjects(furnitureGroup.children, true);
  for (const h of hits) {
    let o = h.object;
    while (o && !o.userData.furnitureId) o = o.parent;
    if (o) return o;
  }
  return null;
}

function onPointerDown(e) {
  if (e.button !== 0) return;
  setPointer(e);

  if (placing) {
    const p = floorPoint();
    if (p) {
      // ghost already carries the wall-snapped position and rotation
      const pos = ghost?.visible ? ghost.position : p;
      state.furniture.push({
        id: uid(), type: placing, x: pos.x, z: pos.z,
        rotY: ghost?.visible ? ghost.rotation.y : 0,
        scale: 1,
        color: CATALOG[placing].color,
      });
      emitChange('furniture');
    }
    return;
  }

  const root = furnitureRootAt();
  if (root) {
    const id = root.userData.furnitureId;
    selected = { kind: 'furniture', id };
    const p = floorPoint();
    const f = state.furniture.find(x => x.id === id);
    if (p && f) {
      dragging = { id, offset: { x: f.x - p.x, z: f.z - p.z } };
      controls.enabled = false;
      canvas.setPointerCapture(e.pointerId);
    }
    syncPropsPanel();
    return;
  }

  // walls / floor
  const hits = raycaster.intersectObjects(structureGroup.children, true);
  const hit = hits.find(h => h.object.userData.isWall || h.object.userData.isFloor);
  if (hit?.object.userData.isWall) selected = { kind: 'walls' };
  else if (hit?.object.userData.isFloor) selected = { kind: 'floor' };
  else selected = null;
  syncPropsPanel();
}

function onPointerMove(e) {
  setPointer(e);
  if (placing && ghost) {
    const p = floorPoint();
    if (p) {
      ghost.visible = true;
      let x = p.x, z = p.z;
      if (!e.altKey) {
        const snap = snapToWalls(x, z, CATALOG[placing].d);
        if (snap) { x = snap.x; z = snap.z; ghost.rotation.y = snap.rotY; }
      }
      ghost.position.set(x, 0, z);
    }
    return;
  }
  if (dragging) {
    const p = floorPoint();
    const f = state.furniture.find(x => x.id === dragging.id);
    if (p && f) {
      f.x = p.x + dragging.offset.x;
      f.z = p.z + dragging.offset.z;
      if (!e.altKey) {
        const snap = snapToWalls(f.x, f.z, furnitureDepth(f));
        if (snap) { f.x = snap.x; f.z = snap.z; f.rotY = snap.rotY; }
      }
      const g = furnitureGroup.children.find(c => c.userData.furnitureId === f.id);
      if (g) { g.position.set(f.x, 0, f.z); g.rotation.y = f.rotY || 0; }
    }
  }
}

function onPointerUp() {
  if (dragging) {
    dragging = null;
    controls.enabled = true;
    emitChange('furniture');
  }
}

function onKeyDown(e) {
  if (!active) return;
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.key === 'Escape') {
    if (placing) cancelPlacing();
    else { selected = null; syncPropsPanel(); }
  }
  if (selected?.kind === 'furniture') {
    const f = state.furniture.find(x => x.id === selected.id);
    if (!f) return;
    if (e.key.toLowerCase() === 'r') {
      f.rotY = (f.rotY || 0) + (e.shiftKey ? -1 : 1) * Math.PI / 8;
      emitChange('furniture');
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      state.furniture = state.furniture.filter(x => x.id !== selected.id);
      selected = null;
      syncPropsPanel();
      emitChange('furniture');
    }
  }
}

// ---------- view controls ----------

function setWallMode(mode) {
  lowWalls = mode === 'low';
  document.getElementById('btn-walls-full').classList.toggle('active', !lowWalls);
  document.getElementById('btn-walls-low').classList.toggle('active', lowWalls);
  if (wallsGroup) wallsGroup.scale.y = lowWalls ? 0.32 : 1;
}

function topView() {
  const b = planBoundsMeters();
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
  controls.target.set(cx, 0, cz);
  camera.position.set(cx, span * 1.25 + 4, cz + 0.01);
}

function frameCameraIfFar() {
  const b = planBoundsMeters();
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  if (!framedOnce || controls.target.distanceTo(new THREE.Vector3(cx, 0, cz)) > 30) {
    const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ, 4);
    controls.target.set(cx, 0, cz);
    camera.position.set(cx + span * 0.55, span * 0.8, cz + span * 0.95);
    framedOnce = true;
  }
}

// ---------- properties panel ----------

function syncPropsPanel() {
  const body = document.getElementById('props-3d-body');
  body.innerHTML = '';

  const addTitle = t => {
    const h = document.createElement('div');
    h.style.fontWeight = '600';
    h.style.marginBottom = '8px';
    h.textContent = t;
    body.appendChild(h);
  };
  const addSwatches = (current, apply) => {
    const row = document.createElement('div');
    row.className = 'swatch-row';
    for (const c of PALETTE) {
      const s = document.createElement('div');
      s.className = 'swatch';
      s.style.background = c;
      s.title = c;
      s.addEventListener('click', () => apply(c));
      row.appendChild(s);
    }
    const custom = document.createElement('input');
    custom.type = 'color';
    custom.value = current || '#cccccc';
    custom.style.width = '26px';
    custom.style.height = '26px';
    custom.addEventListener('input', () => apply(custom.value));
    row.appendChild(custom);
    body.appendChild(row);
  };

  if (selected?.kind === 'furniture') {
    const f = state.furniture.find(x => x.id === selected.id);
    if (!f) { selected = null; return syncPropsPanel(); }
    const def = CATALOG[f.type];
    addTitle(def?.label ?? f.type);
    addSwatches(f.color, c => { f.color = c; emitChange('furniture'); syncPropsPanel(); });

    const sizeRow = document.createElement('div');
    sizeRow.className = 'prop-row';
    sizeRow.style.marginTop = '10px';
    const sizeLab = document.createElement('label');
    const fmtSize = v => `Size ×${Number(v).toFixed(2)}`;
    sizeLab.textContent = fmtSize(f.scale || 1);
    const sizeInp = document.createElement('input');
    sizeInp.type = 'range';
    sizeInp.min = '0.5'; sizeInp.max = '2'; sizeInp.step = '0.05';
    sizeInp.value = f.scale || 1;
    sizeInp.addEventListener('input', () => {
      f.scale = parseFloat(sizeInp.value);
      sizeLab.textContent = fmtSize(f.scale);
      const g = furnitureGroup.children.find(c => c.userData.furnitureId === f.id);
      if (g) g.scale.setScalar(f.scale);
    });
    sizeInp.addEventListener('change', () => emitChange('furniture'));
    sizeRow.append(sizeLab, sizeInp);
    body.appendChild(sizeRow);

    const btns = document.createElement('div');
    btns.style.display = 'flex';
    btns.style.gap = '6px';
    btns.style.marginTop = '10px';
    const mk = (label, fn) => {
      const b = document.createElement('button');
      b.className = 'ghost-btn';
      b.style.flex = '1';
      b.textContent = label;
      b.addEventListener('click', fn);
      return b;
    };
    btns.append(
      mk('⟲ Rotate', () => { f.rotY = (f.rotY || 0) + Math.PI / 8; emitChange('furniture'); }),
      mk('Duplicate', () => {
        state.furniture.push({ ...f, id: uid(), x: f.x + 0.5, z: f.z + 0.5 });
        emitChange('furniture');
      }),
    );
    body.appendChild(btns);

    const del = document.createElement('button');
    del.className = 'danger-btn';
    del.textContent = 'Delete (Del)';
    del.addEventListener('click', () => {
      state.furniture = state.furniture.filter(x => x.id !== f.id);
      selected = null;
      syncPropsPanel();
      emitChange('furniture');
    });
    body.appendChild(del);
  } else if (selected?.kind === 'walls') {
    addTitle('Walls');
    addSwatches(state.wallColor, c => { state.wallColor = c; emitChange('style'); });
  } else if (selected?.kind === 'floor') {
    addTitle('Floor');
    const row = document.createElement('div');
    row.className = 'prop-row';
    row.innerHTML = '<label>Material</label>';
    const sel = document.createElement('select');
    for (const [v, l] of [['wood', 'Wood'], ['tile', 'Tile'], ['dark-tile', 'Dark tile'],
      ['concrete', 'Concrete'], ['carpet', 'Carpet']]) {
      const o = document.createElement('option');
      o.value = v; o.textContent = l;
      sel.appendChild(o);
    }
    sel.value = state.floorKind;
    sel.addEventListener('change', () => {
      state.floorKind = sel.value;
      if (sel.value === 'dark-tile') state.floorColor = '#4a4d52';
      if (sel.value === 'tile') state.floorColor = '#d8d4cc';
      emitChange('style');
      syncPropsPanel();
    });
    row.appendChild(sel);
    body.appendChild(row);
    const gap = document.createElement('div');
    gap.style.height = '8px';
    body.appendChild(gap);
    addSwatches(state.floorColor, c => { state.floorColor = c; emitChange('style'); });
  } else {
    const p = document.createElement('p');
    p.className = 'muted';
    p.innerHTML = 'Click furniture, a wall or the floor to edit it.<br><br>' +
      'Drag furniture to move — it snaps back-to-wall near walls, hold ' +
      '<b>Alt</b> for free placement. <b>R</b> rotates, <b>Del</b> removes, ' +
      '<b>Ctrl+Z</b> undoes.';
    body.appendChild(p);
  }
}

// ---------- PNG snapshot ----------

function exportSnapshot() {
  const helperWasVisible = selectionHelper.visible;
  selectionHelper.visible = false;
  renderer.render(scene, camera); // fresh frame: the GL buffer is not preserved
  canvas.toBlob(blob => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `room-design-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
    URL.revokeObjectURL(a.href);
  }, 'image/png');
  selectionHelper.visible = helperWasVisible;
  setStatus('Snapshot saved as PNG.');
}

function setStatus(t) { statusEl.textContent = t; }
