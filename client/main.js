// ─────────────────────────────────────────────────────────────────────────────
// client/main.js
// Three.js scene bootstrap, game loop, player + NPC rendering.
// Wires all manager and system modules together.
// ─────────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';
import { EffectComposer }   from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass }       from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass }  from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass }       from 'three/addons/postprocessing/OutputPass.js';

import { UIManager }            from './managers/UIManager.js';
import { SocketEventManager }   from './managers/SocketEventManager.js';
import { InputManager }         from './managers/InputManager.js';
import { AtmosphereSystem }     from './systems/AtmosphereSystem.js';
import { WorldEffectSystem }    from './systems/WorldEffectSystem.js';
import { NPCReactionSystem }    from './systems/NPCReactionSystem.js';
import { CinematicIntro }       from './components/CinematicIntro.js';
import { World }                from './world/World.js';
import { Character, LOOKS, villagerLook } from './world/Character.js';
import { SABLE_ROUTE, NILA_WAY_IN, TOWER, VILLAGE, FOREST, LAKE, smoothstep } from './world/layout.js';
import { GameMenu }             from './ui/GameMenu.js';
import { NoteUI }               from './ui/NoteUI.js';
import { EmoteBar }             from './ui/EmoteBar.js';
import { startPlayerCount }     from './ui/PlayerCount.js';
import { TouchControls, isTouch } from './ui/TouchControls.js';
import { MeshBuilder, solidMaterial } from './world/MeshBuilder.js';
import { Keepsakes }            from './world/Keepsakes.js';
import { Soundscape }           from './audio/Soundscape.js';
import { voice }                from './audio/Voice.js';
import { t }                    from './i18n.js';

import { NPC_VISUALS, NPC_POSITIONS, THRESHOLDS } from './constants.js';

// ─────────────────────────────────────────────────────────────────────────────
// Renderer
// ─────────────────────────────────────────────────────────────────────────────

const canvas   = document.getElementById('game-canvas');
const renderer = startRenderer();
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type    = THREE.PCFSoftShadowMap;
renderer.outputColorSpace   = THREE.SRGBColorSpace;
renderer.toneMapping        = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

/** Without a renderer there is no game: say so instead of loading forever */
function startRenderer() {
  try {
    return new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (err) {
    window.showProblem('webgl');
    throw err;
  }
}

// Phones take the graphics away when memory runs low, and often give them back
let contextTimer;
canvas.addEventListener('webglcontextlost', () => {
  contextTimer = setTimeout(() => window.showProblem('stopped'), 3000);
});
canvas.addEventListener('webglcontextrestored', () => {
  clearTimeout(contextTimer);
  window.hideProblem();
});

// ─────────────────────────────────────────────────────────────────────────────
// Scene
// ─────────────────────────────────────────────────────────────────────────────

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x06040f);

// FogExp2: dense atmospheric fog, adjusted dynamically by AtmosphereSystem
scene.fog = new THREE.FogExp2(0x100c1e, 0.006);

// ─────────────────────────────────────────────────────────────────────────────
// Camera (third-person, spring-arm)
// ─────────────────────────────────────────────────────────────────────────────

const camera = new THREE.PerspectiveCamera(fieldOfView(), window.innerWidth / window.innerHeight, 0.1, 900);
camera.position.set(0, 6, 12);

/** Wider on a phone held upright, or the sides would be cut off */
function fieldOfView() {
  return window.innerWidth < window.innerHeight ? 82 : 68;
}

// Orbit around the player. Yaw 0 looks north, toward the village.
const view = { yaw: 0, pitch: 0.24, distance: 9.5, current: 9.5, idle: 9 };
const cameraTarget = new THREE.Vector3(0, 1.4, 0);
const cameraRay    = new THREE.Raycaster();

/** Turns an angle toward another along the shorter way round */
function turnToward(from, to, amount) {
  return from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * amount;
}

// ─────────────────────────────────────────────────────────────────────────────
// Lighting
// ─────────────────────────────────────────────────────────────────────────────

// Sky/ground hemisphere — gives the world its base emotional temperature
const hemiLight = new THREE.HemisphereLight(0x6060c8, 0x2a1a10, 0.5);
scene.add(hemiLight);

// Directional "sun" (set low, like late afternoon)
const sunLight = new THREE.DirectionalLight(0xffeedd, 0.85);
sunLight.position.set(-30, 50, 20);
sunLight.castShadow = true;
sunLight.shadow.camera.near   = 1;
sunLight.shadow.camera.far    = 220;
sunLight.shadow.camera.left   = sunLight.shadow.camera.bottom = -48;
sunLight.shadow.camera.right  = sunLight.shadow.camera.top   =  48;
sunLight.shadow.mapSize.setScalar(2048);
sunLight.shadow.bias = -0.0006;
sunLight.shadow.normalBias = 0.04;
scene.add(sunLight, sunLight.target); // the pair follows the player

// Ambient fill — prevent total blackness in shadow
const ambientLight = new THREE.AmbientLight(0x8890c8, 0.3);
scene.add(ambientLight);

// ─────────────────────────────────────────────────────────────────────────────
// Post-processing
// ─────────────────────────────────────────────────────────────────────────────

const composer   = new EffectComposer(renderer, new THREE.WebGLRenderTarget(
  window.innerWidth, window.innerHeight, { type: THREE.HalfFloatType, samples: 4 }, // smooth edges
));
composer.setPixelRatio(renderer.getPixelRatio());
composer.addPass(new RenderPass(scene, camera));

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.3,    // strength — subtle glow on emissive materials
  0.55,   // radius
  0.95    // threshold — only very bright pixels bloom
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass()); // tone mapping + sRGB; without it the world renders almost black

// ─────────────────────────────────────────────────────────────────────────────
// World
// ─────────────────────────────────────────────────────────────────────────────

const world = new World(scene);
const sky   = world.sky;
const keepsakes = new Keepsakes(scene, world);

// ─────────────────────────────────────────────────────────────────────────────
// Player
// ─────────────────────────────────────────────────────────────────────────────

const WALK_SPEED = 5;
const RUN_SPEED  = 9.5;

const playerState = {
  pos:       new THREE.Vector3(0, 0, 0),
  character: null,
  mesh:      null,    // the character's root
  auraMesh:  null,
  facing:    Math.PI, // toward the village
};

/** Soft light around someone whose purpose is known */
function makeAura(color, opacity) {
  const aura = new THREE.Mesh(
    new THREE.SphereGeometry(1.05, 20, 14),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
  );
  aura.position.y = 0.95;
  aura.scale.y = 1.15;
  return aura;
}

function buildPlayer() {
  playerState.character = new Character(LOOKS.player);
  playerState.character.standsUp = true;
  playerState.mesh = playerState.character.root;
  scene.add(playerState.mesh);
  playerState.auraMesh = makeAura(0xffffff, 0);
  playerState.mesh.add(playerState.auraMesh);
}

/** Called by SocketEventManager when purpose:reveal is received */
export function revealPlayerAura(hexColor) {
  if (!playerState.auraMesh) return;
  playerState.auraMesh.material.color.set(hexColor);
  // Fade in over 3s
  let opacity = 0;
  const fade = setInterval(() => {
    opacity = Math.min(0.18, opacity + 0.003);
    playerState.auraMesh.material.opacity = opacity;
    if (opacity >= 0.18) clearInterval(fade);
  }, 30);
}

// ─────────────────────────────────────────────────────────────────────────────
// NPCs
// ─────────────────────────────────────────────────────────────────────────────

/** Map of npcId → { mesh, headMesh, headBaseY, character, glowLight, labelEl, config } */
const npcObjects = new Map();

function buildNPCs() {
  const uiRoot = document.getElementById('ui-root');

  for (const [id, home] of Object.entries(NPC_POSITIONS)) {
    const pos = home ?? { x: SABLE_ROUTE[0][0], z: SABLE_ROUTE[0][1] }; // Sable wanders
    const visual = NPC_VISUALS[id];
    const character = new Character(LOOKS[id]);
    const { root } = character;
    root.position.set(pos.x, world.groundAt(pos.x, pos.z, 6), pos.z);
    root.rotation.y = Math.atan2(-pos.x, -pos.z); // look toward the crossroads
    if (id === 'kael' || id === 'nila') character.pose = 'sit';
    if (id === 'nila') root.rotation.y = 0.5; // back to the wall and the music
    scene.add(root);

    // Subtle coloured glow, carried by the character
    const glowLight = new THREE.PointLight(visual.color, visual.lightIntensity * 1.6, 9, 1.6);
    glowLight.position.set(0, 1.9, 0.5);
    root.add(glowLight);

    // World-space label DOM element
    const label = document.createElement('div');
    label.className  = 'npc-world-label hidden';
    label.dataset.id = id;
    label.dataset.i18n = `npc.${id}`; // follows language changes
    label.textContent  = t(`npc.${id}`);
    uiRoot.appendChild(label);

    npcObjects.set(id, {
      mesh: root, headMesh: character.head, headBaseY: character.headBaseY, character,
      glowLight, labelEl: label, config: { id, ...visual, pos }, bobOffset: Math.random() * Math.PI * 2,
      ...(id === 'nila' && { noticesAt: 4 }), // does not expect anyone to stop
    });
  }
}

// ── Kael comes to the player ──────────────────────────────────────────────────

/** Stands a character beside the player; they go home once the player has moved on */
export function bringNPC(id) {
  const { mesh, character, config } = npcObjects.get(id);
  const { pos, facing } = playerState;
  const spot = pos.clone();
  world.walk(spot, Math.sin(facing) * 1.9, Math.cos(facing) * 1.9); // stops at walls and edges
  if (spot.distanceTo(pos) < 1) world.walk(spot, -Math.sin(facing) * 1.9, -Math.cos(facing) * 1.9);
  mesh.position.copy(spot);
  mesh.rotation.y = Math.atan2(pos.x - spot.x, pos.z - spot.z);
  character.pose = 'stand';
  config.visiting = true;
}

function sendNPCHome(id) {
  const { mesh, character, config } = npcObjects.get(id);
  if (!config.visiting || mesh.position.distanceTo(playerState.pos) < 22) return;
  config.visiting = false;
  mesh.position.set(config.pos.x, world.groundAt(config.pos.x, config.pos.z, 6), config.pos.z);
  if (id === 'kael') character.pose = 'sit';
}

// ── Sable's wandering ─────────────────────────────────────────────────────────

const sable = {
  curve: new THREE.CatmullRomCurve3(SABLE_ROUTE.map(([x, z]) => new THREE.Vector3(x, 0, z)), true),
  speed: 1.5,
  distance: null,
};

/** Follows the route from a clock-based start, and waits whenever the player is near */
function updateSable(delta) {
  const { mesh, character } = npcObjects.get('sable');
  const length = sable.curve.getLength();
  sable.distance ??= (Date.now() / 1000 * sable.speed) % length;

  const waiting = mesh.position.distanceTo(playerState.pos) < 5.5;
  if (!waiting) {
    sable.distance = (sable.distance + sable.speed * delta) % length;
    const u = sable.distance / length;
    const p = sable.curve.getPointAt(u), t = sable.curve.getTangentAt(u);
    mesh.position.set(p.x, world.groundAt(p.x, p.z, 8), p.z);
    mesh.rotation.y = turnToward(mesh.rotation.y, Math.atan2(t.x, t.z), 0.08);
  }
  character.update(delta, waiting ? 0 : sable.speed);
}

// ── Nila joins the others ─────────────────────────────────────────────────────

const nila = { next: null }; // index into NILA_WAY_IN while walking

/** @param {boolean} atOnce  true when returning to a world where it already happened */
export function bringNilaInside(atOnce) {
  const { mesh, character } = npcObjects.get('nila');
  if (character.pose === 'dance' || nila.next !== null) return;
  if (atOnce) {
    const [x, z] = NILA_WAY_IN.at(-1);
    mesh.position.set(x, world.groundAt(x, z), z);
    character.pose = 'dance';
    return;
  }
  character.pose = 'stand';
  nila.next = 0;
}

function updateNila(delta) {
  const { mesh, character } = npcObjects.get('nila');
  if (nila.next === null || uiManager.isDialogueVisible()) { character.update(delta, 0); return; }
  const speed = 2.6, [x, z] = NILA_WAY_IN[nila.next];
  const dx = x - mesh.position.x, dz = z - mesh.position.z, distance = Math.hypot(dx, dz);
  if (distance < 0.15) {
    nila.next++;
    if (nila.next === NILA_WAY_IN.length) { nila.next = null; character.pose = 'dance'; }
  } else {
    const step = Math.min(distance, speed * delta);
    mesh.position.x += dx / distance * step;
    mesh.position.z += dz / distance * step;
    mesh.position.y = world.groundAt(mesh.position.x, mesh.position.z);
    mesh.rotation.y = turnToward(mesh.rotation.y, Math.atan2(dx, dz), 0.15);
  }
  character.update(delta, speed);
}

// ── Pip's fall ────────────────────────────────────────────────────────────────
// The first time a player comes close, Pip runs up, trips, and waits to see what
// they do. The server decides whether they helped and tells us with pip:resolved.

const pip = { state: 'waiting', timer: 0 }; // waiting → running → fallen → done

export function resolvePip() {
  pip.state = 'done';
  npcObjects.get('pip').character.pose = 'stand';
}

function updatePip(delta) {
  const { mesh, character } = npcObjects.get('pip');
  const dx = playerState.pos.x - mesh.position.x, dz = playerState.pos.z - mesh.position.z;
  const distance = Math.hypot(dx, dz);
  let speed = 0;

  if (pip.state === 'waiting' && socketManager.pipCanFall && playerInControl() && distance < 7.5) pip.state = 'running';

  if (pip.state === 'running' && playerInControl()) { // wait if the player is reading something
    pip.timer += delta;
    speed = 4.2;
    mesh.rotation.y = turnToward(mesh.rotation.y, Math.atan2(dx, dz), 0.2);
    world.walk(mesh.position, Math.sin(mesh.rotation.y) * speed * delta, Math.cos(mesh.rotation.y) * speed * delta);
    if (distance < 3.2 || pip.timer > 1.6) {
      pip.state = 'fallen';
      character.pose = 'fallen';
      socketManager.emitPipFall();
    }
  }
  character.update(delta, speed);
}

// ─────────────────────────────────────────────────────────────────────────────
// Remote Players
// ─────────────────────────────────────────────────────────────────────────────

const remotePlayers = new Map(); // playerId → { character, mesh, target, speed }

export function spawnRemotePlayer(playerId, position, silent = false) {
  if (remotePlayers.has(playerId)) return;
  // The same person looks the same to everyone
  const seed = [...playerId].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  const character = new Character({ ...villagerLook(seed % 97), robe: null, scale: 1 });
  character.standsUp = true;
  const target = new THREE.Vector3(position.x, position.y || 0, position.z);
  character.root.position.copy(target);
  scene.add(character.root);
  remotePlayers.set(playerId, { character, mesh: character.root, target });
  if (!silent) addNotification(t('note.arrived'));
}

export function moveRemotePlayer(playerId, position) {
  remotePlayers.get(playerId)?.target.set(position.x, position.y || 0, position.z);
}

function updateRemotePlayers(delta) {
  for (const { character, mesh, target } of remotePlayers.values()) {
    const dx = target.x - mesh.position.x, dz = target.z - mesh.position.z, gap = Math.hypot(dx, dz);
    if (gap > 12) mesh.position.copy(target); // too far to be walking
    if (gap > 0.05) mesh.rotation.y = turnToward(mesh.rotation.y, Math.atan2(dx, dz), 0.2);
    mesh.position.lerp(target, Math.min(1, delta * 9));
    character.update(delta, gap > 0.05 ? Math.min(RUN_SPEED, gap * 9) : 0);
  }
}

export function despawnRemotePlayer(playerId) {
  const p = remotePlayers.get(playerId);
  if (p) {
    scene.remove(p.mesh);
    p.character.dispose();
    remotePlayers.delete(playerId);
    addNotification(t('note.left'));
  }
}

/** Removes everyone without notifications — used when the connection drops */
export function clearRemotePlayers() {
  for (const { mesh, character } of remotePlayers.values()) { scene.remove(mesh); character.dispose(); }
  remotePlayers.clear();
}

export function setRemotePlayerRole(playerId, auraColor) {
  const p = remotePlayers.get(playerId);
  if (!p) return;
  p.mesh.add(makeAura(auraColor, 0.15));
}

// ─────────────────────────────────────────────────────────────────────────────
// World Notes (player-placed)
// ─────────────────────────────────────────────────────────────────────────────

const activeNotes = new Map();
const notesGroup  = new THREE.Group();
scene.add(notesGroup);

const noteGeometry = new MeshBuilder()
  .add('cylinder', '#7a5738', [0, 0.45, 0], [0.07, 0.9, 0.07])
  .add('box', '#94694a', [0, 0.82, 0.02], [0.52, 0.42, 0.04])
  .add('box', '#f6ebca', [0.01, 0.83, 0.05], [0.4, 0.31, 0.02], [0, 0, 0.05])
  .add('box', '#b9a27a', [0, 0.88, 0.064], [0.28, 0.02, 0.01], [0, 0, 0.05])
  .add('box', '#b9a27a', [0, 0.81, 0.064], [0.24, 0.02, 0.01], [0, 0, 0.05]).geometry();
const noteGlow = new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.35, depthWrite: false });
const noteGlowGeometry = new THREE.SphereGeometry(0.16, 10, 8);

export function placeWorldNote({ noteId, worldPos, text, expiresAt, mine }) {
  if (activeNotes.has(noteId)) return;
  const mesh = new THREE.Mesh(noteGeometry, solidMaterial);
  mesh.castShadow = true;
  mesh.position.set(worldPos.x, world.groundAt(worldPos.x, worldPos.z, worldPos.y), worldPos.z);
  mesh.rotation.y = Math.atan2(-worldPos.x, -worldPos.z) + Math.sin(worldPos.x * 7) * 0.6;
  const glow = new THREE.Mesh(noteGlowGeometry, noteGlow);
  glow.position.y = 1.25;
  mesh.add(glow);
  notesGroup.add(mesh);
  activeNotes.set(noteId, { noteId, mesh, glow, expiresAt, text, mine });
}

export function removeWorldNote(noteId) {
  const note = activeNotes.get(noteId);
  if (!note) return;
  notesGroup.remove(note.mesh); // geometry and materials are shared
  activeNotes.delete(noteId);
}

export function clearNotes() {
  for (const noteId of [...activeNotes.keys()]) removeWorldNote(noteId);
}

const NOTE_REACH = 2.2;

function nearestNote(within) {
  let best = null, bestDistance = within;
  for (const note of activeNotes.values()) {
    const d = note.mesh.position.distanceTo(playerState.pos);
    if (d < bestDistance) { best = note; bestDistance = d; }
  }
  return best;
}

// ─────────────────────────────────────────────────────────────────────────────
// Gestures
// ─────────────────────────────────────────────────────────────────────────────

function playGesture(name) {
  if (performance.now() - lastGestureAt < 1000) return; // the server allows about one a second
  lastGestureAt = performance.now();
  playerState.character.gesture(name);
  socketManager.emitEmote(name);

  // People in the world notice too
  if ((name === 'wave' || name === 'nod') && nearestNPC && !(nearestNPC.id === 'pip' && pip.state === 'fallen')) {
    const { character } = npcObjects.get(nearestNPC.id);
    setTimeout(() => character.gesture(name), 700);
  }
}
let lastGestureAt = -Infinity;

export function playRemoteGesture(playerId, name) {
  remotePlayers.get(playerId)?.character.gesture(name);
}

// ─────────────────────────────────────────────────────────────────────────────
// Notification helper
// ─────────────────────────────────────────────────────────────────────────────

function addNotification(text) {
  const tray = document.getElementById('notification-tray');
  const item = document.createElement('div');
  item.className   = 'notification-item';
  item.textContent = text;
  tray.appendChild(item);
  setTimeout(() => item.remove(), 5500);
}

// ─────────────────────────────────────────────────────────────────────────────
// System instances
// ─────────────────────────────────────────────────────────────────────────────

const uiManager           = new UIManager();
const inputManager        = new InputManager();
const touchControls       = new TouchControls(inputManager);
const atmosphereSystem    = new AtmosphereSystem(scene, hemiLight, sunLight, ambientLight, bloomPass, sky);
const worldEffectSystem   = new WorldEffectSystem(scene);
const socketManager       = new SocketEventManager(uiManager, atmosphereSystem, worldEffectSystem);
// NPCReactionSystem is constructed after buildNPCs() populates npcObjects.
// Declared here, initialized in boot() once NPCs exist.
let   npcReactionSystem   = null;

const soundscape = new Soundscape();
voice.onSpeaking = (on) => soundscape.setSpeaking(on);

const menu = new GameMenu(() => playerInControl());
const noteUI = new NoteUI({
  onWrite:  (text) => socketManager.emitNote(text),
  onRead:   (noteId, durationMs) => socketManager.emitNoteRead(noteId, durationMs),
  onReport: (noteId) => socketManager.emitNoteReport(noteId),
});
const emoteBar = new EmoteBar({
  canAct:  () => playerInControl(),
  onEmote: (name) => playGesture(name),
  onNote:  () => noteUI.openWrite(),
});

// ─────────────────────────────────────────────────────────────────────────────
// Proximity & location tracking
// ─────────────────────────────────────────────────────────────────────────────

let   nearestNPC      = null;
let   stillTimer      = 0;
let   lastMoveEmit    = 0;
let   introDone       = false;
let   wasFree         = false;
const MOVE_EMIT_MS    = 50;

const LOCATION_ZONES = [
  { id: 'village_entrance',   pos: { x: 0,   z: -12 }, radius: 8   },
  { id: 'village_center',     pos: { x: 0,   z: -42 }, radius: 11  },
  { id: 'village_inside',     pos: { x: 0,   z: -20 }, radius: 4.5, path: 'village' }, // just past the gate
  { id: 'forest_edge',        pos: { x: -34, z: 10  }, radius: 9,   path: 'forest'  },
  { id: 'tower_base_library', pos: { x: 27,  z: 72  }, radius: 11,  path: 'tower'   },
  { id: 'tower_steps',        pos: { x: 10,  z: 84  }, radius: 7,   path: 'tower'   },
  { id: 'lake_shore',         pos: { x: 52,  z: 30  }, radius: 8   },
  { id: 'tower_summit',       pos: { x: TOWER.x, z: TOWER.z }, radius: TOWER.radius, minY: TOWER.top - 0.5 },
];
const visitedLocations = new Set();

// ─────────────────────────────────────────────────────────────────────────────
// Game loop
// ─────────────────────────────────────────────────────────────────────────────

let lastFrameTime = 0;
let clock         = new THREE.Clock();

function projectToScreen(worldPos) {
  const v = worldPos.clone().project(camera);
  return {
    x: ( v.x *  0.5 + 0.5) * window.innerWidth,
    y: (-v.y *  0.5 + 0.5) * window.innerHeight,
    inFront: v.z < 1.0,
  };
}

/** False while a dialogue, inner voice, reveal or the intro has the player's attention */
function playerInControl() {
  return introDone && !uiManager.isLocked() && !menu.isOpen() && !noteUI.isOpen();
}

let stride = 0;

/** Tells the soundscape where the player is and when a foot lands */
function updateSound(delta, speed) {
  const { pos } = playerState;
  const near = (place, inner, outer) => 1 - smoothstep(inner, outer, Math.hypot(pos.x - place.x, pos.z - place.z));
  soundscape.update({
    night:   sky.state.night,
    village: near(VILLAGE, 14, 40),
    forest:  near(FOREST, 18, 42),
    water:   near(LAKE, 26, 44),
    height:  smoothstep(TOWER.base + 2, TOWER.top, pos.y),
  });
  stride += speed * delta;
  const length = speed > 6 ? 2.3 : 1.55;
  if (stride > length) {
    stride = 0;
    soundscape.footstep(speed > 6);
  }
}

function updateCamera(delta) {
  const follow = Math.min(1, delta * 9);
  cameraTarget.lerp(new THREE.Vector3(playerState.pos.x, playerState.pos.y + 1.5, playerState.pos.z), follow);

  // The summit earns a wider view
  const high = playerState.pos.y > TOWER.top - 1 ? 1.5 : 1;
  const out = new THREE.Vector3(
    Math.sin(view.yaw) * Math.cos(view.pitch), Math.sin(view.pitch), Math.cos(view.yaw) * Math.cos(view.pitch),
  );
  let distance = view.distance * high;

  // Come closer instead of looking through a wall
  cameraRay.set(cameraTarget, out);
  cameraRay.far = distance;
  const hit = cameraRay.intersectObject(world.cameraBlockers, false)[0];
  if (hit) distance = Math.max(1.2, hit.distance - 0.35);
  view.current = distance < view.current ? distance : view.current + (distance - view.current) * Math.min(1, delta * 3);

  camera.position.copy(cameraTarget).addScaledVector(out, view.current);
  camera.position.y = Math.max(camera.position.y, world.terrainAt(camera.position.x, camera.position.z) + 0.45);
  camera.lookAt(cameraTarget);
}

// ── Keep it smooth on slower machines ─────────────────────────────────────────

const pace = { time: 0, frames: 0, level: 0 };

/** Every 3 seconds, lower the detail one notch if frames are slow */
function watchFrameRate(delta) {
  pace.time += delta; pace.frames++;
  if (pace.time < 3) return;
  const fps = pace.frames / pace.time;
  pace.time = pace.frames = 0;
  if (fps > 38 || pace.level >= 4 || document.hidden) return;
  setDetail(pace.level + 1);
}

/** 0 is everything; each step up is lighter */
function setDetail(level) {
  pace.level = level;
  const ratio = Math.min(window.devicePixelRatio, [2, 1.5, 1.1, 0.85, 0.7][level]);
  renderer.setPixelRatio(ratio);
  composer.setPixelRatio(ratio);
  world.nature.setDensity([1, 0.6, 0.4, 0.2, 0.1][level]);
  bloomPass.enabled = level < 3;
  if (level >= 4 && renderer.shadowMap.enabled) {
    renderer.shadowMap.enabled = false;
    scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  }
}

function gameLoop(timestamp) {
  requestAnimationFrame(gameLoop);

  const delta = Math.min((timestamp - lastFrameTime) / 1000, 0.25);
  lastFrameTime = timestamp;
  const elapsed = clock.getElapsedTime();

  // ── Look around ─────────────────────────────────────────────────────────────
  const look = inputManager.consumeLook();
  view.yaw     -= look.x * 0.0055;
  view.pitch    = Math.min(1.25, Math.max(-0.12, view.pitch + look.y * 0.004));
  view.distance = Math.min(17, Math.max(3.5, view.distance * (1 + look.zoom * 0.0011)));
  view.idle     = look.x || look.y ? 0 : view.idle + delta;

  // ── Player movement ─────────────────────────────────────────────────────────
  const free = playerInControl();
  if (wasFree && !free) touchControls.release();
  wasFree = free;
  const dir  = free ? inputManager.getMovementDirection() : { x: 0, y: 0 };
  const wantsToMove = (dir.x !== 0 || dir.y !== 0);
  const speed = inputManager.isRunning() ? RUN_SPEED : WALK_SPEED;
  let moved = false, actualSpeed = 0;

  if (wantsToMove) {
    // Camera-relative: forward is away from the camera
    const sin = Math.sin(view.yaw), cos = Math.cos(view.yaw);
    const mx = dir.x * cos + dir.y * sin, mz = dir.y * cos - dir.x * sin;
    const beforeX = playerState.pos.x, beforeZ = playerState.pos.z;
    world.walk(playerState.pos, mx * speed * delta, mz * speed * delta);
    const travelled = Math.hypot(playerState.pos.x - beforeX, playerState.pos.z - beforeZ);
    moved = travelled > 1e-4;
    actualSpeed = delta > 0 ? Math.min(speed, travelled / delta) : 0;
    playerState.facing = Math.atan2(mx, mz);
    stillTimer = 0;

    // Drift behind the player once they stop steering the camera themselves
    if (view.idle > 1.5) {
      const behind = playerState.facing + Math.PI;
      const off = Math.atan2(Math.sin(behind - view.yaw), Math.cos(behind - view.yaw));
      if (Math.abs(off) < 2.2) view.yaw += off * Math.min(1, delta * 0.9);
    }
  } else if (free) { // reading a dialogue is not standing still
    stillTimer += delta * 1000;
    if (stillTimer >= THRESHOLDS.STILL_TRIGGER_MS && stillTimer - delta * 1000 < THRESHOLDS.STILL_TRIGGER_MS) {
      socketManager.emitStill();
    }
  }

  updateSound(delta, actualSpeed);

  const { mesh: playerMesh } = playerState;
  playerMesh.position.x = playerState.pos.x;
  playerMesh.position.z = playerState.pos.z;
  playerMesh.position.y += (playerState.pos.y - playerMesh.position.y) * Math.min(1, delta * 14); // smooth over steps
  playerMesh.rotation.y = turnToward(playerMesh.rotation.y, playerState.facing, Math.min(1, delta * 11));
  playerState.character.update(delta, actualSpeed);

  updateSable(delta);
  updateNila(delta);
  sendNPCHome('kael');
  updatePip(delta);
  updateRemotePlayers(delta);
  for (const id of ['mira', 'dorian', 'herald', 'kael']) npcObjects.get(id).character.update(delta, 0);

  // ── Camera follow ───────────────────────────────────────────────────────────
  // CinematicIntro sets window.__game.cameraOverride = true while it controls
  // the camera. The game loop simply yields during that period.
  if (!window.__game?.cameraOverride) updateCamera(delta);

  // ── NPC reactions + proximity ─────────────────────────────────────────────
  // NPCReactionSystem handles: head bob, rotation toward player, glow changes,
  // world-space label positioning. It also tracks nearest NPC for interaction.
  if (npcReactionSystem) {
    npcReactionSystem.update(delta, playerState.pos, elapsed);
  }

  // ── Find nearest NPC for interaction indicator ────────────────────────────
  nearestNPC = null;
  let nearestDist = THRESHOLDS.PROXIMITY_DISTANCE;

  for (const [id, obj] of npcObjects) {
    const { mesh, config } = obj;
    if (!mesh) continue;
    if (id === 'pip' && pip.state === 'running') continue; // no talking until the fall has happened

    const dx   = playerState.pos.x - mesh.position.x;
    const dz   = playerState.pos.z - mesh.position.z;
    const dist = Math.hypot(dx, playerState.pos.y - mesh.position.y, dz);

    if (dist < nearestDist) {
      nearestDist = dist;
      nearestNPC  = { id, config, mesh };
    }
  }

  // ── Interaction indicator ─────────────────────────────────────────────────
  // E goes to whatever is closer: a person or a note
  let note = playerInControl() ? nearestNote(Math.min(NOTE_REACH, nearestDist)) : null;
  const noteDistance = note ? note.mesh.position.distanceTo(playerState.pos) : Math.min(NOTE_REACH, nearestDist);
  const keepsake = playerInControl() ? keepsakes.nearest(playerState.pos, noteDistance)?.item : null;
  if (keepsake) note = null;
  if (note || keepsake) nearestNPC = null;
  keepsakes.update(elapsed);
  document.body.classList.toggle('talking', uiManager.isLocked());
  if (nearestNPC && playerInControl()) {
    const anchorPos = nearestNPC.mesh.position.clone().add(new THREE.Vector3(0, 3.0, 0));
    const screen    = projectToScreen(anchorPos);
    uiManager.showInteractionIndicator(screen.x, screen.y);
    document.getElementById('cursor').classList.add('near-npc');
  } else if (keepsake) {
    const screen = projectToScreen(keepsake.position.clone().add(new THREE.Vector3(0, keepsake.height + 0.8, 0)));
    uiManager.showInteractionIndicator(screen.x, screen.y, keepsake.hint);
  } else if (note) {
    const screen = projectToScreen(note.mesh.position.clone().add(new THREE.Vector3(0, 1.9, 0)));
    uiManager.showInteractionIndicator(screen.x, screen.y, 'hint.read');
  } else {
    uiManager.hideInteractionIndicator();
    document.getElementById('cursor').classList.remove('near-npc');
  }

  // ── Interact key (E) ────────────────────────────────────────────────────────
  if (inputManager.consumeInteract() && playerInControl()) {
    if (nearestNPC) socketManager.emitInteract(nearestNPC.id);
    else if (keepsake) socketManager.emitAtoneStep(keepsake.npcId, keepsake.index);
    else if (note) noteUI.openRead(note);
    if (nearestNPC || note || keepsake) uiManager.hideInteractionIndicator();
  }

  // ── Move emit (throttled) ───────────────────────────────────────────────────
  if (moved && timestamp - lastMoveEmit > MOVE_EMIT_MS) {
    lastMoveEmit = timestamp;
    socketManager.emitMove({ x: playerState.pos.x, y: playerState.pos.y, z: playerState.pos.z });
  }

  // ── Location zone detection ─────────────────────────────────────────────────
  for (const zone of LOCATION_ZONES) {
    if (visitedLocations.has(zone.id)) continue;
    if (zone.minY !== undefined && playerState.pos.y < zone.minY) continue;
    const dx = playerState.pos.x - zone.pos.x;
    const dz = playerState.pos.z - zone.pos.z;
    if (Math.sqrt(dx * dx + dz * dz) < zone.radius) {
      visitedLocations.add(zone.id);
      socketManager.emitReachLocation(zone.id);

      if (zone.path) socketManager.emitPath(zone.path);
    }
  }

  // ── Expired notes ────────────────────────────────────────────────────────────
  const now = Date.now();
  for (const [noteId, placed] of activeNotes) {
    placed.glow.position.y = 1.25 + Math.sin(elapsed * 1.6 + placed.mesh.position.x) * 0.06;
    if (now > placed.expiresAt) removeWorldNote(noteId);
  }

  // ── Custom cursor follow ────────────────────────────────────────────────────
  const cursor = document.getElementById('cursor');
  cursor.style.left = inputManager.mouseX + 'px';
  cursor.style.top  = inputManager.mouseY + 'px';

  // ── Systems update ──────────────────────────────────────────────────────────
  world.update(delta, elapsed, playerState.pos, camera.position);
  atmosphereSystem.update(delta);
  sunLight.target.position.copy(playerState.pos);
  sunLight.position.copy(playerState.pos).addScaledVector(sky.state.lightDirection, 110);
  watchFrameRate(delta);

  // ── Render ──────────────────────────────────────────────────────────────────
  composer.render();
}

// ─────────────────────────────────────────────────────────────────────────────
// Name Entry → World Initialization
// ─────────────────────────────────────────────────────────────────────────────

function initNameEntry() {
  const nameEntry  = document.getElementById('name-entry');
  const nameInput  = document.getElementById('name-input');
  const nameSubmit = document.getElementById('name-submit');

  nameInput.focus();

  let confirmed = false;
  const confirm = () => {
    if (confirmed) return; // a second Enter would open a second connection + game loop
    confirmed = true;
    nameInput.blur();      // hand the keyboard to the game

    const name = nameInput.value.trim() || t('name.default');
    document.getElementById('player-name-display').textContent = name.toUpperCase();

    // Hide modal
    nameEntry.classList.add('hidden');
    setTimeout(() => nameEntry.remove(), 900);

    voice.unlock();
    soundscape.start(); // allowed here: the player just clicked or pressed Enter

    // Connect socket + start Three.js render loop
    socketManager.connect(name);
    requestAnimationFrame(gameLoop);

    // Play first-entry cinematic over the live world
    // Gives the world time to render (300ms) before the whisper appears
    setTimeout(() => {
      startCinematicIntro(() => {
        // Cinematic complete — player is now free
        // Pip is waiting near the gate and will do the rest.
        introDone = true;
        addNotification(t('hint.start'));
        menu.showButton();
        emoteBar.show();
      });
    }, 300);
  };

  nameSubmit.addEventListener('click', confirm);
  nameInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') confirm();
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Cinematic entry sequence
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Plays the opening cinematic and fires the callback when it's safe to
 * hand full control back to the player.
 *
 * Called by initNameEntry() → confirm() after socket connects and game
 * loop is already running. The cinematic overlays the live world.
 */
function startCinematicIntro(onComplete) {
  const intro = new CinematicIntro(onComplete);
  intro.start();
}

// ─────────────────────────────────────────────────────────────────────────────
// Boot sequence
// ─────────────────────────────────────────────────────────────────────────────

async function boot() {
  startPlayerCount();
  if (isTouch()) {
    sunLight.shadow.mapSize.setScalar(1024);
    setDetail(1); // phones start lighter; watchFrameRate goes further if needed
  }
  buildPlayer();
  buildNPCs();

  // NPCReactionSystem requires npcObjects to be populated (done by buildNPCs)
  npcReactionSystem = new NPCReactionSystem(npcObjects);

  // Wire NPCReactionSystem into UIManager for choice feedback
  uiManager.setNPCReactionSystem(npcReactionSystem);

  // Expose helper references for system modules
  // atm: exposed so WorldEffectSystem can call spike/fog methods without circular import
  // cameraOverride: set to true by CinematicIntro to suppress game-loop camera updates
  window.__game = {
    scene,
    camera,
    renderer,
    pace,
    composer,
    bloomPass,
    playerState,
    npcObjects,
    atm: atmosphereSystem,
    cameraOverride: false,       // ← CinematicIntro writes this
    revealPlayerAura,
    soundscape,
    spawnRemotePlayer,
    moveRemotePlayer,
    despawnRemotePlayer,
    clearRemotePlayers,
    resolvePip,
    bringNPC,
    bringNilaInside,
    sky,
    world,
    view,
    setRemotePlayerRole,
    placeWorldNote,
    removeWorldNote,
    clearNotes,
    noteResult(error) {
      noteUI.onResult(error);
      if (!error) addNotification(t('note.placed'));
    },
    playRemoteGesture,
    setKeepsakes: (steps) => keepsakes.set(steps),
    keepsakes,
    activeNotes,
    remotePlayers,
    addNotification,
  };

  // Fade out loading screen
  const loading = document.getElementById('loading-screen');
  setTimeout(() => {
    loading.classList.add('fading');
    setTimeout(() => loading.remove(), 1900);

    // Show name entry
    initNameEntry();
  }, 1400);
}

// ─────────────────────────────────────────────────────────────────────────────
// Resize
// ─────────────────────────────────────────────────────────────────────────────

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.fov = fieldOfView();
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloomPass.resolution.set(w, h);
});

// ─────────────────────────────────────────────────────────────────────────────
// Go
// ─────────────────────────────────────────────────────────────────────────────

boot();
