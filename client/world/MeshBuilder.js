// ─────────────────────────────────────────────────────────────────────────────
// client/world/MeshBuilder.js
// Collects many small coloured shapes and merges them into one mesh, so a whole
// village costs a single draw call.
// ─────────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const flat = (geometry) => {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  return g;
};

/** Unit shapes, sized with `s` when added */
export const SHAPES = {
  box:      flat(new THREE.BoxGeometry(1, 1, 1)),
  cylinder: flat(new THREE.CylinderGeometry(0.5, 0.5, 1, 10)),
  taper:    flat(new THREE.CylinderGeometry(0.36, 0.5, 1, 9)),
  cone:     flat(new THREE.ConeGeometry(0.5, 1, 9)),
  pyramid:  flat(new THREE.ConeGeometry(0.7071, 1, 4).rotateY(Math.PI / 4)),
  ball:     flat(new THREE.IcosahedronGeometry(0.5, 2)),
  rock:     flat(new THREE.IcosahedronGeometry(0.5, 0)),
  gable:    flat(new THREE.CylinderGeometry(1, 1, 1, 3, 1).rotateX(Math.PI / 2).rotateZ(Math.PI)
    .scale(1 / Math.sqrt(3), 1 / 1.5, 1).translate(0, 1 / 3, 0)), // ridge along z, sits on y = 0
};
SHAPES.gable.computeBoundingBox();
if (SHAPES.gable.boundingBox.max.y < 0.9) { // keep the ridge pointing up whatever the vertex order
  SHAPES.gable.rotateZ(Math.PI);
  SHAPES.gable.computeBoundingBox();
  SHAPES.gable.translate(0, -SHAPES.gable.boundingBox.min.y, 0);
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

export class MeshBuilder {
  constructor() {
    this._parts = [];
    this._origin = new THREE.Matrix4();
  }

  /** Following shapes are placed relative to this point and heading */
  at(x = 0, y = 0, z = 0, rotationY = 0) {
    this._origin.makeRotationY(rotationY).setPosition(x, y, z);
    return this;
  }

  /**
   * @param {string|THREE.BufferGeometry} shape  a SHAPES key or a geometry
   * @param {number|string} color
   * @param {number[]} p  position of the centre
   * @param {number[]} s  size
   * @param {number[]} r  rotation (radians)
   */
  add(shape, color, p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0]) {
    const g = typeof shape === 'string' ? SHAPES[shape].clone() : flat(shape);
    _m.compose(_p.fromArray(p), _q.setFromEuler(_e.set(r[0], r[1], r[2])), _s.fromArray(s)).premultiply(this._origin);
    g.applyMatrix4(_m);
    _c.set(color);
    const n = g.attributes.position.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) _c.toArray(colors, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this._parts.push(g);
    return this;
  }

  geometry() {
    const merged = mergeGeometries(this._parts);
    this._parts = [];
    return merged;
  }

  mesh(material, { cast = true, receive = true } = {}) {
    const mesh = new THREE.Mesh(this.geometry(), material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    return mesh;
  }
}

/** Shared by everything solid */
export const solidMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

/** Windows, lanterns and other lights. Brightness follows the time of day. */
export const glowMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });
