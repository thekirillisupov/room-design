// Procedural furniture: every item is built from Three.js primitives so the
// app needs no external 3D assets. Each factory returns a Group whose origin
// is at the floor, centered on the footprint. Materials with
// `userData.tintable` follow the item's editable color.

import * as THREE from 'three';

const WOOD = 0x8a6748;
const DARKWOOD = 0x5d4632;
const METAL = 0x9aa0a8;
const WHITE = 0xf4f4f2;

function mat(color, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05, ...opts });
  return m;
}
function tintable(color, opts = {}) {
  const m = mat(color, opts);
  m.userData.tintable = true;
  return m;
}

function box(group, material, w, h, d, x = 0, y = 0, z = 0, ry = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.rotation.y = ry;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function cyl(group, material, rTop, rBottom, h, x = 0, y = 0, z = 0, seg = 20) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

// ---------------- factories ----------------
// Each entry: { label, emoji, color (default tint), w, d (footprint, m), make }

export const CATALOG = {
  'bed-double': {
    label: 'Double bed', emoji: '🛏️', color: '#8fa6bd', w: 1.7, d: 2.1,
    make(c) {
      const g = new THREE.Group();
      const fabric = tintable(c);
      box(g, mat(DARKWOOD), 1.7, 0.25, 2.1, 0, 0.125, 0);              // frame
      box(g, fabric, 1.6, 0.22, 1.95, 0, 0.36, 0.05);                  // mattress
      box(g, mat(DARKWOOD), 1.7, 0.8, 0.08, 0, 0.4, -1.01);            // headboard
      box(g, mat(WHITE), 0.6, 0.12, 0.4, -0.42, 0.53, -0.7);           // pillows
      box(g, mat(WHITE), 0.6, 0.12, 0.4, 0.42, 0.53, -0.7);
      box(g, fabric, 1.62, 0.06, 1.1, 0, 0.5, 0.45);                   // blanket
      return g;
    },
  },
  'bed-single': {
    label: 'Single bed', emoji: '🛌', color: '#b08fbd', w: 1.0, d: 2.05,
    make(c) {
      const g = new THREE.Group();
      const fabric = tintable(c);
      box(g, mat(DARKWOOD), 1.0, 0.25, 2.05, 0, 0.125, 0);
      box(g, fabric, 0.92, 0.2, 1.9, 0, 0.34, 0.04);
      box(g, mat(DARKWOOD), 1.0, 0.7, 0.07, 0, 0.35, -0.99);
      box(g, mat(WHITE), 0.55, 0.11, 0.38, 0, 0.49, -0.68);
      box(g, fabric, 0.94, 0.05, 1.0, 0, 0.465, 0.4);
      return g;
    },
  },
  sofa: {
    label: 'Sofa', emoji: '🛋️', color: '#5d7052', w: 2.2, d: 0.95,
    make(c) {
      const g = new THREE.Group();
      const fabric = tintable(c);
      box(g, fabric, 2.2, 0.42, 0.95, 0, 0.21, 0);                     // base
      box(g, fabric, 2.2, 0.55, 0.22, 0, 0.65, -0.365);                // backrest
      box(g, fabric, 0.22, 0.32, 0.95, -0.99, 0.58, 0);                // armrests
      box(g, fabric, 0.22, 0.32, 0.95, 0.99, 0.58, 0);
      box(g, tintable(c), 0.85, 0.14, 0.65, -0.46, 0.49, 0.06);        // cushions
      box(g, tintable(c), 0.85, 0.14, 0.65, 0.46, 0.49, 0.06);
      return g;
    },
  },
  armchair: {
    label: 'Armchair', emoji: '💺', color: '#a8763e', w: 0.9, d: 0.9,
    make(c) {
      const g = new THREE.Group();
      const fabric = tintable(c);
      box(g, fabric, 0.9, 0.4, 0.9, 0, 0.2, 0);
      box(g, fabric, 0.9, 0.5, 0.2, 0, 0.62, -0.35);
      box(g, fabric, 0.18, 0.28, 0.9, -0.36, 0.54, 0);
      box(g, fabric, 0.18, 0.28, 0.9, 0.36, 0.54, 0);
      box(g, fabric, 0.5, 0.12, 0.6, 0, 0.46, 0.08);
      return g;
    },
  },
  'coffee-table': {
    label: 'Coffee table', emoji: '🪵', color: '#8a6748', w: 1.0, d: 0.6,
    make(c) {
      const g = new THREE.Group();
      const wood = tintable(c);
      box(g, wood, 1.0, 0.05, 0.6, 0, 0.42, 0);
      for (const [x, z] of [[-0.44, -0.24], [0.44, -0.24], [-0.44, 0.24], [0.44, 0.24]])
        box(g, wood, 0.05, 0.4, 0.05, x, 0.2, z);
      return g;
    },
  },
  'dining-table': {
    label: 'Dining table', emoji: '🍽️', color: '#9a7250', w: 1.4, d: 0.85,
    make(c) {
      const g = new THREE.Group();
      const wood = tintable(c);
      box(g, wood, 1.4, 0.05, 0.85, 0, 0.74, 0);
      for (const [x, z] of [[-0.62, -0.36], [0.62, -0.36], [-0.62, 0.36], [0.62, 0.36]])
        box(g, wood, 0.06, 0.72, 0.06, x, 0.36, z);
      return g;
    },
  },
  chair: {
    label: 'Chair', emoji: '🪑', color: '#7b5e43', w: 0.46, d: 0.5,
    make(c) {
      const g = new THREE.Group();
      const wood = tintable(c);
      box(g, wood, 0.44, 0.04, 0.44, 0, 0.45, 0);
      box(g, wood, 0.44, 0.45, 0.04, 0, 0.71, -0.2);
      for (const [x, z] of [[-0.19, -0.19], [0.19, -0.19], [-0.19, 0.19], [0.19, 0.19]])
        box(g, wood, 0.04, 0.45, 0.04, x, 0.225, z);
      return g;
    },
  },
  wardrobe: {
    label: 'Wardrobe', emoji: '🚪', color: '#8a6748', w: 1.6, d: 0.62,
    make(c) {
      const g = new THREE.Group();
      const body = tintable(c);
      box(g, body, 1.6, 2.2, 0.6, 0, 1.1, 0);
      box(g, mat(0x3a3a3a), 0.025, 0.3, 0.025, -0.06, 1.1, 0.31);      // handles
      box(g, mat(0x3a3a3a), 0.025, 0.3, 0.025, 0.06, 1.1, 0.31);
      box(g, mat(0x3a3a3a), 1.6, 2.2, 0.005, 0, 1.1, 0.301).scale.setX(0.003); // door seam
      return g;
    },
  },
  desk: {
    label: 'Desk', emoji: '🖥️', color: '#a08560', w: 1.3, d: 0.65,
    make(c) {
      const g = new THREE.Group();
      const wood = tintable(c);
      box(g, wood, 1.3, 0.04, 0.65, 0, 0.74, 0);
      box(g, wood, 0.04, 0.72, 0.6, -0.61, 0.36, 0);
      box(g, wood, 0.04, 0.72, 0.6, 0.61, 0.36, 0);
      box(g, mat(0x2a2d33), 0.55, 0.34, 0.04, 0, 0.95, -0.15);         // monitor
      box(g, mat(0x2a2d33), 0.12, 0.04, 0.16, 0, 0.78, -0.15);
      return g;
    },
  },
  bookshelf: {
    label: 'Bookshelf', emoji: '📚', color: '#7b5e43', w: 0.9, d: 0.32,
    make(c) {
      const g = new THREE.Group();
      const wood = tintable(c);
      box(g, wood, 0.9, 1.9, 0.3, 0, 0.95, 0);
      const inner = mat(0x2c2620);
      for (let i = 0; i < 4; i++)
        box(g, inner, 0.8, 0.34, 0.26, 0, 0.36 + i * 0.42, 0.01);
      const cols = [0xb55a4f, 0x4f7bb5, 0x67a06b, 0xc9a44a];
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 3; j++)
          box(g, mat(cols[(i + j) % 4]), 0.16, 0.26, 0.18, -0.25 + j * 0.25, 0.4 + i * 0.42, 0);
      return g;
    },
  },
  'tv-stand': {
    label: 'TV stand', emoji: '📺', color: '#4a4a4a', w: 1.6, d: 0.42,
    make(c) {
      const g = new THREE.Group();
      box(g, tintable(c), 1.6, 0.45, 0.4, 0, 0.225, 0);
      box(g, mat(0x111114, { roughness: 0.4, metalness: 0.3 }), 1.25, 0.72, 0.05, 0, 0.95, -0.05);
      return g;
    },
  },
  kitchen: {
    label: 'Kitchen run', emoji: '🍳', color: '#d8d2c8', w: 2.4, d: 0.62,
    make(c) {
      const g = new THREE.Group();
      const front = tintable(c);
      box(g, front, 2.4, 0.85, 0.6, 0, 0.425, 0);                      // base cabinets
      box(g, mat(0x6e6259, { roughness: 0.5 }), 2.42, 0.04, 0.64, 0, 0.89, 0); // countertop
      box(g, front, 2.4, 0.7, 0.35, 0, 1.85, -0.12);                   // upper cabinets
      box(g, mat(0x33363b, { roughness: 0.4, metalness: 0.4 }), 0.55, 0.02, 0.5, -0.6, 0.92, 0); // hob
      cyl(g, mat(METAL, { metalness: 0.7, roughness: 0.3 }), 0.04, 0.04, 0.25, 0.6, 1.02, -0.18); // tap
      return g;
    },
  },
  fridge: {
    label: 'Fridge', emoji: '🧊', color: '#e8e8e6', w: 0.7, d: 0.7,
    make(c) {
      const g = new THREE.Group();
      box(g, tintable(c, { roughness: 0.4, metalness: 0.2 }), 0.7, 1.9, 0.68, 0, 0.95, 0);
      box(g, mat(0x9aa0a8), 0.03, 0.5, 0.04, -0.28, 1.35, 0.35);
      box(g, mat(0x9aa0a8), 0.03, 0.35, 0.04, -0.28, 0.65, 0.35);
      return g;
    },
  },
  toilet: {
    label: 'Toilet', emoji: '🚽', color: '#f4f4f2', w: 0.42, d: 0.68,
    make(c) {
      const g = new THREE.Group();
      const ceramic = tintable(c, { roughness: 0.3 });
      box(g, ceramic, 0.4, 0.4, 0.3, 0, 0.55, -0.18);                  // tank
      cyl(g, ceramic, 0.2, 0.16, 0.4, 0, 0.2, 0.1, 24);                // bowl
      cyl(g, ceramic, 0.22, 0.22, 0.05, 0, 0.42, 0.08, 24);            // seat
      return g;
    },
  },
  bathtub: {
    label: 'Bathtub', emoji: '🛁', color: '#f4f4f2', w: 1.7, d: 0.78,
    make(c) {
      const g = new THREE.Group();
      const ceramic = tintable(c, { roughness: 0.25 });
      box(g, ceramic, 1.7, 0.55, 0.78, 0, 0.275, 0);
      box(g, mat(0xcfe3ea, { roughness: 0.15 }), 1.5, 0.04, 0.58, 0, 0.53, 0); // water line
      cyl(g, mat(METAL, { metalness: 0.7, roughness: 0.3 }), 0.025, 0.025, 0.2, -0.7, 0.65, 0);
      return g;
    },
  },
  'washing-machine': {
    label: 'Washer', emoji: '🌀', color: '#eceae6', w: 0.6, d: 0.6,
    make(c) {
      const g = new THREE.Group();
      box(g, tintable(c, { roughness: 0.4 }), 0.6, 0.85, 0.6, 0, 0.425, 0);
      const door = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 0.03, 24),
        mat(0x30343a, { roughness: 0.2, metalness: 0.3 }));
      door.rotation.x = Math.PI / 2;
      door.position.set(0, 0.45, 0.31);
      door.castShadow = true;
      g.add(door);
      return g;
    },
  },
  sink: {
    label: 'Bath vanity', emoji: '🚰', color: '#d8d2c8', w: 0.7, d: 0.5,
    make(c) {
      const g = new THREE.Group();
      box(g, tintable(c), 0.7, 0.8, 0.48, 0, 0.4, 0);
      box(g, mat(WHITE, { roughness: 0.3 }), 0.72, 0.06, 0.5, 0, 0.83, 0);
      cyl(g, mat(METAL, { metalness: 0.7, roughness: 0.3 }), 0.02, 0.02, 0.18, 0, 0.94, -0.15);
      return g;
    },
  },
  rug: {
    label: 'Rug', emoji: '▭', color: '#9a8c98', w: 2.0, d: 1.4,
    make(c) {
      const g = new THREE.Group();
      const m = box(g, tintable(c, { roughness: 1 }), 2.0, 0.02, 1.4, 0, 0.01, 0);
      m.castShadow = false;
      return g;
    },
  },
  plant: {
    label: 'Plant', emoji: '🪴', color: '#4e7a44', w: 0.45, d: 0.45,
    make(c) {
      const g = new THREE.Group();
      cyl(g, mat(0xa86a3c), 0.16, 0.12, 0.3, 0, 0.15, 0);
      const leaves = tintable(c, { roughness: 0.9 });
      const s1 = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), leaves);
      s1.position.set(0, 0.62, 0); s1.castShadow = true; g.add(s1);
      const s2 = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), leaves);
      s2.position.set(0.12, 0.85, 0.06); s2.castShadow = true; g.add(s2);
      return g;
    },
  },
  'floor-lamp': {
    label: 'Floor lamp', emoji: '💡', color: '#e7d9b0', w: 0.4, d: 0.4,
    make(c) {
      const g = new THREE.Group();
      cyl(g, mat(0x3a3d44, { metalness: 0.5, roughness: 0.4 }), 0.14, 0.16, 0.03, 0, 0.015, 0);
      cyl(g, mat(0x3a3d44, { metalness: 0.5, roughness: 0.4 }), 0.015, 0.015, 1.4, 0, 0.72, 0);
      const shade = new THREE.Mesh(
        new THREE.CylinderGeometry(0.13, 0.17, 0.24, 20, 1, true),
        tintable(c, { side: THREE.DoubleSide, emissive: 0x554422 }));
      shade.position.set(0, 1.5, 0);
      shade.castShadow = true;
      g.add(shade);
      const bulb = new THREE.PointLight(0xffe2b0, 8, 6, 2);
      bulb.position.set(0, 1.48, 0);
      g.add(bulb);
      return g;
    },
  },
};

export function createFurniture(type, color) {
  const def = CATALOG[type];
  if (!def) return null;
  const g = def.make(color || def.color);
  g.userData.furnitureType = type;
  return g;
}

export function applyTint(group, colorHex) {
  group.traverse(obj => {
    if (obj.isMesh && obj.material?.userData?.tintable) {
      obj.material.color.set(colorHex);
    }
  });
}
