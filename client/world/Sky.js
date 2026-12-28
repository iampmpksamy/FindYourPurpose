// ─────────────────────────────────────────────────────────────────────────────
// client/world/Sky.js
// Sky dome, sun and moon, stars, clouds, floating islands, and the time of day.
// Time comes from the clock, so every player shares the same sky.
// ─────────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';
import { MeshBuilder, solidMaterial } from './MeshBuilder.js';
import { seededRandom } from './layout.js';

const DAY_LENGTH_MS = 24 * 60 * 1000;

// t: 0 dawn · 0.25 noon · 0.5 sunset · 0.75 midnight
// Light intensity dips near 0.57 and 0.95, where sun and moon change places.
const KEYS = [
  { t: 0.00, top: '#5f7fc0', horizon: '#ffc79a', light: '#ffcfa0', sun: 2.0, fill: 1.5, stars: 0.1 },
  { t: 0.10, top: '#4f8fd8', horizon: '#d8e8ee', light: '#fff0d6', sun: 2.8, fill: 1.9, stars: 0 },
  { t: 0.38, top: '#4a86cf', horizon: '#e6e4d2', light: '#ffeccb', sun: 2.8, fill: 1.8, stars: 0 },
  { t: 0.50, top: '#46559c', horizon: '#ff9f66', light: '#ffc08a', sun: 2.5, fill: 2.1, stars: 0.1 },
  { t: 0.57, top: '#2b2f6b', horizon: '#b4687f', light: '#ff9a6a', sun: 0.1, fill: 1.8, stars: 0.6 },
  { t: 0.63, top: '#0e1540', horizon: '#33437c', light: '#a9bdff', sun: 1.3, fill: 1.5, stars: 1 },
  { t: 0.89, top: '#0e1540', horizon: '#33437c', light: '#a9bdff', sun: 1.3, fill: 1.5, stars: 1 },
  { t: 0.95, top: '#303f82', horizon: '#a87590', light: '#c9b4d8', sun: 0.1, fill: 1.8, stars: 0.5 },
  { t: 1.00, top: '#5f7fc0', horizon: '#ffc79a', light: '#ffcfa0', sun: 2.0, fill: 1.5, stars: 0.1 },
].map(k => ({ ...k, top: new THREE.Color(k.top), horizon: new THREE.Color(k.horizon), light: new THREE.Color(k.light) }));

export class Sky {
  constructor(scene) {
    this._scene = scene;
    this._fixedTime = null;

    /** Read by AtmosphereSystem and World each frame */
    this.state = {
      top: new THREE.Color(), horizon: new THREE.Color(), light: new THREE.Color(),
      sun: 1, fill: 1, stars: 0, night: 0, lightDirection: new THREE.Vector3(0, 1, 0),
    };

    this._uniforms = {
      uTop:     { value: this.state.top },
      uHorizon: { value: this.state.horizon },
      uLight:   { value: this.state.light },
      uDir:     { value: this.state.lightDirection },
      uStars:   { value: 0 },
      uDisc:    { value: 1 },
      uTime:    { value: 0 },
    };
    this._dome = new THREE.Mesh(
      new THREE.SphereGeometry(600, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this._uniforms,
        vertexShader: `varying vec3 vDir;
          void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `varying vec3 vDir;
          uniform vec3 uTop, uHorizon, uLight, uDir; uniform float uStars, uDisc, uTime;
          float hash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
          void main() {
            vec3 d = normalize(vDir);
            float up = max(d.y, 0.0);
            vec3 col = mix(uHorizon, uTop, pow(smoothstep(0.0, 0.62, up), 0.62));
            float a = max(dot(d, uDir), 0.0);
            col += uLight * (pow(a, 6.0) * 0.14 + pow(a, 60.0) * 0.28);
            col += uLight * smoothstep(0.9988, 0.9992, a) * uDisc;
            vec3 cell = floor(d * 170.0);
            float h = hash(cell);
            float twinkle = 0.65 + 0.35 * sin(uTime * 2.0 + h * 900.0);
            float star = step(0.9965, h) * smoothstep(0.5, 0.12, length(fract(d * 170.0) - 0.5));
            col += vec3(0.95, 0.95, 1.0) * star * twinkle * uStars * smoothstep(0.02, 0.25, up);
            gl_FragColor = vec4(col, 1.0);
          }`,
      }),
    );
    this._dome.frustumCulled = false;
    this._dome.renderOrder = -1;
    scene.add(this._dome);

    this._buildClouds();
    this._buildIslands();
    this.update(0, new THREE.Vector3());
  }

  /** Hold the sky at one time (0–1), or pass null to follow the clock again */
  setTime(t) { this._fixedTime = t; }

  update(elapsed, center) {
    const t = this._fixedTime ?? (Date.now() % DAY_LENGTH_MS) / DAY_LENGTH_MS;
    let i = 1;
    while (i < KEYS.length - 1 && t > KEYS[i].t) i++;
    const a = KEYS[i - 1], b = KEYS[i], f = (t - a.t) / (b.t - a.t);
    const s = this.state;
    s.top.copy(a.top).lerp(b.top, f);
    s.horizon.copy(a.horizon).lerp(b.horizon, f);
    s.light.copy(a.light).lerp(b.light, f);
    s.sun   = a.sun   + (b.sun   - a.sun)   * f;
    s.fill  = a.fill  + (b.fill  - a.fill)  * f;
    s.stars = a.stars + (b.stars - a.stars) * f;
    s.night = s.stars;

    if (t < 0.57 || t > 0.95) {
      const day = t > 0.95 ? 0 : t / 0.57;                      // sun: east → west, always south-ish
      const azimuth = -0.35 + day * 3.6;
      const height = Math.max(0.2, Math.sin(day * Math.PI) * 1.1);
      s.lightDirection.set(Math.cos(azimuth), height, Math.sin(azimuth) * 0.75 - 0.15).normalize();
      this._uniforms.uDisc.value = 3;
    } else {
      s.lightDirection.set(-0.45, 0.62, -0.62).normalize();    // moon hangs over the village
      this._uniforms.uDisc.value = 1.2;
    }

    this._uniforms.uStars.value = s.stars;
    this._uniforms.uTime.value = elapsed;
    this._dome.position.copy(center);

    this._clouds.children.forEach((c, k) => {
      c.position.x = ((c.userData.x + elapsed * (0.5 + (k % 3) * 0.25) + 320) % 640) - 320;
    });
    this._cloudMaterial.color.copy(s.horizon).lerp(s.light, 0.45).multiplyScalar(0.5 + (1 - s.night) * 0.55);
    this._islands.forEach((m, k) => {
      m.position.y = m.userData.y + Math.sin(elapsed * 0.25 + k * 2) * 1.4;
      m.rotation.y = elapsed * 0.012 + k;
    });
  }

  _buildClouds() {
    const random = seededRandom(5);
    this._cloudMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.62, fog: false, depthWrite: false });
    this._clouds = new THREE.Group();
    for (let i = 0; i < 16; i++) {
      const b = new MeshBuilder();
      const puffs = 4 + Math.floor(random() * 4);
      for (let k = 0; k < puffs; k++) {
        const size = 12 + random() * 14;
        b.add('ball', '#ffffff', [(k - puffs / 2) * 9, random() * 3, (random() - 0.5) * 9], [size * 1.5, size * 0.42, size]);
      }
      const cloud = b.mesh(this._cloudMaterial, { cast: false, receive: false });
      cloud.userData.x = random() * 640;
      cloud.position.set(0, 95 + random() * 50, (random() - 0.5) * 600);
      this._clouds.add(cloud);
    }
    this._scene.add(this._clouds);
  }

  _buildIslands() {
    const random = seededRandom(21);
    this._islands = [[-70, 48, -95, 1.3], [62, 60, -120, 1.7], [118, 44, -40, 1], [-120, 58, 70, 1.5], [70, 52, 118, 1.2]].map(([x, y, z, k]) => {
      const b = new MeshBuilder();
      b.add('cone', '#75655c', [0, -5, 0], [13, 10, 13], [Math.PI, 0.3, 0]);
      b.add('cone', '#8a7566', [2, -3, 1], [9, 6, 9], [Math.PI, 0, 0.1]);
      b.add('cylinder', '#7f9c4e', [0, 0.3, 0], [13.4, 1, 13.4]);
      for (let i = 0; i < 7; i++) {
        const a = random() * 7, r = random() * 4.5, h = 2.5 + random() * 2.5;
        b.add('cone', i % 2 ? '#476b3f' : '#5c8048', [Math.cos(a) * r, 0.8 + h / 2, Math.sin(a) * r], [2, h, 2]);
      }
      const island = b.mesh(solidMaterial, { cast: false });
      island.scale.setScalar(k);
      island.position.set(x, y, z);
      island.userData.y = y;
      this._scene.add(island);
      return island;
    });
  }
}
