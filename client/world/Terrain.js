// ─────────────────────────────────────────────────────────────────────────────
// client/world/Terrain.js
// The ground: height function, painted surface and the lake.
// ─────────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';
import {
  WORLD_SIZE, WATER_LEVEL, FLAT_ZONES, LAKE, FOREST, VILLAGE, TOWER, LIBRARY, SITE, PATHS,
  seededRandom, smoothstep,
} from './layout.js';

// ── Noise ─────────────────────────────────────────────────────────────────────

function hash(x, z) {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise, 0–1 */
export function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// ── Height ────────────────────────────────────────────────────────────────────

export function terrainHeight(x, z) {
  let h = noise(x / 38 + 7, z / 38 + 3) * 6 + noise(x / 15 + 20, z / 15) * 1.3;

  for (const f of FLAT_ZONES) {
    const w = 1 - smoothstep(f.r, f.r + f.fall, Math.hypot(x - f.x, z - f.z));
    h += (f.h - h) * w;
  }

  const lake = 1 - smoothstep(LAKE.inner, LAKE.outer, Math.hypot(x - LAKE.x, z - LAKE.z));
  h += (-5 - h) * lake;

  // Mountains close the world in
  const r = Math.hypot(x, z);
  const rise = smoothstep(128, 200, r);
  return h + rise * (14 + noise(x / 24, z / 24) * 38);
}

// ── Painted surface ───────────────────────────────────────────────────────────

function paintGround() {
  const LOW = 256, HIGH = 2048;
  const low = document.createElement('canvas');
  low.width = low.height = LOW;
  const lowCtx = low.getContext('2d');
  const img = lowCtx.createImageData(LOW, LOW);
  const c = new THREE.Color(), mix = new THREE.Color();

  for (let j = 0; j < LOW; j++) {
    for (let i = 0; i < LOW; i++) {
      const x = ((i + 0.5) / LOW - 0.5) * WORLD_SIZE;
      const z = ((j + 0.5) / LOW - 0.5) * WORLD_SIZE;
      const h = terrainHeight(x, z);
      c.set('#6f8f46').lerp(mix.set('#9aa557'), noise(x / 22, z / 22));
      const forest = 1 - smoothstep(FOREST.radius * 0.6, FOREST.radius * 1.15, Math.hypot(x - FOREST.x, z - FOREST.z));
      c.lerp(mix.set('#40592f'), forest * 0.85);
      const shore = 1 - smoothstep(-0.4, 0.9, h);
      c.lerp(mix.set('#cbb585'), shore * (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.outer + 6 ? 1 : 0));
      c.lerp(mix.set('#7d7884'), smoothstep(9, 20, h));
      c.lerp(mix.set('#eef0f6'), smoothstep(27, 36, h));
      const k = (j * LOW + i) * 4;
      const s = c.getStyle().match(/\d+/g);
      img.data[k] = s[0]; img.data[k + 1] = s[1]; img.data[k + 2] = s[2]; img.data[k + 3] = 255;
    }
  }
  lowCtx.putImageData(img, 0, 0);

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = HIGH;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(low, 0, 0, HIGH, HIGH);

  const unit = HIGH / WORLD_SIZE;
  const px = (v) => (v / WORLD_SIZE + 0.5) * HIGH;
  const random = seededRandom(11);
  const dab = (x, z, r, color, alpha) => {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(px(x), px(z), r * unit, r * unit * (0.6 + random() * 0.4), random() * 3, 0, 7);
    ctx.fill();
  };

  // Meadow texture
  for (let i = 0; i < 26000; i++) {
    const x = (random() - 0.5) * 300, z = (random() - 0.5) * 300;
    dab(x, z, 0.2 + random() * 0.5, random() < 0.5 ? '#54733a' : '#b3b866', 0.16);
  }

  // Paths: soft edge, then a worn centre broken up with dabs
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const [width, color, alpha] of [[4.4, '#8b8a50', 0.45], [3, '#a98d62', 0.85], [1.7, '#c2a679', 0.6]]) {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width * unit;
    for (const path of PATHS) {
      ctx.beginPath();
      const curve = new THREE.CatmullRomCurve3(path.map(([x, z]) => new THREE.Vector3(x, 0, z)));
      curve.getPoints(60).forEach((p, i) => (i ? ctx.lineTo(px(p.x), px(p.z)) : ctx.moveTo(px(p.x), px(p.z))));
      ctx.stroke();
    }
  }

  // Paved places
  const pave = (cx, cz, radius, count) => {
    for (let i = 0; i < 60; i++) {
      const a = random() * 7, r = Math.sqrt(random()) * radius;
      dab(cx + Math.cos(a) * r, cz + Math.sin(a) * r, 1.6, '#8f8377', 0.5);
    }
    for (let i = 0; i < count; i++) {
      const a = random() * 7, r = Math.sqrt(random()) * radius;
      dab(cx + Math.cos(a) * r, cz + Math.sin(a) * r, 0.22 + random() * 0.2, ['#b3a698', '#9a8e82', '#c4b8a8'][i % 3], 0.8);
    }
  };
  pave(VILLAGE.x, VILLAGE.z, 11, 1500);
  pave(TOWER.x, TOWER.z, 9.5, 1100);
  pave(LIBRARY.x, LIBRARY.z, 6, 500);
  pave(SITE.x, SITE.z, 7, 420);
  ctx.globalAlpha = 1;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// ── Meshes ────────────────────────────────────────────────────────────────────

export function buildTerrain(scene) {
  const SEGMENTS = 240;
  const geometry = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, SEGMENTS, SEGMENTS).rotateX(-Math.PI / 2);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, terrainHeight(p.getX(i), p.getZ(i)));
  geometry.computeVertexNormals();

  const ground = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map: paintGround() }));
  ground.receiveShadow = true;
  scene.add(ground);

  const water = new THREE.Mesh(
    new THREE.CircleGeometry(LAKE.outer + 2, 64).rotateX(-Math.PI / 2),
    new THREE.MeshPhongMaterial({ color: 0x3f7f9c, specular: 0xffe0b8, shininess: 90, transparent: true, opacity: 0.82 }),
  );
  water.position.set(LAKE.x, WATER_LEVEL, LAKE.z);
  water.receiveShadow = true;

  const uTime = { value: 0 };
  water.material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWater;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWater = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWater;\nuniform float uTime;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 ripple = vec2(
          sin(vWater.x * 1.3 + uTime * 1.1) + sin(vWater.y * 2.1 - uTime * 0.9 + vWater.x),
          cos(vWater.y * 1.5 + uTime) + cos(vWater.x * 2.4 + uTime * 1.3 - vWater.y));
        normal = normalize(normal + (viewMatrix * vec4(ripple.x, 0.0, ripple.y, 0.0)).xyz * 0.055);`);
  };
  scene.add(water);

  return { ground, update: (elapsed) => { uTime.value = elapsed; } };
}
