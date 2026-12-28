// ─────────────────────────────────────────────────────────────────────────────
// client/world/Character.js
// A small jointed person: walks, idles, sits, falls over. Six meshes each.
// Origin is at the feet, facing +z.
// ─────────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';
import { MeshBuilder, solidMaterial, glowMaterial } from './MeshBuilder.js';

const HIP = 0.82, SHOULDER = 1.34, NECK = 1.44;

export const LOOKS = {
  player: { skin: '#e8bf9a', hair: '#4a3328', top: '#d9c7a3', bottom: '#5b5470', scarf: '#c8674f', hairStyle: 'short' },
  mira:   { skin: '#c98f6b', hair: '#3b2530', top: '#b05f6d', bottom: '#5e3543', robe: '#8c4a59', scarf: '#e8b9a6', hairStyle: 'bun', item: 'lamp' },
  dorian: { skin: '#e2b48f', hair: '#6b6a72', top: '#4a6fa5', bottom: '#34405c', apron: '#8a6a4a', hairStyle: 'short', beard: true, item: 'hammer' },
  sable:  { skin: '#8d5f45', hair: '#221d22', top: '#5a8c6e', bottom: '#3c4a44', cloak: '#3f6b55', hairStyle: 'long', item: 'satchel' },
  herald: { skin: '#efcfae', hair: '#cfcbd6', top: '#2d7d7d', bottom: '#235a5e', robe: '#276b6e', hairStyle: 'short', hat: '#1f5054', glasses: true, item: 'scroll' },
  kael:   { skin: '#caa07c', hair: '#2a2c38', top: '#6c7a8c', bottom: '#3a4252', cloak: '#39455a', hairStyle: 'long' },
  nila:   { skin: '#b98262', hair: '#2b2430', top: '#8f8aa6', bottom: '#5a5670', robe: '#77728f', scarf: '#b9b4d0', hairStyle: 'long', scale: 0.96 },
  pip:    { skin: '#f0c8a2', hair: '#b5713c', top: '#f0d27a', bottom: '#7a8f5a', scarf: '#d97b5b', hairStyle: 'tuft', scale: 0.66 },
};

const VILLAGER_TOPS = ['#c98a4b', '#7d94b8', '#a3677f', '#7fa06a', '#c7b25a', '#8b74a8'];
export function villagerLook(i) {
  return {
    skin: ['#e6bb95', '#b57f5d', '#8d5f45', '#efcfae'][i % 4], hair: ['#3a2a24', '#7a4c2c', '#c9a25e', '#26222a'][(i * 3) % 4],
    top: VILLAGER_TOPS[i % 6], bottom: '#544a5c', robe: i % 2 ? VILLAGER_TOPS[(i + 3) % 6] : null,
    hairStyle: ['bun', 'short', 'long'][i % 3], scale: 0.94 + (i % 3) * 0.05,
  };
}

function limb(parent, build, x, y, z = 0) {
  const b = new MeshBuilder();
  build(b);
  const mesh = b.mesh(solidMaterial);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export class Character {
  constructor(look) {
    this.root = new THREE.Group();
    this.root.scale.setScalar(look.scale ?? 1);
    this._rig = new THREE.Group();      // tilts and drops as a whole for poses
    this.root.add(this._rig);
    this.pose = 'stand';
    this.standsUp = false; // players get up when they walk; Kael does not
    this._gesture = null;
    this._phase = Math.random() * 6;
    this._speed = 0;

    this.body = limb(this._rig, (b) => {
      b.add('taper', look.top, [0, 1.1, 0], [0.5, 0.62, 0.34]);
      b.add('ball', look.top, [0, 1.36, 0], [0.5, 0.2, 0.32]);
      b.add('cylinder', look.bottom, [0, 0.83, 0], [0.44, 0.2, 0.32]);
      b.add('cylinder', '#4b3a2e', [0, 0.92, 0], [0.47, 0.06, 0.35]);
      b.add('cylinder', look.skin, [0, 1.44, 0], [0.15, 0.14, 0.15]);
      if (look.robe)   b.add('taper', look.robe, [0, 0.62, 0], [0.74, 0.76, 0.6]);
      if (look.apron)  b.add('box', look.apron, [0, 0.9, 0.18], [0.34, 0.66, 0.04]);
      if (look.scarf)  b.add('cylinder', look.scarf, [0, 1.42, 0], [0.34, 0.12, 0.32]).add('box', look.scarf, [0.1, 1.24, 0.18], [0.11, 0.34, 0.05]);
      if (look.cloak)  b.add('taper', look.cloak, [0, 0.93, -0.1], [0.8, 1.0, 0.4]).add('cylinder', look.cloak, [0, 1.42, -0.02], [0.44, 0.13, 0.4]);
      if (look.item === 'satchel') b.add('box', '#8a5f3c', [0.31, 0.86, 0.06], [0.14, 0.28, 0.34]).add('box', '#6d4a2e', [0, 1.14, 0.17], [0.05, 0.72, 0.04], [0, 0, 0.75]);
    }, 0, 0);

    this.headBaseY = NECK;
    this.head = limb(this._rig, (b) => {
      b.add('ball', look.skin, [0, 0.22, 0], [0.42, 0.44, 0.4]);
      for (const x of [-0.085, 0.085]) b.add('ball', '#2a2028', [x, 0.22, 0.185], [0.05, 0.075, 0.04]);
      b.add('ball', look.skin, [0, 0.17, 0.205], [0.06, 0.06, 0.06]);
      b.add('ball', look.hair, [0, 0.29, -0.045], [0.47, 0.4, 0.43]);
      if (look.hairStyle === 'bun')  b.add('ball', look.hair, [0, 0.47, -0.14], [0.2, 0.2, 0.2]);
      if (look.hairStyle === 'long') b.add('box', look.hair, [0, 0.1, -0.16], [0.38, 0.42, 0.14]);
      if (look.hairStyle === 'tuft') b.add('cone', look.hair, [0.03, 0.54, 0], [0.15, 0.22, 0.15], [0.3, 0, -0.35]).add('cone', look.hair, [-0.08, 0.5, 0.02], [0.14, 0.18, 0.14], [0.2, 0, 0.5]);
      if (look.beard)   b.add('ball', look.hair, [0, 0.07, 0.1], [0.32, 0.24, 0.24]);
      if (look.hat)     b.add('cylinder', look.hat, [0, 0.41, 0], [0.72, 0.04, 0.72]).add('cone', look.hat, [0, 0.62, 0], [0.42, 0.42, 0.42], [-0.12, 0, 0]);
      if (look.glasses) for (const x of [-0.09, 0.09]) b.add(new THREE.TorusGeometry(0.06, 0.012, 5, 12), '#d8b25a', [x, 0.22, 0.215]);
    }, 0, NECK);

    const arm = (side) => (b) => {
      b.add('taper', look.top, [side * 0.03, -0.17, 0], [0.17, 0.4, 0.17], [Math.PI, 0, 0]);
      b.add('taper', look.skin, [side * 0.04, -0.45, 0.01], [0.12, 0.24, 0.12], [Math.PI, 0, 0]);
      b.add('ball', look.skin, [side * 0.04, -0.59, 0.02], [0.13, 0.13, 0.13]);
      if (side < 0) return;
      if (look.item === 'hammer') b.add('cylinder', '#7a5738', [0.04, -0.6, 0.16], [0.05, 0.5, 0.05], [1.57, 0, 0]).add('box', '#8b8f9a', [0.04, -0.6, 0.4], [0.13, 0.24, 0.13]);
      if (look.item === 'scroll') b.add('cylinder', '#efe2bd', [0.02, -0.6, 0.1], [0.11, 0.46, 0.11], [0, 0, 1.57]);
      if (look.item === 'lamp')   b.add('box', '#4a3a30', [0.04, -0.66, 0.05], [0.2, 0.03, 0.2]).add('box', '#4a3a30', [0.04, -0.94, 0.05], [0.2, 0.03, 0.2]);
    };
    this.armL = limb(this._rig, arm(-1), -0.29, SHOULDER);
    this.armR = limb(this._rig, arm(1), 0.29, SHOULDER);
    if (look.item === 'lamp') {
      const flame = new MeshBuilder().add('box', '#ffc869', [0.04, -0.8, 0.05], [0.14, 0.22, 0.14]).mesh(glowMaterial, { cast: false, receive: false });
      this.armR.add(flame);
    }

    const leg = (b) => {
      b.add('taper', look.bottom, [0, -0.35, 0], [0.21, 0.72, 0.21], [Math.PI, 0, 0]);
      b.add('box', '#4b3528', [0, -0.75, 0.05], [0.17, 0.14, 0.31]);
    };
    this.legL = limb(this._rig, leg, -0.12, HIP);
    this.legR = limb(this._rig, leg, 0.12, HIP);
  }

  /** Plays a gesture once; 'sit' lasts until the character walks */
  gesture(name) {
    if (name === 'sit') { this.pose = 'sit'; return; }
    if (this.pose === 'sit' && this.standsUp) this.pose = 'stand';
    this._gesture = { name, time: 0 };
  }

  /** Arms and head for the current gesture, blended over the walk */
  _applyGesture(delta) {
    const g = this._gesture;
    if (!g) return;
    g.time += delta;
    const length = { wave: 2.2, nod: 1.3, point: 2, pause: 2.4 }[g.name];
    if (g.time >= length) {
      this._gesture = null;
      this.head.rotation.x = 0;
      return;
    }
    const strength = Math.min(1, g.time / 0.25, (length - g.time) / 0.3);
    const blend = (part, axis, value) => { part.rotation[axis] += (value - part.rotation[axis]) * strength; };
    if (g.name === 'wave') {
      blend(this.armR, 'x', -0.15);
      blend(this.armR, 'z', 2.65 + Math.sin(g.time * 11) * 0.32);
    }
    if (g.name === 'nod') this.head.rotation.x = Math.max(0, Math.sin(g.time * 10)) * 0.38 * strength;
    if (g.name === 'point') blend(this.armR, 'x', -1.5);
    if (g.name === 'pause') { // hands together at the chest, head bowed
      blend(this.armL, 'x', -1.15); blend(this.armL, 'z', 0.62);
      blend(this.armR, 'x', -1.15); blend(this.armR, 'z', -0.62);
      this.head.rotation.x = 0.28 * strength;
    }
  }

  /**
   * @param {number} delta  seconds
   * @param {number} speed  ground speed in units per second
   */
  update(delta, speed = 0) {
    this._speed += (speed - this._speed) * Math.min(1, delta * 10);
    const walk = Math.min(1, this._speed / 3);
    const run  = Math.max(0, Math.min(1, (this._speed - 6) / 4));
    this._phase += delta * (1.6 + this._speed * 1.55);
    const swing = Math.sin(this._phase) * walk * (0.62 + run * 0.35);
    const breathe = Math.sin(this._phase) * (1 - walk);

    const target = { rigX: 0, rigY: 0, legs: 0, arms: 0, spread: 0.07 };
    if (this.pose === 'sit')    Object.assign(target, { rigY: -0.36, legs: -1.45, arms: -0.7 });
    if (this.pose === 'fallen') Object.assign(target, { rigX: 1.45, rigY: 0.16, legs: 0.15, arms: -2.5, spread: 0.45 });
    if (this.pose === 'dance')  Object.assign(target, { rigY: Math.abs(Math.sin(this._phase * 2)) * 0.09, arms: -2.2 + Math.sin(this._phase * 2) * 0.5, spread: 0.5 });

    const k = Math.min(1, delta * (this.pose === 'fallen' ? 11 : 6));
    const ease = (from, to) => from + (to - from) * k;
    this._rig.rotation.x = ease(this._rig.rotation.x, target.rigX + run * 0.16);
    this._rig.position.y = ease(this._rig.position.y, target.rigY + Math.abs(Math.cos(this._phase)) * walk * 0.05);
    this.legL.rotation.x = ease(this.legL.rotation.x, target.legs + swing);
    this.legR.rotation.x = ease(this.legR.rotation.x, target.legs - swing);
    this.armL.rotation.x = ease(this.armL.rotation.x, target.arms - swing * 0.85 + breathe * 0.03);
    this.armR.rotation.x = ease(this.armR.rotation.x, target.arms + swing * 0.85 - breathe * 0.03);
    this.armL.rotation.z = ease(this.armL.rotation.z, -target.spread);
    this.armR.rotation.z = ease(this.armR.rotation.z, target.spread);
    this.body.scale.y = 1 + breathe * 0.008;
    if (this.standsUp && this.pose === 'sit' && speed > 0.5) this.pose = 'stand';
    this._applyGesture(delta);
  }

  dispose() {
    this.root.traverse((o) => o.geometry?.dispose()); // materials are shared
  }
}
