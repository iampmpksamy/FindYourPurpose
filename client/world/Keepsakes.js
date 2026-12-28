// ─────────────────────────────────────────────────────────────────────────────
// client/world/Keepsakes.js
// Small things to pick up, look at or put down when making amends with someone.
// Only this player sees them. The server says what is left (atone:list).
// ─────────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';
import { MeshBuilder, solidMaterial } from './MeshBuilder.js';

const paper = (b, x, z, turn) => b.add('box', '#f6ebca', [x, 0.03, z], [0.34, 0.02, 0.46], [0, turn, 0]).add('box', '#8d7a58', [x, 0.042, z], [0.2, 0.01, 0.3], [0, turn, 0]);

const SHAPES = {
  apple: (b) => b.add('ball', '#cf4436', [0, 0.17, 0], [0.34, 0.31, 0.34]).add('cylinder', '#5b3b29', [0, 0.35, 0], [0.03, 0.12, 0.03]).add('ball', '#c23a30', [0.34, 0.15, 0.14], [0.3, 0.28, 0.3]).add('rock', '#6f9a45', [0.06, 0.38, 0], [0.14, 0.04, 0.08]),
  paper: (b) => { paper(b, 0, 0, 0.4); paper(b, 0.3, 0.2, 1.7); },
  letter: (b) => b.add('box', '#f3e2c0', [0, 0.05, 0], [0.52, 0.04, 0.36], [0, 0.5, 0]).add('ball', '#a8392f', [0, 0.085, 0], [0.11, 0.04, 0.11]),
  look: null,  // nothing lies there: only a glint worth stopping for
  place: null,
};
const HINTS = { apple: 'hint.pick', paper: 'hint.pick', letter: 'hint.pick', look: 'hint.look', place: 'hint.place' };

const glintGeometry = new THREE.OctahedronGeometry(0.13, 0);
const glintMaterial = new THREE.MeshBasicMaterial({ color: 0xffe2a0 });

export class Keepsakes {
  constructor(scene, world) {
    this._world = world;
    this._group = new THREE.Group();
    this._geometry = {};
    this._items = [];
    scene.add(this._group);
  }

  /** @param {{ npcId, index, kind, x, z }[]} steps */
  set(steps) {
    this._group.clear(); // geometry is cached below and shared
    this._items = steps.map((step) => {
      const root = new THREE.Group();
      root.position.set(step.x, this._world.groundAt(step.x, step.z, 6), step.z);
      const shape = SHAPES[step.kind];
      if (shape) {
        if (!this._geometry[step.kind]) {
          const b = new MeshBuilder();
          shape(b);
          this._geometry[step.kind] = b.geometry();
        }
        const mesh = new THREE.Mesh(this._geometry[step.kind], solidMaterial);
        mesh.castShadow = true;
        root.add(mesh);
      }
      const glint = new THREE.Mesh(glintGeometry, glintMaterial);
      root.add(glint);
      this._group.add(root);
      return { ...step, root, glint, height: shape ? 0.95 : 1.7, hint: HINTS[step.kind], position: root.position };
    });
  }

  update(elapsed) {
    for (const item of this._items) {
      item.glint.position.y = item.height + Math.sin(elapsed * 2 + item.x) * 0.08;
      item.glint.rotation.y = elapsed * 1.4;
    }
  }

  /** The closest one within reach, or null */
  nearest(pos, within) {
    let best = null, distance = within;
    for (const item of this._items) {
      const d = item.position.distanceTo(pos);
      if (d < distance) { best = item; distance = d; }
    }
    return best && { item: best, distance };
  }
}
