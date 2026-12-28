// ─────────────────────────────────────────────────────────────────────────────
// client/world/Places.js
// Everything people built: the village, the tower, the library, Dorian's site,
// the dock and the lanterns. Solid parts are registered with the world so they
// can be walked around.
// ─────────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';
import { MeshBuilder, solidMaterial, glowMaterial } from './MeshBuilder.js';
import { VILLAGE, TOWER, KAEL_SEAT, LIBRARY, SITE, DOCK, PATHS, SABLE_ROUTE, seededRandom } from './layout.js';
import { terrainHeight } from './Terrain.js';

const STONE = ['#a89f97', '#988f8a', '#b5aca1'];
const WOOD = '#6b4a34', WOOD_LIGHT = '#94694a', WARM = '#ffc56b';

export function buildPlaces(scene, world) {
  const solid = new MeshBuilder();
  const glow  = new MeshBuilder();
  const random = seededRandom(42);
  const stone = () => STONE[Math.floor(random() * 3)];

  buildVillage();
  buildLibrary();
  buildSite();
  buildDock();
  buildLanterns();
  buildTower();

  const buildings = solid.mesh(solidMaterial);
  scene.add(buildings);
  scene.add(glow.mesh(glowMaterial, { cast: false, receive: false }));
  buildGateLamp();

  const light = (x, y, z, color, power, range) => {
    const l = new THREE.PointLight(color, power, range, 1.6);
    l.position.set(x, y, z);
    l.userData.power = power;
    scene.add(l);
    return l;
  };
  const lights = [
    light(VILLAGE.x, 4.6, VILLAGE.z, 0xffb060, 60, 34),
    light(LIBRARY.x, LIBRARY.y + 3, LIBRARY.z - 1, 0xffc27a, 26, 18),
    light(TOWER.x, TOWER.top + 3, TOWER.z, 0x9db6ff, 60, 40),
  ];
  return { lights, buildings };

  // ── Village ─────────────────────────────────────────────────────────────────

  function buildVillage() {
    const { x: cx, z: cz, radius, gateHalfWidth } = VILLAGE;

    // Ring wall with a gap at the gate
    const count = 60;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.05;
      const x = cx + Math.cos(a) * radius, z = cz + Math.sin(a) * radius;
      if (z > cz && Math.abs(x) < gateHalfWidth + 2.6) continue;
      solid.at(x, 0, z, -a + Math.PI / 2);
      const h = 3.1 + random() * 0.25;
      solid.add('box', stone(), [0, h / 2 - 0.3, 0], [3.0, h + 0.6, 1.1]);
      solid.add('box', stone(), [-0.75, h + 0.25, 0], [0.8, 0.55, 1.15]);
      solid.add('box', stone(), [0.75, h + 0.25, 0], [0.8, 0.55, 1.15]);
    }

    // Gate
    const gz = cz + radius;
    solid.at(0, 0, gz);
    for (const side of [-1, 1]) {
      const x = side * (gateHalfWidth + 1.5);
      solid.add('cylinder', stone(), [x, 2.8, 0], [3, 6.2, 3]);
      solid.add('cylinder', '#8d857f', [x, 5.95, 0], [3.4, 0.5, 3.4]);
      solid.add('cone', '#8e4a45', [x, 7.4, 0], [3.9, 2.5, 3.9]);
      glow.at(0, 0, gz).add('box', WARM, [x, 4.2, 1.5], [0.5, 0.8, 0.1]);
      world.addCircle(x, gz, 1.55, 12);
    }
    solid.add('box', WOOD, [0, 5.0, 0], [6.4, 0.5, 0.7]);
    solid.add('box', WOOD_LIGHT, [0, 4.4, 0], [6.2, 0.3, 0.4]);
    solid.add('box', '#c8674f', [-1.4, 3.7, 0.25], [0.9, 1.2, 0.05]);
    solid.add('box', '#d9b25c', [1.4, 3.7, 0.25], [0.9, 1.2, 0.05]);

    // Houses face the square
    const roofs = ['#a8534a', '#b4694a', '#8b4e5c', '#a37a4a', '#6f6a8c'];
    const walls = ['#ead9bd', '#e2c9a4', '#d9cfc2', '#e8d2b4'];
    for (let i = 0; i < 9; i++) {
      const a = Math.PI / 2 + ((i + 1) / 10) * Math.PI * 2;
      const x = cx + Math.cos(a) * 18.6, z = cz + Math.sin(a) * 18.6;
      const w = 5 + random() * 1.4, d = 4.4 + random() * 0.8, h = 2.9 + random() * 0.9;
      house(x, z, Math.PI / 2 - a + Math.PI, w, d, h, walls[i % 4], roofs[i % 5]);
    }

    // Nila's crate, just outside the wall
    solid.at(-6.6, 0, -11.35, 0.5).add('box', WOOD_LIGHT, [0, 0.22, 0], [0.8, 0.46, 0.6]).add('box', WOOD, [0, 0.42, 0], [0.86, 0.07, 0.66]);
    world.addCircle(-6.6, -11.35, 0.35, 1);

    // Fountain
    solid.at(cx, 0, cz);
    solid.add('cylinder', '#a79d94', [0, 0.3, 0], [4.2, 0.7, 4.2]);
    solid.add('cylinder', '#5fa3b8', [0, 0.64, 0], [3.6, 0.06, 3.6]);
    solid.add('taper', '#b8aea4', [0, 1.2, 0], [0.9, 1.6, 0.9]);
    solid.add('cylinder', '#a79d94', [0, 2.05, 0], [1.9, 0.2, 1.9]);
    solid.add('ball', '#d9b25c', [0, 2.5, 0], [0.6, 0.6, 0.6]);
    world.addCircle(cx, cz, 2.2, 3);

    // Market stalls
    [[0.75, '#c8674f'], [2.45, '#5a8c6e'], [-0.7, '#d9a845']].forEach(([a, color]) => {
      const x = cx + Math.cos(a) * 9.3, z = cz + Math.sin(a) * 9.3;
      solid.at(x, 0, z, Math.PI / 2 - a + Math.PI);
      solid.add('box', WOOD_LIGHT, [0, 0.5, 0], [2.6, 1, 1.1]);
      for (const px of [-1.25, 1.25]) for (const pz of [-0.6, 0.6]) solid.add('cylinder', WOOD, [px, 1.2, pz], [0.11, 2.4, 0.11]);
      for (let s = 0; s < 6; s++) solid.add('box', s % 2 ? '#f2e6cf' : color, [-1.25 + s * 0.5, 2.5, 0.1], [0.5, 0.08, 1.8], [0.22, 0, 0]);
      for (let s = 0; s < 9; s++) solid.add('ball', ['#c9483b', '#d9943a', '#8aa84a'][s % 3], [-1 + (s % 5) * 0.48, 1.1, -0.25 + Math.floor(s / 5) * 0.4], [0.24, 0.24, 0.24]);
      world.addCircle(x, z, 1.5, 3);
    });

    // Festival lights strung around the square
    const poles = [];
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) / 8 * Math.PI * 2;
      const x = cx + Math.cos(a) * 11.6, z = cz + Math.sin(a) * 11.6;
      solid.at(x, 0, z).add('cylinder', WOOD, [0, 2.1, 0], [0.16, 4.2, 0.16]);
      world.addCircle(x, z, 0.25, 4);
      poles.push([x, z]);
    }
    solid.at(); glow.at();
    const colors = ['#ffcf7a', '#ff9f6b', '#ffe3a8', '#f7a6a0'];
    const string = (x0, z0, x1, z1, y1) => {
      for (let k = 0; k <= 10; k++) {
        const f = k / 10, sag = Math.sin(f * Math.PI) * 0.8;
        glow.add('ball', colors[k % 4], [x0 + (x1 - x0) * f, 4.1 + (y1 - 4.1) * f - sag, z0 + (z1 - z0) * f], [0.17, 0.2, 0.17]);
      }
    };
    poles.forEach(([x, z], i) => {
      const next = poles[(i + 1) % 8];
      string(x, z, next[0], next[1], 4.1);
      if (i % 2) string(x, z, cx, cz, 4.4);
    });
  }

  function house(x, z, heading, w, d, h, wall, roof) {
    solid.at(x, 0, z, heading);
    glow.at(x, 0, z, heading);
    solid.add('box', '#8f867f', [0, 0.1, 0], [w + 0.3, 0.6, d + 0.3]);
    solid.add('box', wall, [0, h / 2 + 0.2, 0], [w, h, d]);
    const ridge = h + 0.2, rise = 1.7 + random() * 0.7;
    solid.add('gable', wall, [0, ridge, 0], [d, rise, w - 0.06], [0, Math.PI / 2, 0]);
    const slope = Math.atan2(rise, d / 2), length = Math.hypot(rise, d / 2) + 0.55;
    for (const side of [-1, 1]) {
      solid.add('box', roof, [0, ridge + rise / 2 + 0.02, side * (d / 4 + 0.08)], [w + 0.8, 0.2, length], [side * slope, 0, 0]);
    }
    solid.add('box', WOOD, [0, ridge + rise + 0.16, 0], [w + 0.9, 0.16, 0.24]);
    for (const px of [-w / 2, w / 2]) for (const pz of [-d / 2, d / 2]) solid.add('box', WOOD, [px, h / 2 + 0.2, pz], [0.24, h, 0.24]);
    solid.add('box', WOOD, [0, h * 0.62 + 0.3, d / 2], [w, 0.16, 0.14]);
    solid.add('box', '#7d766f', [w * 0.28, ridge + rise * 0.9, -d * 0.18], [0.6, 1.7, 0.6]);
    // Front (+z)
    solid.add('box', '#5b3b29', [0, 1.1, d / 2 + 0.03], [1.05, 1.9, 0.12]);
    solid.add('box', '#8f867f', [0, 0.1, d / 2 + 0.5], [1.5, 0.24, 0.8]);
    for (const px of [-w * 0.32, w * 0.32]) {
      solid.add('box', WOOD, [px, 1.55, d / 2 + 0.02], [1.0, 1.0, 0.1]);
      glow.add('box', WARM, [px, 1.55, d / 2 + 0.05], [0.78, 0.78, 0.1]);
      solid.add('box', WOOD, [px, 1.55, d / 2 + 0.1], [0.07, 0.8, 0.06]);
      solid.add('box', WOOD_LIGHT, [px, 0.98, d / 2 + 0.2], [1.05, 0.2, 0.3]);
      for (let f = 0; f < 4; f++) solid.add('ball', ['#e07a6a', '#f0c75e', '#e9a3b5'][Math.floor(random() * 3)], [px - 0.36 + f * 0.24, 1.14, d / 2 + 0.22], [0.2, 0.2, 0.2]);
    }
    world.addBox(x, z, w / 2 + 0.2, d / 2 + 0.2, heading, h + rise);
  }

  function buildGateLamp() {
    // Its own mesh: WorldEffectSystem brightens it when Mira is pleased
    const material = new THREE.MeshStandardMaterial({ color: 0xfff4cc, emissive: 0xffa820, emissiveIntensity: 2.2 });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), material);
    lamp.position.set(0, 4.0, VILLAGE.z + VILLAGE.radius + 0.4);
    const lampLight = new THREE.PointLight(0xffc070, 2.0, 22, 1.2);
    lampLight.position.copy(lamp.position);
    lampLight.position.z += 0.8;
    scene.add(lamp, lampLight);
    Object.assign(scene.userData, { gateLamp: lamp, gateLampMat: material, gateLampLight: lampLight });
  }

  // ── Library ─────────────────────────────────────────────────────────────────

  function buildLibrary() {
    const { x, z, y } = LIBRARY;
    solid.at(x, y, z);
    glow.at(x, y, z);
    solid.add('cylinder', '#a39a94', [0, -0.12, 0], [10.6, 0.4, 10.6]);
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) / 8 * Math.PI * 2, px = Math.cos(a) * 4.6, pz = Math.sin(a) * 4.6;
      solid.add('cylinder', '#cfc6ba', [px, 2, pz], [0.55, 4, 0.55]);
      solid.add('box', '#b8aea4', [px, 0.15, pz], [0.85, 0.3, 0.85]);
      solid.add('box', '#b8aea4', [px, 4, pz], [0.85, 0.3, 0.85]);
      world.addCircle(x + px, z + pz, 0.45, y + 4);
    }
    solid.add('cylinder', '#bdb3a8', [0, 4.35, 0], [10.6, 0.4, 10.6]);
    solid.add('cone', '#2f6d70', [0, 6.1, 0], [11.4, 3.2, 11.4]);
    solid.add('ball', '#d9b25c', [0, 7.9, 0], [0.6, 0.6, 0.6]);
    const books = ['#a8534a', '#4a6fa5', '#5a8c6e', '#d9b25c', '#7b5a8c', '#e2d4b8'];
    for (const [a, w] of [[0.2, 3], [1.57, 3.2], [2.94, 3]]) {
      const px = Math.cos(a) * 3.5, pz = Math.sin(a) * 3.5, heading = Math.PI / 2 - a + Math.PI;
      solid.at(x + px, y, z + pz, heading);
      solid.add('box', WOOD, [0, 1.35, -0.2], [w, 2.6, 0.1]);
      for (let s = 0; s < 4; s++) {
        solid.add('box', WOOD_LIGHT, [0, 0.2 + s * 0.8, 0], [w, 0.08, 0.5]);
        if (s === 3) continue;
        for (let bx = -w / 2 + 0.12; bx < w / 2 - 0.1; bx += 0.13 + random() * 0.07) {
          if (random() < 0.12) continue;
          const bh = 0.42 + random() * 0.2;
          solid.add('box', books[Math.floor(random() * 6)], [bx, 0.24 + s * 0.8 + bh / 2, 0.02], [0.1, bh, 0.34]);
        }
      }
      world.addBox(x + px, z + pz, w / 2, 0.4, heading, y + 3);
    }
    solid.at(x, y, z).add('box', WOOD_LIGHT, [0, 0.85, 0.2], [1.9, 0.1, 1]).add('box', WOOD, [0, 0.42, 0.2], [1.5, 0.8, 0.6]);
    solid.add('box', '#efe2bd', [-0.3, 0.92, 0.2], [0.6, 0.03, 0.45], [0, 0.3, 0]).add('box', '#efe2bd', [0.4, 0.92, 0.1], [0.5, 0.03, 0.4], [0, -0.4, 0]);
    glow.add('ball', WARM, [0.75, 1.1, 0.4], [0.16, 0.26, 0.16]);
    glow.add('ball', '#ffd99a', [0, 3.4, 0], [0.6, 0.6, 0.6]);
    world.addCircle(x, z + 0.2, 1.1, y + 1.5);
  }

  // ── Dorian's site ───────────────────────────────────────────────────────────

  function buildSite() {
    for (let i = 0; i < 9; i++) {
      const a = -1.35 + i * 0.34, r = 6.4;
      const x = SITE.x + Math.cos(a) * r, z = SITE.z + Math.sin(a) * r;
      const h = [6, 6, 6, 5.2, 6, 3.4, 4.4, 2, 1.1][i];
      solid.at(x, 0, z, -a);
      solid.add('box', '#c9c2ba', [0, 0.25, 0], [1.4, 0.6, 1.4]);
      solid.add('taper', '#dcd6ce', [0, h / 2 + 0.4, 0], [1.1, h, 1.1]);
      if (h === 6) solid.add('box', '#c9c2ba', [0, h + 0.6, 0], [1.4, 0.4, 1.4]);
      world.addCircle(x, z, 0.75, h);
    }
    solid.at(SITE.x, 0, SITE.z);
    for (const a of [-1.18, -0.84]) solid.add('box', '#d3ccc3', [Math.cos(a) * 6.4, 7.05, Math.sin(a) * 6.4], [1.1, 0.5, 2.7], [0, -a, 0]);
    // Scaffold, blocks and a drawing table
    for (const [px, pz] of [[3.6, 3.4], [5.4, 3.4], [3.6, 5], [5.4, 5]]) solid.add('cylinder', WOOD, [px, 2.2, pz], [0.13, 4.4, 0.13]);
    for (const h of [1.6, 3.2]) solid.add('box', WOOD_LIGHT, [4.5, h, 4.2], [2.2, 0.1, 1.9]);
    world.addBox(SITE.x + 4.5, SITE.z + 4.2, 1, 0.9, 0, 5);
    for (let i = 0; i < 7; i++) solid.add('box', stone(), [-1.5 + (i % 4) * 1.05, 0.35 + Math.floor(i / 4) * 0.66, -4.6], [0.98, 0.64, 0.8], [0, (random() - 0.5) * 0.15, 0]);
    world.addBox(SITE.x + 0.1, SITE.z - 4.6, 2.2, 0.5, 0, 2);
    solid.add('box', WOOD_LIGHT, [-3, 0.95, 3.6], [2, 0.08, 1.2], [0.18, 0.4, 0]).add('box', WOOD, [-3, 0.45, 3.6], [1.4, 0.9, 0.6], [0, 0.4, 0]);
    solid.add('box', '#cfe0ea', [-3, 1.02, 3.6], [1.4, 0.03, 0.8], [0.18, 0.4, 0]);
    world.addCircle(SITE.x - 3, SITE.z + 3.6, 1.1, 2);
  }

  // ── Dock ────────────────────────────────────────────────────────────────────

  function buildDock() {
    solid.at();
    for (let x = DOCK.x0; x <= DOCK.x1; x += 0.62) {
      solid.add('box', random() < 0.5 ? WOOD_LIGHT : '#a57c58', [x, DOCK.y - 0.07, DOCK.z], [0.56, 0.12, DOCK.halfWidth * 2 + random() * 0.2]);
    }
    for (let x = DOCK.x0 + 1; x <= DOCK.x1; x += 4) for (const s of [-1, 1]) {
      solid.add('cylinder', WOOD, [x, DOCK.y - 1.5, DOCK.z + s * DOCK.halfWidth], [0.24, 4.4, 0.24]);
    }
    // A small boat, waiting
    solid.at(DOCK.x1 - 3, -0.62, DOCK.z + 3, 0.25);
    solid.add('box', '#7d4f3a', [0, 0, 0], [3.4, 0.14, 1.1]);
    for (const s of [-1, 1]) solid.add('box', '#94604a', [0, 0.28, s * 0.62], [3.6, 0.55, 0.12], [s * 0.25, 0, 0]);
    for (const s of [-1, 1]) solid.add('box', '#94604a', [s * 1.75, 0.28, 0], [0.12, 0.55, 1.2], [0, 0, -s * 0.3]);
    solid.add('box', WOOD_LIGHT, [0.4, 0.34, 0], [0.4, 0.07, 1.15]);
    lantern(DOCK.x1 - 0.5, DOCK.z - DOCK.halfWidth + 0.2, DOCK.y);
  }

  // ── Lanterns along the paths ────────────────────────────────────────────────

  function lantern(x, z, y = terrainHeight(x, z)) {
    solid.at(x, y, z);
    solid.add('cylinder', '#4d4048', [0, 1.1, 0], [0.13, 2.4, 0.13]);
    solid.add('box', '#4d4048', [0, 2.3, 0], [0.4, 0.06, 0.4]);
    solid.add('pyramid', '#4d4048', [0, 2.86, 0], [0.5, 0.26, 0.5]);
    glow.at(x, y, z).add('box', WARM, [0, 2.53, 0], [0.26, 0.38, 0.26]);
    world.addCircle(x, z, 0.22, y + 3);
  }

  function buildLanterns() {
    const sable = new THREE.CatmullRomCurve3(SABLE_ROUTE.map(([x, z]) => new THREE.Vector3(x, 0, z)), true).getSpacedPoints(500);
    const inSablesWay = (x, z) => sable.some((p) => Math.hypot(p.x - x, p.z - z) < 1.1);
    for (const path of PATHS) {
      const curve = new THREE.CatmullRomCurve3(path.map(([x, z]) => new THREE.Vector3(x, 0, z)));
      const n = Math.floor(curve.getLength() / 13);
      for (let i = 1; i <= n; i++) {
        const p = curve.getPointAt((i - 0.4) / n), t = curve.getTangentAt((i - 0.4) / n);
        const side = i % 2 ? 1 : -1;
        const x = p.x - t.z * 2.5 * side, z = p.z + t.x * 2.5 * side;
        const behindSpawn = Math.abs(x) < 5 && z > 0 && z < 16; // would block the opening view
        if (Math.hypot(x, z) > 6 && !behindSpawn && !inSablesWay(x, z) && z > VILLAGE.z + VILLAGE.radius + 3 && Math.hypot(x - TOWER.x, z - TOWER.z) > 11) lantern(x, z);
      }
    }
  }

  // ── Tower ───────────────────────────────────────────────────────────────────

  function buildTower() {
    const T = TOWER, height = T.top - T.base;
    solid.at(T.x, T.base, T.z);
    glow.at(T.x, T.base, T.z);

    solid.add(new THREE.CylinderGeometry(T.radius, T.radius + 0.1, height + 1, 20), '#8f8aa0', [0, height / 2 - 0.5, 0]);
    for (let k = 0; k < 8; k++) solid.add(new THREE.CylinderGeometry(T.radius + 0.09, T.radius + 0.09, 0.3, 20), '#a49fb3', [0, 1.7 + k * 3.5, 0]);
    solid.add(new THREE.CylinderGeometry(T.radius + 0.05, T.radius + 0.05, 0.2, 24), '#b9b2bd', [0, height - 0.08, 0]);

    // The winding stair
    const steps = T.turns * 46, middle = (T.radius + T.stairOuter) / 2, width = T.stairOuter - T.radius;
    for (let i = 0; i < steps; i++) {
      const f = (i + 0.5) / steps, a = T.startAngle + f * T.turns * Math.PI * 2;
      const y = f * height;
      solid.add('box', i % 2 ? '#aaa3b2' : '#9c95a6', [Math.cos(a) * middle, y - 0.2, Math.sin(a) * middle], [width + 0.1, 0.42, 1.06], [0, -a, 0]);
      if (i % 4 === 0 && i > 4) {
        const r = T.stairOuter - 0.08;
        solid.add('cylinder', '#4f485c', [Math.cos(a) * r, y + 0.5, Math.sin(a) * r], [0.1, 1.1, 0.1]);
      }
      if (i > 4) {
        const r = T.stairOuter - 0.08;
        solid.add('box', '#5d556c', [Math.cos(a) * r, y + 1.02, Math.sin(a) * r], [0.1, 0.09, 1.08], [0, -a, 0]);
      }
      if (i % 23 === 11) {
        const r = T.radius + 0.12;
        glow.add('box', '#ffd08a', [Math.cos(a) * r, y + 2.4, Math.sin(a) * r], [0.12, 0.5, 0.34], [0, -a, 0]);
      }
    }

    // Summit: parapet with an opening where the stair arrives, and a beacon
    for (let i = 0; i < 26; i++) {
      const a = T.startAngle + 0.18 + (i / 26) * (Math.PI * 2 - 0.75);
      solid.add('box', i % 2 ? '#a49fb3' : '#8f8aa0', [Math.cos(a) * 4.85, height + (i % 2 ? 0.55 : 0.4), Math.sin(a) * 4.85], [0.35, i % 2 ? 1.1 : 0.8, 1.1], [0, -a, 0]);
    }
    solid.add('taper', '#6d667c', [0, height + 0.6, 0], [1.3, 1.2, 1.3]);
    glow.add('ball', '#b9c9ff', [0, height + 1.9, 0], [1.1, 1.3, 1.1]);
    world.addCircle(T.x, T.z, 0.9, Infinity, T.top - 1);

    // Kael's seat, at the foot of the stair
    solid.at(KAEL_SEAT.x, terrainHeight(KAEL_SEAT.x, KAEL_SEAT.z), KAEL_SEAT.z, Math.PI).add('box', '#9c95a6', [0, 0.22, -0.12], [1.8, 0.46, 0.8]).add('box', '#aaa3b2', [0, 0.08, 0.5], [2.2, 0.2, 0.8]);
    world.addBox(KAEL_SEAT.x, KAEL_SEAT.z, 0.9, 0.5, 0, 4);
  }
}
