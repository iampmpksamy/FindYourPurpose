// ─────────────────────────────────────────────────────────────────────────────
// client/world/layout.js
// Where everything is. Every other world module reads positions from here, so
// a place can be moved without hunting through the geometry code.
//
// Axes: +x east, +z south (away from the village), y up. Players spawn at 0,0
// facing the village gate.
// ─────────────────────────────────────────────────────────────────────────────

export const WORLD_SIZE   = 440;   // terrain edge length
export const WORLD_RADIUS = 135;   // how far a player can walk from the centre
export const WATER_LEVEL  = -0.8;

export const VILLAGE = { x: 0, z: -42, radius: 27, gateHalfWidth: 2.7 };
export const FOREST  = { x: -56, z: 14, radius: 34 };
export const LAKE    = { x: 80, z: 30, inner: 12, outer: 31 };
export const DOCK    = { x0: 49, x1: 66, z: 30, halfWidth: 1.4, y: 0.55 };
export const LIBRARY = { x: 27, z: 72, y: 1.5 };
export const KAEL_SEAT = { x: 6.4, z: 84.5 };    // beside the path to the stair
export const SITE    = { x: 28, z: 5 };          // Dorian's unfinished building

export const TOWER = {
  x: 10, z: 95, base: 3,
  radius: 5,          // solid body
  stairOuter: 7.3,    // the stair winds between radius and stairOuter
  pitch: 7,           // height gained per turn
  turns: 4,
  startAngle: -Math.PI / 2, // stair begins on the side facing the spawn
};
TOWER.top = TOWER.base + TOWER.pitch * TOWER.turns;

/** Level ground: { x, z, r: flat radius, fall: blend width, h: height } */
export const FLAT_ZONES = [
  { x: 0,         z: 0,         r: 12, fall: 16, h: 0 },
  { x: VILLAGE.x, z: VILLAGE.z, r: 31, fall: 16, h: 0 },
  { x: SITE.x,    z: SITE.z,    r: 11, fall: 12, h: 0 },
  { x: 50,        z: 30,        r: 5,  fall: 10, h: 0.4 },
  { x: LIBRARY.x, z: LIBRARY.z, r: 9,  fall: 12, h: LIBRARY.y },
  { x: TOWER.x,   z: TOWER.z,   r: 14, fall: 16, h: TOWER.base },
];

/** Dirt paths leading out from the crossroads at the spawn */
export const PATHS = [
  [[0, 6], [0, -8], [0, -20], [0, -34]],
  [[0, 2], [-12, 4], [-26, 11], [-40, 9], [-56, 15], [-68, 24]],
  [[0, 2], [3, 16], [-4, 34], [2, 54], [9, 72], [10, 86]],
  [[0, 2], [11, 5], [22, 6]],
  [[11, 5], [28, 18], [40, 27], [50, 30]],
  [[9, 72], [18, 71], [26, 69]],
];

/** From Nila's place outside the wall to theirs in the square */
export const NILA_WAY_IN = [[-5.4, -9.6], [-2, -10.4], [-1.5, -20], [-1.5, -31], [-2.6, -37.4]];

/** Closed loop Sable wanders along; keep it clear of walls and trees */
export const SABLE_ROUTE = [
  [-1.6, -31], [-1.6, -20], [-1.8, -9], [-4, 3], [3, 15], [-3, 33], [1, 52],
  [7, 68], [3, 54], [-1, 34], [6, 14], [13, 11.5], [28, 19], [40, 26], [29, 20], [14, 11], [-3, 1], [-1.8, -9], [-1.6, -20],
];

/** Same numbers for every player, so everyone stands in the same world */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Shortest distance from a point to any path */
export function distanceToPath(x, z) {
  let best = Infinity;
  for (const path of PATHS) {
    for (let i = 1; i < path.length; i++) {
      const [ax, az] = path[i - 1], [bx, bz] = path[i];
      const dx = bx - ax, dz = bz - az;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
  }
  return best;
}
