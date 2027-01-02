import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const container = document.querySelector("#scene-container");
const loadingScreen = document.querySelector("#loading-screen");
const loadingText = document.querySelector("#loading-text");
const progressBar = document.querySelector("#progress-bar");
const retryLoadButton = document.querySelector("#retry-load-button");
const missionPanel = document.querySelector("#mission-panel");
const startButton = document.querySelector("#start-button");
const pauseButton = document.querySelector("#pause-button");
const soundButton = document.querySelector("#sound-button");
const soundState = document.querySelector("#sound-state");
const hudStrip = document.querySelector("#hud-strip");
const mapPanel = document.querySelector("#map-panel");
const controlHint = document.querySelector("#control-hint");
const beaconCountEl = document.querySelector("#beacon-count");
const healthReadoutEl = document.querySelector("#health-readout");
const timerReadoutEl = document.querySelector("#timer-readout");
const targetDistEl = document.querySelector("#target-dist");
const mapObjectiveEl = document.querySelector("#map-objective");
const missionMessageEl = document.querySelector("#mission-message");
const missionStageEl = document.querySelector("#mission-stage");
const chapterEnd = document.querySelector("#chapter-end");
const endTitle = document.querySelector("#end-title");
const endSummary = document.querySelector("#end-summary");
const replayButton = document.querySelector("#replay-button");
const mapCanvas = document.querySelector("#tactical-map");
const mapCtx = mapCanvas.getContext("2d");

// Audio setup
const ambientAudio = new Audio("../Audio/seawaves.wav");
ambientAudio.loop = true;
ambientAudio.volume = 0.25;
let soundEnabled = true;

function playTone(freq, duration = 0.14, type = "sine", gainVal = 0.08) {
    if (!soundEnabled) return;
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(gainVal, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + duration);
    } catch {
        // Ignore audio context restrictions
    }
}

soundButton.addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    soundButton.setAttribute("aria-pressed", String(soundEnabled));
    soundState.textContent = soundEnabled ? "Sound on" : "Sound off";
    if (soundEnabled && state.running && !state.paused) {
        ambientAudio.play().catch(() => {});
    } else {
        ambientAudio.pause();
    }
});

// Three.js Scene
let renderer;
try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
} catch (error) {
    loadingScreen.hidden = false;
    loadingText.textContent = `WebGL could not start: ${error.message}`;
    retryLoadButton.hidden = false;
    retryLoadButton.addEventListener("click", () => window.location.reload());
    throw error;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1918);
scene.fog = new THREE.FogExp2(0x0b1918, 0.0022);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.2, 2000);

const hemiLight = new THREE.HemisphereLight(0xbbe8d0, 0x1a2820, 1.15);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xfff1d6, 1.6);
dirLight.position.set(120, 180, 90);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(2048, 2048);
scene.add(dirLight);

// Ocean plane
const oceanGeo = new THREE.PlaneGeometry(3000, 3000);
const oceanMat = new THREE.MeshStandardMaterial({
    color: 0x0a2b36,
    roughness: 0.35,
    metalness: 0.2
});
const ocean = new THREE.Mesh(oceanGeo, oceanMat);
ocean.rotation.x = -Math.PI / 2;
ocean.position.y = -0.5;
scene.add(ocean);

// Game state
const state = {
    running: false,
    paused: false,
    ended: false,
    health: 100,
    timeLeft: 420,
    beaconsSecured: 0,
    extractionStarted: false,
    pickupLeft: 15,
    yaw: 0,
    pitch: 0.18,
    islandBounds: new THREE.Box3(),
    islandRadius: 100,
    islandCenter: new THREE.Vector3(),
    damageCooldown: 0,
    targetBeaconId: 1
};

const keys = new Set();
window.addEventListener("keydown", (e) => {
    keys.add(e.code);
    if (e.code === "Space" && state.running && !state.paused) {
        e.preventDefault();
        tryInteract();
    }
});
window.addEventListener("keyup", (e) => keys.delete(e.code));

// Pointer lock / mouse look
renderer.domElement.addEventListener("click", () => {
    if (state.running && !state.paused && document.pointerLockElement !== renderer.domElement) {
        renderer.domElement.requestPointerLock?.();
    }
});
window.addEventListener("mousemove", (e) => {
    if (!state.running || state.paused) return;
    if (document.pointerLockElement === renderer.domElement || e.buttons === 1) {
        state.yaw -= e.movementX * 0.0026;
        state.pitch = THREE.MathUtils.clamp(state.pitch + e.movementY * 0.002, -0.25, 0.75);
    }
});

// Entities
let islandMesh = null;
const terrainMeshes = [];
const terrainHeightGrid = new Map();

const playerGroup = new THREE.Group();
scene.add(playerGroup);

const beacons = [];
const patrols = [];
let lzMesh = null;
let lzPosition = new THREE.Vector3();

function getTerrainHeight(x, z) {
    const gridX = Math.round(x);
    const gridZ = Math.round(z);
    const exact = terrainHeightGrid.get(`${gridX},${gridZ}`);
    if (exact !== undefined) return exact;

    let nearestHeight = null;
    let nearestDistanceSq = 2.01;
    for (let offsetX = -1; offsetX <= 1; offsetX++) {
        for (let offsetZ = -1; offsetZ <= 1; offsetZ++) {
            const distanceSq = offsetX * offsetX + offsetZ * offsetZ;
            if (distanceSq >= nearestDistanceSq) continue;
            const height = terrainHeightGrid.get(`${gridX + offsetX},${gridZ + offsetZ}`);
            if (height !== undefined) {
                nearestHeight = height;
                nearestDistanceSq = distanceSq;
            }
        }
    }
    return nearestHeight;
}

function buildTerrainHeightGrid() {
    const point = new THREE.Vector3();
    for (const mesh of terrainMeshes) {
        const positions = mesh.geometry.attributes.position;
        for (let i = 0; i < positions.count; i++) {
            point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
            const key = `${Math.round(point.x)},${Math.round(point.z)}`;
            const previous = terrainHeightGrid.get(key);
            if (previous === undefined || point.y > previous) {
                terrainHeightGrid.set(key, point.y);
            }
        }
    }
}

function showMessage(text) {
    missionMessageEl.textContent = text;
}

function formatTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function createBeacon(x, z, index) {
    const y = getTerrainHeight(x, z);
    const group = new THREE.Group();
    group.position.set(x, y, z);

    const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.9, 1.2, 0.4, 16),
        new THREE.MeshStandardMaterial({ color: 0x26382d, roughness: 0.6 })
    );
    base.position.y = 0.2;
    group.add(base);

    const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 18, 12),
        new THREE.MeshBasicMaterial({ color: 0x68f09c, transparent: true, opacity: 0.55 })
    );
    pillar.position.y = 9;
    group.add(pillar);

    const ring = new THREE.Mesh(
        new THREE.TorusGeometry(2.2, 0.12, 8, 32),
        new THREE.MeshBasicMaterial({ color: 0xceffbc })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.35;
    group.add(ring);

    scene.add(group);
    beacons.push({ group, pillar, ring, secured: false, id: index + 1 });
}

function createExtractionLZ(x, z) {
    const y = getTerrainHeight(x, z);
    lzPosition.set(x, y, z);
    const group = new THREE.Group();
    group.position.copy(lzPosition);

    const pad = new THREE.Mesh(
        new THREE.RingGeometry(2.5, 4.5, 32),
        new THREE.MeshBasicMaterial({ color: 0xffd166, side: THREE.DoubleSide })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.25;
    group.add(pad);

    const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.35, 0.35, 28, 12),
        new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.45 })
    );
    beam.position.y = 14;
    beam.visible = false;
    group.add(beam);

    scene.add(group);
    lzMesh = { group, pad, beam };
}

// Load assets
const loader = new GLTFLoader();

async function loadAssets() {
    loadingText.textContent = "Loading Karunai Island terrain…";
    progressBar.style.width = "20%";

    const islandGltf = await loader.loadAsync("../3D/little_saint_james.glb");
    islandMesh = islandGltf.scene;
    const islandLand = islandMesh.children.find((child) => child.name.includes("LiDAR")) || islandMesh;
    const landBounds = new THREE.Box3().setFromObject(islandLand);
    landBounds.getCenter(state.islandCenter);
    islandMesh.position.sub(state.islandCenter);
    islandMesh.updateMatrixWorld(true);
    state.islandBounds.setFromObject(islandLand);
    state.islandBounds.getCenter(state.islandCenter);
    const size = new THREE.Vector3();
    state.islandBounds.getSize(size);
    state.islandRadius = Math.max(size.x, size.z) * 0.42;

    islandLand.traverse((child) => {
        if (child.isMesh) {
            child.receiveShadow = true;
            child.castShadow = true;
            terrainMeshes.push(child);
        }
    });
    scene.add(islandMesh);
    buildTerrainHeightGrid();

    progressBar.style.width = "55%";
    loadingText.textContent = "Deploying Vanguard 1…";

    try {
        const playerGltf = await loader.loadAsync("../lara-croft-lara-croft-realistic-3d-model/source/player.glb");
        const model = playerGltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const h = box.max.y - box.min.y || 1;
        const scale = 2.0 / h;
        model.scale.setScalar(scale);
        model.traverse((c) => {
            if (c.isMesh) c.castShadow = true;
        });
        playerGroup.add(model);
    } catch {
        const fallback = new THREE.Mesh(
            new THREE.CapsuleGeometry(0.45, 1.1, 8, 16),
            new THREE.MeshStandardMaterial({ color: 0x68f09c })
        );
        fallback.position.y = 1.0;
        playerGroup.add(fallback);
    }

    progressBar.style.width = "80%";
    loadingText.textContent = "Deploying evidence teams and patrols…";

    // Place player near center-south
    // These points are on the LiDAR land mesh, away from the surrounding ocean.
    const start = new THREE.Vector2(0, 150);
    playerGroup.position.set(start.x, getTerrainHeight(start.x, start.y), start.y);

    const beaconLocations = [
        [70, 200],
        [-50, 280],
        [-120, 330],
        [-180, 360]
    ];
    beaconLocations.forEach(([x, z], idx) => createBeacon(x, z, idx));

    createExtractionLZ(0, 250);

    // Hostile patrols using TacticalSoldier.glb
    let soldierTemplate = null;
    try {
        const soldierGltf = await loader.loadAsync("../3D/TacticalSoldier.glb");
        soldierTemplate = soldierGltf.scene;
        const sBox = new THREE.Box3().setFromObject(soldierTemplate);
        const sH = sBox.max.y - sBox.min.y || 1;
        soldierTemplate.scale.setScalar(2.1 / sH);
    } catch {
        soldierTemplate = null;
    }

    const patrolLocations = [[20, 210], [-90, 285], [-155, 345], [-20, 255]];
    for (let i = 0; i < patrolLocations.length; i++) {
        const [cx, cz] = patrolLocations[i];
        const enemyGroup = new THREE.Group();
        if (soldierTemplate) {
            enemyGroup.add(soldierTemplate.clone());
        } else {
            const m = new THREE.Mesh(
                new THREE.CapsuleGeometry(0.45, 1.1, 8, 12),
                new THREE.MeshStandardMaterial({ color: 0xff595e })
            );
            m.position.y = 1.0;
            enemyGroup.add(m);
        }
        enemyGroup.position.set(cx, getTerrainHeight(cx, cz), cz);
        scene.add(enemyGroup);
        patrols.push({
            group: enemyGroup,
            origin: new THREE.Vector3(cx, 0, cz),
            phase: i * 1.5,
            radius: 7 + i
        });
    }

    progressBar.style.width = "100%";
    loadingScreen.hidden = true;
    startButton.disabled = false;
    showMessage("Ready for ground deployment.");
}

function tryInteract() {
    const pPos = playerGroup.position;
    for (const b of beacons) {
        if (!b.secured && pPos.distanceTo(b.group.position) < 12) {
            b.secured = true;
            b.pillar.material.color.setHex(0x3a6b4c);
            b.pillar.material.opacity = 0.2;
            b.ring.material.color.setHex(0x3a6b4c);
            state.beaconsSecured++;
            beaconCountEl.textContent = `${state.beaconsSecured} / 4`;
            playTone(660, 0.18, "triangle", 0.12);
            showMessage(`Evidence fragment ${b.id} secured!`);
            if (state.beaconsSecured === 4) {
                lzMesh.beam.visible = true;
                mapObjectiveEl.textContent = "Reach Extraction LZ";
                showMessage("All four fragments secured! Reach the golden LZ and hold for final evacuation.");
            } else {
                state.targetBeaconId = beacons
                    .filter((beacon) => !beacon.secured)
                    .reduce((nearest, beacon) => {
                        if (!nearest) return beacon;
                        return pPos.distanceTo(beacon.group.position) < pPos.distanceTo(nearest.group.position)
                            ? beacon
                            : nearest;
                    }, null)?.id ?? null;
                mapObjectiveEl.textContent = `Recover Fragment ${state.targetBeaconId}`;
            }
            return;
        }
    }
    if (state.beaconsSecured === 4 && pPos.distanceTo(lzPosition) < 14 && !state.extractionStarted) {
        state.extractionStarted = true;
        missionStageEl.textContent = "Hold for pickup";
        mapObjectiveEl.textContent = "Hold the LZ";
        showMessage("Evacuation aircraft inbound. Hold the LZ for 15 seconds.");
    }
}

function endMission(victory, summaryText) {
    state.running = false;
    state.ended = true;
    document.exitPointerLock?.();
    ambientAudio.pause();
    hudStrip.hidden = true;
    mapPanel.hidden = true;
    controlHint.hidden = true;
    pauseButton.hidden = true;
    endTitle.textContent = victory ? "EXTRACTION COMPLETE" : "MISSION FAILED";
    endSummary.textContent = summaryText;
    chapterEnd.hidden = false;
    chapterEnd.focus();
    playTone(victory ? 880 : 180, 0.35, "sawtooth", 0.1);
}

startButton.addEventListener("click", () => {
    state.running = true;
    state.paused = false;
    missionPanel.hidden = true;
    hudStrip.hidden = false;
    mapPanel.hidden = false;
    controlHint.hidden = false;
    pauseButton.hidden = false;
    missionStageEl.textContent = "Active recon";
    mapObjectiveEl.textContent = "Recover Fragment 1";
    if (soundEnabled) ambientAudio.play().catch(() => {});
});

pauseButton.addEventListener("click", () => {
    if (!state.running) return;
    state.paused = !state.paused;
    pauseButton.textContent = state.paused ? "Resume" : "Pause";
    if (state.paused) {
        ambientAudio.pause();
        document.exitPointerLock?.();
    } else if (soundEnabled) {
        ambientAudio.play().catch(() => {});
    }
});

replayButton.addEventListener("click", () => {
    window.location.reload();
});

function drawTacticalMap() {
    const w = mapCanvas.width;
    const h = mapCanvas.height;
    mapCtx.clearRect(0, 0, w, h);

    const scale = (w * 0.42) / Math.max(1, state.islandRadius);
    const toMap = (wx, wz) => [
        w / 2 + (wx - state.islandCenter.x) * scale,
        h / 2 + (wz - state.islandCenter.z) * scale
    ];

    // Island circle reference
    mapCtx.strokeStyle = "rgba(173, 255, 166, 0.2)";
    mapCtx.beginPath();
    mapCtx.arc(w / 2, h / 2, w * 0.42, 0, Math.PI * 2);
    mapCtx.stroke();

    // Beacons
    for (const b of beacons) {
        const [bx, by] = toMap(b.group.position.x, b.group.position.z);
        mapCtx.fillStyle = b.secured ? "#3a6b4c" : b.id === state.targetBeaconId ? "#ceffbc" : "#68f09c";
        mapCtx.fillRect(bx - 3, by - 3, 6, 6);
        if (!b.secured && b.id === state.targetBeaconId) {
            mapCtx.strokeStyle = "#ceffbc";
            mapCtx.lineWidth = 1.5;
            mapCtx.beginPath();
            mapCtx.arc(bx, by, 6, 0, Math.PI * 2);
            mapCtx.stroke();
        }
    }

    // LZ
    const [lx, ly] = toMap(lzPosition.x, lzPosition.z);
    mapCtx.strokeStyle = "#ffd166";
    mapCtx.lineWidth = 2;
    mapCtx.beginPath();
    mapCtx.arc(lx, ly, 6, 0, Math.PI * 2);
    mapCtx.stroke();

    // Patrols
    mapCtx.fillStyle = "#ff7b6b";
    for (const p of patrols) {
        const [px, py] = toMap(p.group.position.x, p.group.position.z);
        mapCtx.beginPath();
        mapCtx.arc(px, py, 3, 0, Math.PI * 2);
        mapCtx.fill();
    }

    // Player
    const [ux, uy] = toMap(playerGroup.position.x, playerGroup.position.z);
    mapCtx.fillStyle = "#ffffff";
    mapCtx.beginPath();
    mapCtx.arc(ux, uy, 4, 0, Math.PI * 2);
    mapCtx.fill();
}

const clock = new THREE.Clock();

function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);

    if (state.running && !state.paused && !state.ended) {
        state.timeLeft -= dt;
        state.damageCooldown = Math.max(0, state.damageCooldown - dt);
        timerReadoutEl.textContent = formatTime(state.timeLeft);

        if (state.timeLeft <= 0) {
            endMission(false, "The evidence recovery window expired before Vanguard 1 completed extraction.");
            return;
        }

        // Keyboard yaw
        if (keys.has("KeyQ")) state.yaw += 1.8 * dt;
        if (keys.has("KeyE")) state.yaw -= 1.8 * dt;

        const forward = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
        const right = new THREE.Vector3(Math.cos(state.yaw), 0, -Math.sin(state.yaw));
        const move = new THREE.Vector3();

        if (keys.has("KeyW") || keys.has("ArrowUp")) move.add(forward);
        if (keys.has("KeyS") || keys.has("ArrowDown")) move.sub(forward);
        if (keys.has("KeyD") || keys.has("ArrowRight")) move.add(right);
        if (keys.has("KeyA") || keys.has("ArrowLeft")) move.sub(right);

        if (move.lengthSq() > 0) {
            move.normalize();
            const speed = keys.has("ShiftLeft") || keys.has("ShiftRight") ? 20 : 12;
            const nextX = playerGroup.position.x + move.x * speed * dt;
            const nextZ = playerGroup.position.z + move.z * speed * dt;
            const nextY = getTerrainHeight(nextX, nextZ);
            if (nextY !== null && nextY > 0.5) {
                playerGroup.position.set(nextX, nextY, nextZ);
                playerGroup.rotation.y = Math.atan2(move.x, move.z);
            } else {
                showMessage("Coastline reached. Stay on the island.");
            }
        }

        // Clamp to island bounds
        const dx = playerGroup.position.x - state.islandCenter.x;
        const dz = playerGroup.position.z - state.islandCenter.z;
        const distFromCenter = Math.hypot(dx, dz);
        if (distFromCenter > state.islandRadius * 0.95) {
            const k = (state.islandRadius * 0.95) / distFromCenter;
            playerGroup.position.x = state.islandCenter.x + dx * k;
            playerGroup.position.z = state.islandCenter.z + dz * k;
        }

        // Update patrols
        for (const p of patrols) {
            p.phase += dt * 0.7;
            const nx = p.origin.x + Math.cos(p.phase) * p.radius;
            const nz = p.origin.z + Math.sin(p.phase) * p.radius;
            const patrolHeight = getTerrainHeight(nx, nz);
            p.group.position.set(nx, patrolHeight ?? p.group.position.y, nz);
            p.group.rotation.y = -p.phase;

            if (p.group.position.distanceTo(playerGroup.position) < 3.0 && state.damageCooldown <= 0) {
                state.health = Math.max(0, state.health - 10);
                state.damageCooldown = 1.8;
                healthReadoutEl.textContent = `${state.health}%`;
                playTone(150, 0.2, "sawtooth", 0.14);
                showMessage("Hostile patrol contact! Evade!");
                if (state.health <= 0) {
                    endMission(false, "Vanguard 1 was incapacitated by hostile patrols.");
                    return;
                }
            }
        }

        if (state.extractionStarted) {
            if (playerGroup.position.distanceTo(lzPosition) <= 18) {
                state.pickupLeft = Math.max(0, state.pickupLeft - dt);
                showMessage("Evacuation aircraft inbound. Hold your position!");
            } else {
                showMessage("Return to the LZ perimeter to continue the pickup.");
            }
            timerReadoutEl.textContent = `PICKUP ${formatTime(state.pickupLeft)}`;
            if (state.pickupLeft <= 0) {
                endMission(true, "All 4 flight recorder fragments recovered. Vanguard 1 held the LZ until the evidence evacuation arrived.");
                return;
            }
        }

        // Nearest objective distance
        let nearest = Infinity;
        if (state.beaconsSecured < 4) {
            for (const b of beacons) {
                if (!b.secured) {
                    const distance = playerGroup.position.distanceTo(b.group.position);
                    if (distance < nearest) {
                        nearest = distance;
                        state.targetBeaconId = b.id;
                    }
                }
            }
            const targetBeacon = beacons.find((beacon) => beacon.id === state.targetBeaconId);
            if (targetBeacon) mapObjectiveEl.textContent = `Recover Fragment ${targetBeacon.id}`;
        } else {
            state.targetBeaconId = null;
            nearest = playerGroup.position.distanceTo(lzPosition);
            if (!state.extractionStarted) mapObjectiveEl.textContent = "Reach Extraction LZ";
        }
        const targetPosition = state.beaconsSecured < 4
            ? beacons.find((beacon) => beacon.id === state.targetBeaconId)?.group.position
            : lzPosition;
        if (targetPosition) {
            const targetYaw = Math.atan2(
                -(targetPosition.x - playerGroup.position.x),
                -(targetPosition.z - playerGroup.position.z)
            );
            const relativeYaw = Math.atan2(
                Math.sin(targetYaw - state.yaw),
                Math.cos(targetYaw - state.yaw)
            );
            const direction = Math.abs(relativeYaw) < 0.35
                ? "AHEAD"
                : relativeYaw > 0 ? "LEFT" : "RIGHT";
            targetDistEl.textContent = `${Math.round(nearest)}m ${direction}`;
        } else {
            targetDistEl.textContent = "—";
        }

        drawTacticalMap();
    }

    // Third-person camera follow
    const camDist = 9.5;
    const camHeight = 4.2 + state.pitch * 4.5;
    const targetCamPos = new THREE.Vector3(
        playerGroup.position.x + Math.sin(state.yaw) * camDist,
        playerGroup.position.y + camHeight,
        playerGroup.position.z + Math.cos(state.yaw) * camDist
    );
    camera.position.lerp(targetCamPos, 0.15);
    camera.lookAt(
        playerGroup.position.x,
        playerGroup.position.y + 1.6,
        playerGroup.position.z
    );

    renderer.render(scene, camera);
}

window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

loadAssets().catch((err) => {
    loadingText.textContent = `Chapter 4 could not load its terrain assets: ${err.message}`;
    progressBar.style.width = "0%";
    retryLoadButton.hidden = false;
    retryLoadButton.addEventListener("click", () => window.location.reload());
});
animate();
