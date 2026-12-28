// ─────────────────────────────────────────────────────────────────────────────
// client/world/World.js
// Builds the open world and answers one question for the game loop:
// "if someone tries to walk from here in this direction, where do they end up?"
// ─────────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';
import { buildTerrain, terrainHeight } from './Terrain.js';
import { buildPlaces } from './Places.js';
import { buildNature } from './Nature.js';
import { Sky } from './Sky.js';
import { Character, villagerLook } from './Character.js';
import { glowMaterial } from './MeshBuilder.js';
import { TOWER, DOCK, VILLAGE, WATER_LEVEL, WORLD_RADIUS } from './layout.js';

const BODY = 0.38;        // how wide a person is
const STEP_UP = 0.6;      // highest step that can be climbed
const STEP_DOWN = 1.2;    // deepest drop someone will take
const HEADROOM = 2.1;
const CELL = 8;           // collision grid size

export class World {
  constructor(scene) {
    this._grid = new Map();
    this.sky = new Sky(scene);
    this._terrain = buildTerrain(scene);
    this._places = buildPlaces(scene, this);
    this.nature = buildNature(scene, this);
    this._buildVillagers(scene);
  }

  // ── Obstacles ───────────────────────────────────────────────────────────────

  addCircle(x, z, r, top = Infinity, bottom = -Infinity) {
    this._insert({ x, z, r, top, bottom }, r);
  }

  addBox(x, z, halfW, halfD, heading, top = Infinity) {
    this._insert({ x, z, halfW, halfD, cos: Math.cos(heading), sin: Math.sin(heading), top, bottom: -Infinity }, Math.hypot(halfW, halfD));
  }

  _insert(o, reach) {
    reach += BODY;
    for (let i = Math.floor((o.x - reach) / CELL); i <= Math.floor((o.x + reach) / CELL); i++) {
      for (let j = Math.floor((o.z - reach) / CELL); j <= Math.floor((o.z + reach) / CELL); j++) {
        const key = `${i},${j}`;
        if (!this._grid.has(key)) this._grid.set(key, []);
        this._grid.get(key).push(o);
      }
    }
  }

  /** Slides p = {x, y, z} out of anything solid */
  _pushOut(p) {
    for (const o of this._grid.get(`${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`) || []) {
      if (p.y > o.top || p.y < o.bottom) continue;
      const dx = p.x - o.x, dz = p.z - o.z;
      if (o.r !== undefined) {
        const min = o.r + BODY, d = Math.hypot(dx, dz);
        if (d < min) {
          const f = d > 1e-4 ? min / d : 0;
          p.x = o.x + (f ? dx * f : min);
          p.z = o.z + dz * f;
        }
      } else {
        const lx = dx * o.cos - dz * o.sin, lz = dx * o.sin + dz * o.cos; // into the box's own axes
        const px = o.halfW + BODY - Math.abs(lx), pz = o.halfD + BODY - Math.abs(lz);
        if (px > 0 && pz > 0) {
          const nx = px < pz ? lx + Math.sign(lx || 1) * px : lx;
          const nz = px < pz ? lz : lz + Math.sign(lz || 1) * pz;
          p.x = o.x + nx * o.cos + nz * o.sin;
          p.z = o.z - nx * o.sin + nz * o.cos;
        }
      }
    }

    // Village wall
    const wx = p.x - VILLAGE.x, wz = p.z - VILLAGE.z, wd = Math.hypot(wx, wz);
    const atGate = wz > 0 && Math.abs(wx) < VILLAGE.gateHalfWidth + 0.4;
    const thick = 0.6 + BODY;
    if (!atGate && Math.abs(wd - VILLAGE.radius) < thick) {
      const f = (wd < VILLAGE.radius ? VILLAGE.radius - thick : VILLAGE.radius + thick) / wd;
      p.x = VILLAGE.x + wx * f; p.z = VILLAGE.z + wz * f;
    }

    // Tower body, stair rail and parapet
    const tx = p.x - TOWER.x, tz = p.z - TOWER.z, r = Math.hypot(tx, tz) || 1e-4;
    if (r < TOWER.stairOuter + 1) {
      let min = 0, max = Infinity;
      const onTop = p.y > TOWER.top - STEP_UP;
      if (!onTop) min = TOWER.radius + BODY;
      if (p.y > terrainHeight(p.x, p.z) + STEP_DOWN) max = TOWER.stairOuter - BODY;
      if (onTop && this._stairTurn(tx, tz) < 0.9) max = TOWER.radius - 0.75;
      const nr = Math.min(max, Math.max(min, r));
      p.x = TOWER.x + tx * nr / r; p.z = TOWER.z + tz * nr / r;
    }

    // Edge of the world
    const d = Math.hypot(p.x, p.z);
    if (d > WORLD_RADIUS) { p.x *= WORLD_RADIUS / d; p.z *= WORLD_RADIUS / d; }
  }

  // ── Ground ──────────────────────────────────────────────────────────────────

  /** How far around the stair a point is, 0–1, measured from its foot */
  _stairTurn(tx, tz) {
    const turn = (Math.atan2(tz, tx) - TOWER.startAngle) / (Math.PI * 2);
    return turn - Math.floor(turn);
  }

  /** Every surface someone could stand on at x, z */
  _surfaces(x, z) {
    const list = [terrainHeight(x, z)];
    if (x > DOCK.x0 - 0.3 && x < DOCK.x1 && Math.abs(z - DOCK.z) < DOCK.halfWidth) list.push(DOCK.y);
    const tx = x - TOWER.x, tz = z - TOWER.z, r = Math.hypot(tx, tz);
    if (r <= TOWER.radius) list.push(TOWER.top);
    else if (r < TOWER.stairOuter) {
      const turn = this._stairTurn(tx, tz);
      for (let k = 0; k < TOWER.turns; k++) list.push(TOWER.base + (turn + k) * TOWER.pitch);
    }
    return list;
  }

  /** Height of the ground under someone at height y */
  groundAt(x, z, y = Infinity) {
    const surfaces = this._surfaces(x, z);
    let best = surfaces[0];
    for (const s of surfaces) if (s <= y + STEP_UP && s > best) best = s;
    return best;
  }

  _canStand(x, z, y) {
    const ground = this.groundAt(x, z, y);
    if (ground < WATER_LEVEL + 0.15) return false;                         // water
    if (ground > y + STEP_UP || ground < y - STEP_DOWN) return false;      // too steep, or a drop
    return !this._surfaces(x, z).some((s) => s > ground + 0.05 && s < ground + HEADROOM);
  }

  terrainAt(x, z) { return terrainHeight(x, z); }

  /** What the camera must not look through */
  get cameraBlockers() { return this._places.buildings; }

  /** Moves pos (Vector3) by dx, dz, respecting everything solid */
  walk(pos, dx, dz) {
    const pieces = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.2));
    for (let i = 0; i < pieces; i++) {
      for (const [sx, sz] of [[dx, dz], [dx, 0], [0, dz]]) { // straight on, else slide
        const p = { x: pos.x + sx / pieces, y: pos.y, z: pos.z + sz / pieces };
        this._pushOut(p);
        if (!this._canStand(p.x, p.z, pos.y)) continue;
        pos.set(p.x, this.groundAt(p.x, p.z, pos.y), p.z);
        break;
      }
    }
  }

  // ── Life ────────────────────────────────────────────────────────────────────

  _buildVillagers(scene) {
    this._villagers = [[0.4, 5.2], [1.3, 5.6], [2.9, 4.6], [3.7, 5.3], [4.6, 6.2], [5.6, 4.7]].map(([a, r], i) => {
      const c = new Character(villagerLook(i));
      const x = VILLAGE.x + Math.cos(a) * r, z = VILLAGE.z + Math.sin(a) * r;
      c.root.position.set(x, 0, z);
      c.root.rotation.y = Math.atan2(VILLAGE.x - x, VILLAGE.z - z) + (i % 2 ? 0.5 : -0.4);
      if (i % 3 !== 2) c.pose = 'dance';
      scene.add(c.root);
      this.addCircle(x, z, 0.35, 2);
      return c;
    });
  }

  update(delta, elapsed, playerPos, cameraPos) {
    this.sky.update(elapsed, cameraPos);
    const { night } = this.sky.state;
    this._terrain.update(elapsed);
    this.nature.update(elapsed, playerPos, night);
    glowMaterial.color.setScalar(0.85 + night * 0.9);
    for (const l of this._places.lights) l.intensity = l.userData.power * (0.12 + night * 0.88);
    if (Math.hypot(playerPos.x - VILLAGE.x, playerPos.z - VILLAGE.z) < 70) {
      for (const v of this._villagers) v.update(delta, 0);
    }
  }
}
