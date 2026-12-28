// ─────────────────────────────────────────────────────────────────────────────
// client/world/Nature.js
// Trees, grass, flowers, rocks and fireflies. All instanced: thousands of
// plants, a handful of draw calls.
// ─────────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';
import { MeshBuilder } from './MeshBuilder.js';
import { FOREST, LAKE, VILLAGE, TOWER, FLAT_ZONES, WORLD_RADIUS, distanceToPath, seededRandom, smoothstep } from './layout.js';
import { terrainHeight, noise } from './Terrain.js';

const uTime = { value: 0 };

/** Lambert material whose instances lean with the wind, more toward the top */
function swayingMaterial(strength, options = {}) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, ...options });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 root = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float wind = sin(uTime * 1.5 + root.x * 0.32 + root.z * 0.27) + 0.4 * sin(uTime * 3.7 + root.x);
        transformed.x += wind * transformed.y * ${strength.toFixed(4)};`);
  };
  material.customProgramCacheKey = () => `sway${strength}`;
  return material;
}

export function buildNature(scene, world) {
  const random = seededRandom(77);
  const dummy = new THREE.Object3D(), color = new THREE.Color();

  const instances = (geometry, material, spots, shadows) => {
    const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
    spots.forEach((s, i) => {
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(s.tilt || 0, s.turn, 0);
      dummy.scale.set(s.size, s.size * (s.stretch || 1), s.size);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.set(s.color || '#ffffff'));
    });
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };

  /** Free of paths, buildings, water and steep mountains? */
  const open = (x, z, margin) => {
    if (distanceToPath(x, z) < 2.2 + margin) return false;
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.outer - 4 + margin) return false;
    if (Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < VILLAGE.radius + 1.5 + margin) return false;
    return FLAT_ZONES.every((f) => f.x === 0 || Math.hypot(x - f.x, z - f.z) > f.r - 1 + margin);
  };

  // ── Trees ───────────────────────────────────────────────────────────────────

  const pine = new MeshBuilder()
    .add('taper', '#6d4c38', [0, 0.8, 0], [0.55, 1.9, 0.55])
    .add('cone', '#3f6b41', [0, 2.4, 0], [3.3, 2.6, 3.3])
    .add('cone', '#4a7a48', [0, 3.8, 0], [2.6, 2.3, 2.6], [0, 0.5, 0])
    .add('cone', '#598a50', [0, 5.1, 0], [1.7, 2.1, 1.7], [0, 1, 0]).geometry();
  const oak = new MeshBuilder()
    .add('taper', '#7a583f', [0, 1.1, 0], [0.75, 2.5, 0.75])
    .add('cylinder', '#7a583f', [0.5, 2.3, 0], [0.22, 1.4, 0.22], [0, 0, -0.8])
    .add('rock', '#7fa04c', [0, 3.6, 0], [3.4, 2.7, 3.4])
    .add('rock', '#8fae55', [1.1, 3.1, 0.5], [2.2, 1.8, 2.2], [0.5, 0.4, 0])
    .add('rock', '#72944a', [-1, 3.2, -0.5], [2.4, 1.9, 2.4], [0.2, 1.4, 0])
    .add('rock', '#a0bb60', [0.1, 4.5, 0.2], [2.1, 1.5, 2.1], [0, 2, 0.3]).geometry();

  const pines = [], oaks = [];
  const plant = (list, x, z, size, tints) => {
    list.push({ x, y: terrainHeight(x, z) - 0.15, z, size, stretch: 0.9 + random() * 0.35, turn: random() * 7, color: tints[Math.floor(random() * tints.length)] });
    world.addCircle(x, z, 0.42 * size, 50);
  };
  const PINE_TINTS = ['#ffffff', '#e4f0e0', '#d5e2ea', '#f3efd6'];
  const OAK_TINTS = ['#ffffff', '#ffe2a8', '#ffc58f', '#f0f4d0', '#ffb39c'];

  for (let i = 0; i < 520; i++) { // the forest, thinning toward its edge
    const a = random() * Math.PI * 2, r = Math.sqrt(random()) * FOREST.radius * 1.15;
    const x = FOREST.x + Math.cos(a) * r, z = FOREST.z + Math.sin(a) * r;
    if (r > FOREST.radius * 0.8 && random() < 0.5) continue;
    if (Math.hypot(x + 60, z - 17) < 7 || !open(x, z, 1.9)) continue; // a clearing in the middle
    plant(random() < 0.8 ? pines : oaks, x, z, 0.85 + random() * 0.95, PINE_TINTS);
  }
  for (let i = 0; i < 620; i++) { // scattered groves, denser near the mountains
    const a = random() * Math.PI * 2, r = 22 + Math.sqrt(random()) * 128;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const grove = noise(x / 20 + 50, z / 20 + 9) + smoothstep(100, 150, r) * 0.25;
    if (grove < 0.58 || !open(x, z, 2) || Math.hypot(x - FOREST.x, z - FOREST.z) < FOREST.radius) continue;
    plant(noise(x / 40, z / 40 + 30) > 0.5 ? oaks : pines, x, z, 0.8 + random() * 0.8, OAK_TINTS);
  }
  instances(pine, swayingMaterial(0.006), pines, true);
  instances(oak, swayingMaterial(0.008), oaks, true);

  // ── Rocks ───────────────────────────────────────────────────────────────────

  const rocks = [];
  for (let i = 0; i < 190; i++) {
    const a = random() * Math.PI * 2, r = 14 + random() * 140;
    const x = Math.cos(a) * r, z = Math.sin(a) * r, size = 0.4 + random() * random() * 2.4;
    if (!open(x, z, size)) continue;
    rocks.push({ x, y: terrainHeight(x, z) + size * 0.12, z, size, stretch: 0.7, turn: random() * 7, tilt: random() * 0.5, color: ['#ffffff', '#e8e0ea', '#efe6d6'][i % 3] });
    if (size > 0.8) world.addCircle(x, z, size * 0.5, 50);
  }
  instances(new MeshBuilder().add('rock', '#918a94').geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), rocks, true);

  // ── Grass and flowers ───────────────────────────────────────────────────────

  const blade = (x, z, h, lean, turn) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([ // both sides, each lit from above
      -0.05, 0, 0, 0.05, 0, 0, lean, h, lean * 0.6,
      0.05, 0, 0, -0.05, 0, 0, lean, h, lean * 0.6], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    return g.rotateY(turn).translate(x, 0, z);
  };
  const tuft = new MeshBuilder();
  for (let i = 0; i < 6; i++) tuft.add(blade((random() - 0.5) * 0.5, (random() - 0.5) * 0.5, 0.3 + random() * 0.35, (random() - 0.5) * 0.2, i), i % 2 ? '#86a24e' : '#a4b75f');

  const grass = [];
  for (let i = 0; grass.length < 15000 && i < 40000; i++) {
    const a = random() * Math.PI * 2, r = 3 + Math.sqrt(random()) * 118;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!open(x, z, -0.7) || noise(x / 7, z / 7 + 60) < 0.32) continue;
    grass.push({ x, y: terrainHeight(x, z) - 0.03, z, size: 0.7 + random() * 0.8, turn: random() * 7, color: ['#ffffff', '#e6f2c8', '#fff0c4'][i % 3] });
  }
  const grassMesh = instances(tuft.geometry(), swayingMaterial(0.16, { flatShading: false }), grass, false);

  const flower = new MeshBuilder().add('cylinder', '#6c8a44', [0, 0.2, 0], [0.025, 0.4, 0.025]);
  for (let i = 0; i < 5; i++) flower.add('rock', '#ffffff', [Math.cos(i * 1.257) * 0.07, 0.42, Math.sin(i * 1.257) * 0.07], [0.11, 0.05, 0.11]);
  flower.add('rock', '#f4c84f', [0, 0.44, 0], [0.08, 0.06, 0.08]);
  const flowers = [];
  for (let i = 0; i < 6000 && flowers.length < 1300; i++) {
    const a = random() * Math.PI * 2, r = 5 + random() * 105;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!open(x, z, 0) || noise(x / 9 + 90, z / 9) < 0.62) continue;
    const kind = Math.floor(noise(x / 16, z / 16 + 120) * 9.99) % 5;
    flowers.push({ x, y: terrainHeight(x, z), z, size: 0.8 + random() * 0.7, turn: random() * 7, color: ['#ffd9e2', '#ffffff', '#ffc9a3', '#cfd2ff', '#fff0a8'][kind] });
  }
  instances(flower.geometry(), swayingMaterial(0.12), flowers, false);

  // ── Fireflies (pollen by day) ───────────────────────────────────────────────

  const COUNT = 260, points = new Float32Array(COUNT * 3), seeds = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    points.set([(random() - 0.5) * 60, 0.4 + random() * 3.6, (random() - 0.5) * 60], i * 3);
    seeds[i] = random() * 100;
  }
  const flyGeometry = new THREE.BufferGeometry();
  flyGeometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
  flyGeometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 1));
  const flyUniforms = { uTime, uNight: { value: 0 }, uCenter: { value: new THREE.Vector3() } };
  const flies = new THREE.Points(flyGeometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: flyUniforms,
    vertexShader: `attribute float seed; uniform float uTime, uNight; uniform vec3 uCenter; varying float vGlow;
      void main() {
        vec3 p = position;
        p.xz += vec2(sin(uTime * 0.31 + seed), cos(uTime * 0.27 + seed * 1.7)) * 2.4;
        p.xz = mod(p.xz - uCenter.xz + 30.0, 60.0) - 30.0 + uCenter.xz; // wrap around the player
        p.y += uCenter.y + sin(uTime * 0.6 + seed * 2.3) * 0.5;
        vGlow = mix(0.16, 0.5 + 0.5 * sin(uTime * 2.1 + seed * 5.0), uNight);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = mix(26.0, 60.0, uNight) / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying float vGlow; uniform float uNight;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(mix(vec3(1.0, 0.95, 0.8), vec3(1.0, 0.85, 0.35), uNight) * vGlow * smoothstep(0.5, 0.0, d), 1.0);
      }`,
  }));
  flies.frustumCulled = false;
  scene.add(flies);

  return {
    /** Draw fewer grass tufts on slow machines (0–1) */
    setDensity(f) { grassMesh.count = Math.floor(grass.length * f); },
    update(elapsed, center, night) {
      uTime.value = elapsed;
      flyUniforms.uNight.value = night;
      flyUniforms.uCenter.value.copy(center);
    },
    counts: { pines: pines.length, oaks: oaks.length, grass: grass.length, flowers: flowers.length },
  };
}
