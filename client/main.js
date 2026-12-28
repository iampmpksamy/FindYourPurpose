// ─────────────────────────────────────────────────────────────────────────────
// client/main.js
// Three.js scene bootstrap, game loop, player + NPC rendering.
// Wires all manager and system modules together.
// ─────────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';
import { EffectComposer }   from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass }       from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass }  from 'three/addons/postprocessing/UnrealBloomPass.js';

import { UIManager }            from './managers/UIManager.js';
import { SocketEventManager }   from './managers/SocketEventManager.js';
import { InputManager }         from './managers/InputManager.js';
import { AtmosphereSystem }     from './systems/AtmosphereSystem.js';
import { WorldEffectSystem }    from './systems/WorldEffectSystem.js';
import { NPCReactionSystem }    from './systems/NPCReactionSystem.js';
import { CinematicIntro }       from './components/CinematicIntro.js';

import { NPC_VISUALS, NPC_POSITIONS, THRESHOLDS } from './constants.js';

// ─────────────────────────────────────────────────────────────────────────────
// Renderer
// ─────────────────────────────────────────────────────────────────────────────

const canvas   = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type    = THREE.PCFSoftShadowMap;
renderer.outputColorSpace   = THREE.SRGBColorSpace;
renderer.toneMapping        = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.85;

// ─────────────────────────────────────────────────────────────────────────────
// Scene
// ─────────────────────────────────────────────────────────────────────────────

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x06040f);

// FogExp2: dense atmospheric fog, adjusted dynamically by AtmosphereSystem
scene.fog = new THREE.FogExp2(0x100c1e, 0.022);
scene.add(new THREE.AmbientLight(0xffffff, 0.3));
// ─────────────────────────────────────────────────────────────────────────────
// Camera (third-person, spring-arm)
// ─────────────────────────────────────────────────────────────────────────────

const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, 250);
camera.position.set(0, 6, 12);

const CAM_OFFSET   = new THREE.Vector3(0, 5.5, 11);
const cameraTarget = new THREE.Vector3(0, 1, 0);
const camSmooth    = 0.07;  // Lerp factor — higher = snappier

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
sunLight.shadow.camera.far    = 180;
sunLight.shadow.camera.left   = sunLight.shadow.camera.bottom = -70;
sunLight.shadow.camera.right  = sunLight.shadow.camera.top   =  70;
sunLight.shadow.mapSize.setScalar(2048);
sunLight.shadow.bias = -0.0004;
scene.add(sunLight);

// Ambient fill — prevent total blackness in shadow
const ambientLight = new THREE.AmbientLight(0x140e28, 0.7);
scene.add(ambientLight);

// ─────────────────────────────────────────────────────────────────────────────
// Post-processing
// ─────────────────────────────────────────────────────────────────────────────

const composer   = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.45,   // strength — subtle glow on emissive materials
  0.55,   // radius
  0.82    // threshold — only very bright pixels bloom
);
composer.addPass(bloomPass);

// ─────────────────────────────────────────────────────────────────────────────
// World Geometry
// ─────────────────────────────────────────────────────────────────────────────

function buildWorld() {
  // ── Ground ──────────────────────────────────────────────────────────────────
  const groundMat = new THREE.MeshLambertMaterial({ color: 0x0c0920 });
  const ground    = new THREE.Mesh(new THREE.PlaneGeometry(300, 300, 1, 1), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // ── Cobblestone path (subtle raised strip toward village) ─────────────────
  const pathMat  = new THREE.MeshLambertMaterial({ color: 0x12102a });
  const pathMesh = new THREE.Mesh(new THREE.PlaneGeometry(3, 100), pathMat);
  pathMesh.rotation.x = -Math.PI / 2;
  pathMesh.position.set(0, 0.008, 20);
  scene.add(pathMesh);

  // Path toward tower (branches left from village)
  const towerPath = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 60), pathMat);
  towerPath.rotation.x = -Math.PI / 2;
  towerPath.rotation.z = Math.PI / 8;
  towerPath.position.set(-16, 0.008, 38);
  scene.add(towerPath);

  // ── Village Gate ──────────────────────────────────────────────────────────
  const stoneMat = new THREE.MeshLambertMaterial({ color: 0x0e0c1e });
  const postGeo  = new THREE.BoxGeometry(0.5, 5, 0.5);

  const gateL = new THREE.Mesh(postGeo, stoneMat);
  gateL.position.set(-2.5, 2.5, -15);
  gateL.castShadow = true;
  scene.add(gateL);

  const gateR = new THREE.Mesh(postGeo, stoneMat);
  gateR.position.set(2.5, 2.5, -15);
  gateR.castShadow = true;
  scene.add(gateR);

  const crossbeam = new THREE.Mesh(new THREE.BoxGeometry(6, 0.4, 0.4), stoneMat);
  crossbeam.position.set(0, 5.2, -15);
  scene.add(crossbeam);

  // ── Gate lamp ──────────────────────────────────────────────────────────────
  const lampGeo = new THREE.SphereGeometry(0.22, 8, 8);
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xfff4cc,
    emissive: 0xffa820,
    emissiveIntensity: 2.2,
  });
  const lampMesh = new THREE.Mesh(lampGeo, lampMat);
  lampMesh.position.set(-2.5, 5.8, -15);
  scene.add(lampMesh);

  const lampLight = new THREE.PointLight(0xffc840, 2.0, 14, 2);
  lampLight.position.set(-2.5, 5.8, -15);
  scene.add(lampLight);

  // Expose for WorldEffectSystem to animate
  scene.userData.gateLamp     = lampMesh;
  scene.userData.gateLampMat  = lampMat;
  scene.userData.gateLampLight = lampLight;

  // ── Tower (distant, imposing, unreachable-feeling) ─────────────────────────
  const towerMat  = new THREE.MeshLambertMaterial({ color: 0x080614 });
  const towerBody = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 3.5, 36, 8), towerMat);
  towerBody.position.set(-28, 18, 58);
  towerBody.castShadow = true;
  scene.add(towerBody);

  // Tower top light — faint, beckoning
  const towerGlow = new THREE.PointLight(0x3030ff, 0.8, 30, 2);
  towerGlow.position.set(-28, 40, 58);
  scene.add(towerGlow);

  // ── Forest cluster (left of village, where the crying comes from) ──────────
  const treeMat = new THREE.MeshLambertMaterial({ color: 0x0a140d });
  const forestCenter = new THREE.Vector3(-22, 0, 28);

  for (let i = 0; i < 40; i++) {
    const height = 3.5 + Math.random() * 6;
    const treeGeo  = new THREE.ConeGeometry(0.9 + Math.random() * 0.7, height, 6);
    const treeMesh = new THREE.Mesh(treeGeo, treeMat);
    const angle    = (i / 40) * Math.PI * 2 + Math.random() * 0.4;
    const radius   = 6 + Math.random() * 14;
    treeMesh.position.set(
      forestCenter.x + Math.cos(angle) * radius,
      height / 2,
      forestCenter.z + Math.sin(angle) * radius
    );
    treeMesh.rotation.y = Math.random() * Math.PI * 2;
    treeMesh.castShadow = true;
    scene.add(treeMesh);
  }

  // ── Low stone wall along village edge ──────────────────────────────────────
  const wallMat = new THREE.MeshLambertMaterial({ color: 0x0d0b1c });
  for (let i = 0; i < 18; i++) {
    const wGeo = new THREE.BoxGeometry(2.2, 0.8, 0.5);
    const wall = new THREE.Mesh(wGeo, wallMat);
    wall.position.set(-18 + i * 2.4, 0.4, -2);
    wall.receiveShadow = true;
    scene.add(wall);
  }

  // ── Notes layer (world notes placed by players) ────────────────────────────
  scene.userData.notesGroup = new THREE.Group();
  scene.add(scene.userData.notesGroup);
}

// ─────────────────────────────────────────────────────────────────────────────
// Player
// ─────────────────────────────────────────────────────────────────────────────

const playerState = {
  pos:      new THREE.Vector3(0, 0, 0),
  mesh:     null,
  auraMesh: null,
  facing:   0,       // Y rotation in radians
  moving:   false,
};

function buildPlayer() {
  // Capsule body
  const geo = new THREE.CapsuleGeometry(0.32, 1.1, 4, 8);
  const mat = new THREE.MeshLambertMaterial({ color: 0xddd0b8 });
  playerState.mesh = new THREE.Mesh(geo, mat);
  playerState.mesh.castShadow = true;
  playerState.mesh.position.set(0, 0.87, 0);
  scene.add(playerState.mesh);

  // Aura sphere (hidden until purpose revealed)
  const auraGeo = new THREE.SphereGeometry(0.9, 16, 12);
  const auraMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  playerState.auraMesh = new THREE.Mesh(auraGeo, auraMat);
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

/** Map of npcId → { mesh, glowLight, labelEl, config } */
const npcObjects = new Map();

function buildNPCs() {
  const uiRoot = document.getElementById('ui-root');

  for (const [id, pos] of Object.entries(NPC_POSITIONS)) {
    if (!pos) continue; // Sable wanders, placed by server event

    const visual = NPC_VISUALS[id];
    const npcColor = new THREE.Color(visual.color);

    // Body mesh
    const bodyGeo = new THREE.CapsuleGeometry(0.28, 0.9, 4, 8);
    const bodyMat = new THREE.MeshLambertMaterial({ color: npcColor });
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.position.set(pos.x, 0.77, pos.z);
    bodyMesh.castShadow = true;
    scene.add(bodyMesh);

    // Idle head bob group
    const headGeo = new THREE.SphereGeometry(0.2, 8, 8);
    const headMat = new THREE.MeshLambertMaterial({ color: npcColor });
    const headMesh = new THREE.Mesh(headGeo, headMat);
    headMesh.position.set(0, 0.82, 0);
    bodyMesh.add(headMesh);

    // Subtle colored glow
    const glowLight = new THREE.PointLight(npcColor, visual.lightIntensity, 8, 2);
    glowLight.position.set(pos.x, 1.8, pos.z);
    scene.add(glowLight);

    // World-space label DOM element
    const label = document.createElement('div');
    label.className  = 'npc-world-label hidden';
    label.dataset.id = id;
    label.textContent = (id === 'herald') ? 'The Herald' : id.charAt(0).toUpperCase() + id.slice(1);
    uiRoot.appendChild(label);

    npcObjects.set(id, {
      mesh:       bodyMesh,
      headMesh,
      glowLight,
      labelEl:    label,
      config:     { id, ...visual, pos },
      bobOffset:  Math.random() * Math.PI * 2,
    });
  }
}

/** Returns NPC map — used by WorldEffectSystem for targeted animations */
export function getNPCObjects() { return npcObjects; }

/** Returns camera — used by WorldEffectSystem */
export function getCamera() { return camera; }

/** Returns scene — used by WorldEffectSystem and AtmosphereSystem */
export function getScene() { return scene; }

// ─────────────────────────────────────────────────────────────────────────────
// Remote Players
// ─────────────────────────────────────────────────────────────────────────────

const remotePlayers = new Map(); // playerId → { mesh }

export function spawnRemotePlayer(playerId, position, silent = false) {
  if (remotePlayers.has(playerId)) return;
  const geo  = new THREE.CapsuleGeometry(0.32, 1.1, 4, 8);
  const mat  = new THREE.MeshLambertMaterial({ color: 0x888888, transparent: true, opacity: 0.6 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(position.x, 0.87, position.z);
  mesh.castShadow = true;
  scene.add(mesh);
  remotePlayers.set(playerId, { mesh });
  if (!silent) addNotification('someone arrived');
}

export function moveRemotePlayer(playerId, position) {
  const p = remotePlayers.get(playerId);
  if (p) {
    p.mesh.position.x = position.x;
    p.mesh.position.z = position.z;
  }
}

export function despawnRemotePlayer(playerId) {
  const p = remotePlayers.get(playerId);
  if (p) {
    scene.remove(p.mesh);
    remotePlayers.delete(playerId);
    addNotification('someone left');
  }
}

/** Removes everyone without notifications — used when the connection drops */
export function clearRemotePlayers() {
  for (const { mesh } of remotePlayers.values()) scene.remove(mesh);
  remotePlayers.clear();
}

export function setRemotePlayerRole(playerId, auraColor) {
  const p = remotePlayers.get(playerId);
  if (!p) return;
  const auraGeo = new THREE.SphereGeometry(0.9, 12, 10);
  const auraMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(auraColor),
    transparent: true,
    opacity: 0.15,
    depthWrite: false,
  });
  p.mesh.add(new THREE.Mesh(auraGeo, auraMat));
}

// ─────────────────────────────────────────────────────────────────────────────
// World Notes (player-placed)
// ─────────────────────────────────────────────────────────────────────────────

const activeNotes = new Map();

export function placeWorldNote(noteId, worldPos, text, expiresAt) {
  const geo = new THREE.PlaneGeometry(0.6, 0.4);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xf0dfa0,
    transparent: true,
    opacity: 0.6,
    side: THREE.DoubleSide,
  });
  const note = new THREE.Mesh(geo, mat);
  note.position.set(worldPos.x, 0.4, worldPos.z);
  note.rotation.x = -Math.PI / 2;
  scene.userData.notesGroup.add(note);
  activeNotes.set(noteId, { mesh: note, expiresAt, worldPos, text });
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
const atmosphereSystem    = new AtmosphereSystem(scene, hemiLight, sunLight, ambientLight, bloomPass);
const worldEffectSystem   = new WorldEffectSystem(scene);
const socketManager       = new SocketEventManager(uiManager, atmosphereSystem, worldEffectSystem);
// NPCReactionSystem is constructed after buildNPCs() populates npcObjects.
// Declared here, initialized in boot() once NPCs exist.
let   npcReactionSystem   = null;

// ─────────────────────────────────────────────────────────────────────────────
// Proximity & location tracking
// ─────────────────────────────────────────────────────────────────────────────

let   nearestNPC      = null;
let   stillTimer      = 0;
let   lastMoveEmit    = 0;
const MOVE_EMIT_MS    = 50;
const MOVE_SPEED      = 5.5;

const LOCATION_ZONES = [
  { id: 'village_entrance',   pos: { x: 0,   z: -12 }, radius: 8  },
  { id: 'village_center',     pos: { x: 0,   z: 5  }, radius: 10 },
  { id: 'forest_edge',        pos: { x: -22, z: 28 }, radius: 10 },
  { id: 'village_inside',     pos: { x: 0,   z: -20 }, radius: 4.5 }, // just past the gate
  { id: 'tower_base_library', pos: { x: -30, z: 40 }, radius: 8  },
  { id: 'tower_steps',        pos: { x: -28, z: 50 }, radius: 6  },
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

function gameLoop(timestamp) {
  requestAnimationFrame(gameLoop);

  const delta = Math.min((timestamp - lastFrameTime) / 1000, 0.1);
  lastFrameTime = timestamp;
  const elapsed = clock.getElapsedTime();

  // ── Player movement ─────────────────────────────────────────────────────────
  const dir = inputManager.getMovementDirection();
  const moved = (dir.x !== 0 || dir.y !== 0);

  if (moved) {
    // Camera-relative movement direction
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);
    camDir.y = 0;
    camDir.normalize();

    const right = new THREE.Vector3().crossVectors(camDir, new THREE.Vector3(0,1,0));
    const moveVec = camDir.clone().multiplyScalar(-dir.y)
                          .addScaledVector(right, dir.x);

    playerState.pos.x += moveVec.x * MOVE_SPEED * delta;
    playerState.pos.z += moveVec.z * MOVE_SPEED * delta;
    playerState.facing = Math.atan2(moveVec.x, moveVec.z);
    stillTimer = 0;
  } else {
    stillTimer += delta * 1000;
    if (stillTimer >= THRESHOLDS.STILL_TRIGGER_MS && stillTimer - delta * 1000 < THRESHOLDS.STILL_TRIGGER_MS) {
      socketManager.emitStill();
    }
  }

  playerState.mesh.position.set(playerState.pos.x, 0.87, playerState.pos.z);
  playerState.mesh.rotation.y = playerState.facing;

  // ── Camera follow (spring-arm, smooth) ──────────────────────────────────────
  // CinematicIntro sets window.__game.cameraOverride = true while it controls
  // the camera. The game loop simply yields during that period.
  if (!window.__game?.cameraOverride) {
    const desiredTarget = new THREE.Vector3(playerState.pos.x, 0.8, playerState.pos.z);
    cameraTarget.lerp(desiredTarget, camSmooth);
    camera.position.set(
      cameraTarget.x + CAM_OFFSET.x,
      cameraTarget.y + CAM_OFFSET.y,
      cameraTarget.z + CAM_OFFSET.z
    );
    camera.lookAt(cameraTarget.x, cameraTarget.y + 0.5, cameraTarget.z);
  }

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

    const dx   = playerState.pos.x - mesh.position.x;
    const dz   = playerState.pos.z - mesh.position.z;
    const dist = Math.sqrt(dx * dx + dz * dz);

    if (dist < nearestDist) {
      nearestDist = dist;
      nearestNPC  = { id, config, mesh };
    }
  }

  // ── Interaction indicator ─────────────────────────────────────────────────
  if (nearestNPC && !uiManager.isLocked()) {
    const anchorPos = nearestNPC.mesh.position.clone().add(new THREE.Vector3(0, 2.8, 0));
    const screen    = projectToScreen(anchorPos);
    uiManager.showInteractionIndicator(screen.x, screen.y);
    document.getElementById('cursor').classList.add('near-npc');
  } else {
    uiManager.hideInteractionIndicator();
    document.getElementById('cursor').classList.remove('near-npc');
  }

  // ── Interact key (E) ────────────────────────────────────────────────────────
  if (inputManager.consumeInteract() && nearestNPC && !uiManager.isLocked()) {
    socketManager.emitInteract(nearestNPC.id);
    uiManager.hideInteractionIndicator();
  }

  // ── Move emit (throttled) ───────────────────────────────────────────────────
  if (moved && timestamp - lastMoveEmit > MOVE_EMIT_MS) {
    lastMoveEmit = timestamp;
    socketManager.emitMove({ x: playerState.pos.x, y: 0, z: playerState.pos.z });
  }

  // ── Location zone detection ─────────────────────────────────────────────────
  for (const zone of LOCATION_ZONES) {
    if (visitedLocations.has(zone.id)) continue;
    const dx = playerState.pos.x - zone.pos.x;
    const dz = playerState.pos.z - zone.pos.z;
    if (Math.sqrt(dx * dx + dz * dz) < zone.radius) {
      visitedLocations.add(zone.id);
      socketManager.emitReachLocation(zone.id);

      // Auto-detect path from location
      if (zone.id === 'forest_edge') socketManager.emitPath('forest');
      if (zone.id === 'village_inside') socketManager.emitPath('village');
      if (zone.id === 'tower_base_library') socketManager.emitPath('tower');
    }
  }

  // ── Expired notes ────────────────────────────────────────────────────────────
  const now = Date.now();
  for (const [noteId, note] of activeNotes) {
    if (now > note.expiresAt) {
      scene.userData.notesGroup.remove(note.mesh);
      activeNotes.delete(noteId);
    }
  }

  // ── Custom cursor follow ────────────────────────────────────────────────────
  const cursor = document.getElementById('cursor');
  cursor.style.left = inputManager.mouseX + 'px';
  cursor.style.top  = inputManager.mouseY + 'px';

  // ── Systems update ──────────────────────────────────────────────────────────
  atmosphereSystem.update(delta);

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

    const name = nameInput.value.trim() || 'Stranger';
    document.getElementById('player-name-display').textContent = name.toUpperCase();

    // Hide modal
    nameEntry.classList.add('hidden');
    setTimeout(() => nameEntry.remove(), 900);

    // Connect socket + start Three.js render loop
    socketManager.connect(name);
    requestAnimationFrame(gameLoop);

    // Play first-entry cinematic over the live world
    // Gives the world time to render (300ms) before the whisper appears
    setTimeout(() => {
      startCinematicIntro(() => {
        // Cinematic complete — player is now free
        // Pip is at (3, 0, -8), right in front of spawn. She'll do the rest.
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
  buildWorld();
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
    composer,
    bloomPass,
    playerState,
    npcObjects,
    atm: atmosphereSystem,
    cameraOverride: false,       // ← CinematicIntro writes this
    revealPlayerAura,
    spawnRemotePlayer,
    moveRemotePlayer,
    despawnRemotePlayer,
    clearRemotePlayers,
    setRemotePlayerRole,
    placeWorldNote,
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
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloomPass.resolution.set(w, h);
});

// ─────────────────────────────────────────────────────────────────────────────
// Go
// ─────────────────────────────────────────────────────────────────────────────

boot();
