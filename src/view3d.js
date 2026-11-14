import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
    M_PER_PX,
    WORLD,
    horizontalRoadTop,
    horizontalRoadBottom,
    horizontalRoadHeight,
    southArmLeft,
    southArmWidth,
    southArmTop,
    bikePathHeight,
    bikePathTopY,
    bikePathBottomY,
    westStopLineX,
    eastStopLineX,
    trackX,
    laneWidth,
    pxToWorld,
    SCENE_YAW
} from './geometry.js';
import { describeVehicle, getTrafficLightState } from './simulation.js';

const UNIT = new THREE.BoxGeometry(1, 1, 1);
const SPHERE = new THREE.SphereGeometry(0.5, 10, 8);
const CONE = new THREE.ConeGeometry(0.5, 1, 4);
CONE.rotateY(Math.PI / 4);
const CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
const ARROW = new THREE.ConeGeometry(0.5, 1, 4);
ARROW.rotateZ(-Math.PI / 2);

const SIGNALS = [
    { id: '2.1', x: eastStopLineX, y: horizontalRoadTop + laneWidth / 2, face: 'east' },
    { id: '3.1', x: eastStopLineX, y: horizontalRoadTop + laneWidth * 1.5, face: 'east' },
    { id: '32.1', x: eastStopLineX, y: bikePathTopY + bikePathHeight / 2, face: 'east' },
    { id: '8.1', x: westStopLineX, y: 680, face: 'west' },
    { id: '24.1', x: westStopLineX, y: bikePathBottomY + bikePathHeight / 2, face: 'west' },
    { id: '6.1', x: southArmLeft + laneWidth * 1.5, y: southArmTop + laneWidth / 2, face: 'south' },
    { id: '4.1', x: southArmLeft + laneWidth * 2.5, y: southArmTop + laneWidth / 2, face: 'south' },
    { id: '21.1', x: southArmLeft + southArmWidth + bikePathHeight / 2, y: southArmTop + laneWidth / 2, face: 'south' }
];

function faceRotation(face) {
    if (face === 'east') return 0;
    if (face === 'west') return Math.PI;
    if (face === 'south') return -Math.PI / 2;
    return Math.PI / 2;
}

function sideShift(face) {
    if (face === 'east') return { x: 0, y: -34 };
    if (face === 'west') return { x: 0, y: 34 };
    return { x: 34, y: 0 };
}

export function createView(canvas, hooks = {}) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x8ecae6, 1);

    const gradient = new Uint8Array([70, 150, 215, 255]);
    const gradientMap = new THREE.DataTexture(gradient, gradient.length, 1, THREE.RedFormat);
    gradientMap.needsUpdate = true;
    gradientMap.minFilter = THREE.NearestFilter;
    gradientMap.magFilter = THREE.NearestFilter;
    gradientMap.generateMipmaps = false;

    const toonCache = new Map();
    function toon(color) {
        const key = String(color);
        if (!toonCache.has(key)) {
            toonCache.set(key, new THREE.MeshToonMaterial({ color, gradientMap }));
        }
        return toonCache.get(key);
    }
    const outlineMat = new THREE.MeshBasicMaterial({ color: 0x1c2430, side: THREE.BackSide });

    const scene = new THREE.Scene();
    const junction = pxToWorld(800, 600, 1.2);
    const target = new THREE.Vector3(junction.x, 1.2, junction.z);

    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400);
    const ortho = new THREE.OrthographicCamera(-40, 40, 40, -40, 0.1, 400);
    ortho.up.set(0, 0, -1);
    let activeCamera = camera;

    const controls = new OrbitControls(camera, canvas);
    controls.target.copy(target);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2.05;
    controls.minDistance = 5;
    controls.maxDistance = 80;

    scene.add(new THREE.HemisphereLight(0xfff6df, 0x6ea85a, 1.05));
    const sun = new THREE.DirectionalLight(0xfff3d0, 1.35);
    sun.position.set(24, 36, 12);
    scene.add(sun);

    const batch = createBatch(toon, outlineMat);
    buildWorld(batch);
    batch.flush(scene);

    const signalGroups = SIGNALS.map(spec => buildSignal(spec, toon, outlineMat, scene));
    const gates = buildGates(toon, scene);

    const vehicles = new Map();
    const boomed = new Set();
    const puffs = [];
    const puffGeo = new THREE.SphereGeometry(0.4, 6, 5);
    for (let i = 0; i < 48; i += 1) {
        const mat = new THREE.MeshBasicMaterial({
            color: 0xfff1c1,
            transparent: true,
            opacity: 0,
            depthWrite: false
        });
        const mesh = new THREE.Mesh(puffGeo, mat);
        mesh.visible = false;
        mesh.renderOrder = 8;
        mesh.userData.life = 0;
        scene.add(mesh);
        puffs.push(mesh);
    }
    let shake = 0;
    const shakeOffset = new THREE.Vector3();
    function burst(pos) {
        canvas.dataset.boom = String(Math.round(performance.now()));
        shake = 0.4;
        let used = 0;
        for (const mesh of puffs) {
            if (mesh.userData.life > 0) continue;
            mesh.visible = true;
            mesh.position.set(pos.x, 0.9, pos.z);
            mesh.userData.life = 1.15;
            mesh.userData.age = 0;
            mesh.userData.big = used === 0;
            mesh.userData.vel = new THREE.Vector3(
                (Math.random() - 0.5) * 7,
                mesh.userData.big ? 0.4 : 2.4 + Math.random() * 5,
                (Math.random() - 0.5) * 7
            );
            const hot = used < 4;
            mesh.material.color.setHex(mesh.userData.big ? 0xffe14a : (hot ? 0xff7a32 : 0xd5dde3));
            mesh.material.opacity = 1;
            mesh.scale.setScalar(mesh.userData.big ? 2 : 1);
            used += 1;
            if (used >= 16) break;
        }
    }
    let active = true;
    let idle = 0;
    let attract = false;
    let attractClock = 0;
    let attractIndex = 0;
    let blend = null;
    let showIds = false;
    const presetOrder = ['overzicht', 'detail', 'west', 'oost', 'zuid', 'spoor', 'boven'];

    function poke() {
        idle = 0;
        if (attract) {
            attract = false;
            hooks.onAttract?.(false);
        }
    }
    controls.addEventListener('start', poke);
    canvas.addEventListener('pointerdown', poke);
    canvas.addEventListener('wheel', poke, { passive: true });

    function resize() {
        const width = canvas.clientWidth || 1;
        const height = canvas.clientHeight || 1;
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        const halfH = 42;
        const halfW = halfH * (width / height);
        ortho.left = -halfW;
        ortho.right = halfW;
        ortho.top = halfH;
        ortho.bottom = -halfH;
        ortho.updateProjectionMatrix();
    }

    function applyPreset(name, animate) {
        const pose = poseFor(name, target);
        if (name === 'boven') {
            activeCamera = ortho;
            controls.object = ortho;
            ortho.up.set(0, 0, -1);
        } else if (activeCamera !== camera) {
            activeCamera = camera;
            controls.object = camera;
            camera.up.set(0, 1, 0);
        }
        if (!animate) {
            blend = null;
            activeCamera.position.copy(pose.pos);
            controls.target.copy(pose.target);
            controls.update();
            return;
        }
        blend = {
            pos: activeCamera.position.clone(),
            tgt: controls.target.clone(),
            toPos: pose.pos,
            toTgt: pose.target,
            t: 0
        };
    }

    function sync(sim) {
        if (!sim) return;
        for (const group of signalGroups) {
            const state = getTrafficLightState(group.userData.id);
            const green = state === 'green';
            group.userData.red.material.color.setHex(green ? 0x4a2024 : 0xff3b30);
            group.userData.green.material.color.setHex(green ? 0x39d353 : 0x1d3d28);
            group.userData.label.visible = showIds;
        }
        const closed = sim.crossingGateState === 'closed';
        for (const gate of gates) gate.userData.want = closed ? Math.PI / 2 : 0;

        const live = new Set();
        const pool = [];
        if (Array.isArray(sim.simCars)) pool.push(...sim.simCars);
        if (Array.isArray(sim.simBikes)) pool.push(...sim.simBikes);
        if (sim.train && sim.train.active) pool.push(sim.train);
        for (const sprite of pool) {
            if (!sprite || !sprite.active || sprite.simId == null) continue;
            live.add(sprite.simId);
            let group = vehicles.get(sprite.simId);
            if (!group) {
                group = makeActor(sprite.vehicleType, sprite.paint, toon);
                group.userData.ref = sprite;
                group.traverse(child => { child.userData.ref = sprite; });
                vehicles.set(sprite.simId, group);
                scene.add(group);
            }
            const pos = pxToWorld(sprite.x, sprite.y, 0);
            group.position.set(pos.x, 0, pos.z);
            if (sprite.vehicleType === 'train') {
                group.rotation.y = SCENE_YAW + ((sim.trainDirection || 1) > 0 ? 0 : Math.PI);
            } else {
                group.rotation.y = SCENE_YAW - sprite.rotation;
            }
            if (sprite.hasCollided && !boomed.has(sprite.simId)) {
                boomed.add(sprite.simId);
                burst(pos);
            }
        }
        for (const [id, group] of vehicles) {
            if (live.has(id)) continue;
            scene.remove(group);
            vehicles.delete(id);
        }
    }

    function pick(clientX, clientY) {
        const rect = canvas.getBoundingClientRect();
        const ndc = new THREE.Vector2(
            ((clientX - rect.left) / rect.width) * 2 - 1,
            -((clientY - rect.top) / rect.height) * 2 + 1
        );
        const ray = new THREE.Raycaster();
        ray.setFromCamera(ndc, activeCamera);
        const hits = ray.intersectObjects([...vehicles.values()], true);
        const hit = hits.find(entry => entry.object.userData && entry.object.userData.ref);
        if (!hit) return null;
        return { vehicle: hit.object.userData.ref, label: describeVehicle(hit.object.userData.ref) };
    }

    let last = performance.now();
    let fpsFrames = 0;
    let fpsTime = 0;
    function frame(now) {
        requestAnimationFrame(frame);
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        if (!active) return;
        fpsFrames += 1;
        fpsTime += dt;
        if (fpsTime >= 1) {
            canvas.dataset.fps = String(Math.round(fpsFrames / fpsTime));
            fpsFrames = 0;
            fpsTime = 0;
        }
        for (const gate of gates) {
            gate.rotation.x = THREE.MathUtils.damp(gate.rotation.x, gate.userData.want, 8, dt);
        }
        if (blend) {
            blend.t = Math.min(1, blend.t + dt / 1.6);
            const k = blend.t * blend.t * (3 - 2 * blend.t);
            activeCamera.position.lerpVectors(blend.pos, blend.toPos, k);
            controls.target.lerpVectors(blend.tgt, blend.toTgt, k);
            if (blend.t >= 1) blend = null;
        }
        controls.update();
        activeCamera.position.sub(shakeOffset);
        shakeOffset.set(0, 0, 0);
        if (shake > 0) {
            const kick = shake / 0.4;
            shakeOffset.set(
                (Math.random() - 0.5) * 0.45 * kick,
                (Math.random() - 0.5) * 0.2 * kick,
                (Math.random() - 0.5) * 0.45 * kick
            );
            activeCamera.position.add(shakeOffset);
            shake = Math.max(0, shake - dt);
        }
        for (const mesh of puffs) {
            if (mesh.userData.life <= 0) continue;
            mesh.userData.age += dt;
            const t = mesh.userData.age / mesh.userData.life;
            if (t >= 1) {
                mesh.userData.life = 0;
                mesh.visible = false;
                continue;
            }
            mesh.position.addScaledVector(mesh.userData.vel, dt);
            mesh.userData.vel.y -= mesh.userData.big ? 0 : 6 * dt;
            const grow = 1 + t * 1.8;
            if (mesh.userData.big) mesh.scale.set(8 * grow, 0.5, 8 * grow);
            else mesh.scale.setScalar((mesh.material.color.getHex() === 0xff7a32 ? 2.2 : 1.4) * grow);
            mesh.material.opacity = Math.max(0, 1 - t);
            if (mesh.userData.big) {
                canvas.dataset.puff = `${puffs.filter(entry => entry.userData.life > 0).length} ${mesh.position.x.toFixed(1)} ${mesh.position.z.toFixed(1)}`;
            }
        }
        idle += dt;
        if (!attract && idle > 20) {
            attract = true;
            attractClock = 0;
            hooks.onAttract?.(true);
        }
        if (attract && !blend) {
            attractClock += dt;
            if (attractClock > 8) {
                attractClock = 0;
                attractIndex = (attractIndex + 1) % presetOrder.length;
                applyPreset(presetOrder[attractIndex], true);
            }
        }
        renderer.render(scene, activeCamera);
    }

    resize();
    applyPreset('overzicht', false);
    requestAnimationFrame(frame);

    return {
        resize,
        sync,
        pick,
        poke,
        setActive(on) { active = on; if (on) resize(); },
        goPreset(name) { poke(); applyPreset(name, false); },
        setShowIds(on) { showIds = on; },
        presetNames: presetOrder
    };
}

function createBatch(toon, outlineMat) {
    const buckets = new Map();
    const outlines = [];
    return {
        add(geometry, color, matrix, outlined = false) {
            const piece = geometry.clone();
            piece.applyMatrix4(matrix);
            if (!buckets.has(color)) buckets.set(color, []);
            buckets.get(color).push(piece);
            if (outlined) {
                const shell = geometry.clone();
                shell.scale(1.045, 1.045, 1.045);
                shell.applyMatrix4(matrix);
                outlines.push(shell);
            }
        },
        flush(scene) {
            for (const [color, parts] of buckets) {
                const merged = mergeGeometries(parts, false);
                if (!merged) continue;
                scene.add(new THREE.Mesh(merged, toon(color)));
                parts.forEach(part => part.dispose());
            }
            if (outlines.length) {
                const merged = mergeGeometries(outlines, false);
                if (merged) scene.add(new THREE.Mesh(merged, outlineMat));
                outlines.forEach(part => part.dispose());
            }
        }
    };
}

function matAt(px, py, y, sx, sy, sz, rotY = 0) {
    const pos = pxToWorld(px, py, y);
    const matrix = new THREE.Matrix4();
        const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, SCENE_YAW + rotY, 0));
    matrix.compose(new THREE.Vector3(pos.x, y, pos.z), quat, new THREE.Vector3(sx, sy, sz));
    return matrix;
}

function addPxBox(batch, color, px, py, wPx, dPx, h, yCenter, outlined = false) {
    batch.add(UNIT, color, matAt(px, py, yCenter, wPx * M_PER_PX, h, dPx * M_PER_PX), outlined);
}

function addDashes(batch, x, y, x2, y2, step, length) {
    const dx = x2 - x;
    const dy = y2 - y;
    const span = Math.hypot(dx, dy) || 1;
    const count = Math.floor(span / step);
    for (let i = 0; i < count; i += 1) {
        const t = (i + 0.5) / count;
        addPxBox(batch, 0xf4f7fb, x + dx * t, y + dy * t, dx === 0 ? 3 : length, dy === 0 ? 3 : length, 0.04, 0.17, false);
    }
}

function addZebraX(batch, x0, y, lengthY, count) {
    for (let i = 0; i < count; i += 1) {
        addPxBox(batch, 0xf7f7f2, x0 + i * 18, y, 9, lengthY, 0.04, 0.19, false);
    }
}

function addZebraY(batch, x, y0, lengthX, count) {
    for (let i = 0; i < count; i += 1) {
        addPxBox(batch, 0xf7f7f2, x, y0 + i * 18, lengthX, 9, 0.04, 0.19, false);
    }
}

function addArrow(batch, px, py, rotY) {
    batch.add(ARROW, 0xf7f7f2, matAt(px, py, 0.22, 3.6, 0.05, 1.7, rotY), false);
}

function buildWorld(batch) {
    addPxBox(batch, 0x63c453, 800, 800, 2200, 2200, 0.2, -0.1, false);
    addPxBox(batch, 0x3e4654, 800, (horizontalRoadTop + horizontalRoadBottom) / 2, WORLD, horizontalRoadHeight, 0.12, 0.06, false);
    addPxBox(batch, 0x3e4654, southArmLeft + southArmWidth / 2, (horizontalRoadBottom + WORLD) / 2, southArmWidth, WORLD - horizontalRoadBottom, 0.12, 0.06, false);
    addPxBox(batch, 0xe85d4c, 800, bikePathTopY + bikePathHeight / 2, WORLD, bikePathHeight, 0.08, 0.12, false);
    addPxBox(batch, 0xe85d4c, 800, bikePathBottomY + bikePathHeight / 2, WORLD, bikePathHeight, 0.08, 0.12, false);
    const leftBikeX = southArmLeft - bikePathHeight / 2;
    const rightBikeX = southArmLeft + southArmWidth + bikePathHeight / 2;
    addPxBox(batch, 0xe85d4c, leftBikeX, (bikePathBottomY + WORLD) / 2, bikePathHeight, WORLD - bikePathBottomY, 0.08, 0.12, false);
    addPxBox(batch, 0xe85d4c, rightBikeX, (bikePathBottomY + WORLD) / 2, bikePathHeight, WORLD - bikePathBottomY, 0.08, 0.12, false);

    addDashes(batch, 180, horizontalRoadTop + laneWidth, 1500, horizontalRoadTop + laneWidth, 46, 22);
    addDashes(batch, 180, horizontalRoadTop + laneWidth * 2, 1500, horizontalRoadTop + laneWidth * 2, 46, 22);
    addDashes(batch, southArmLeft + laneWidth, 860, southArmLeft + laneWidth, 1500, 46, 22);
    addDashes(batch, southArmLeft + laneWidth * 2, 860, southArmLeft + laneWidth * 2, 1500, 46, 22);
    addPxBox(batch, 0xf4f7fb, westStopLineX, 600, 8, laneWidth * 2.2, 0.05, 0.18, false);
    addPxBox(batch, 0xf4f7fb, eastStopLineX, 560, 8, laneWidth * 2.2, 0.05, 0.18, false);
    addPxBox(batch, 0xf4f7fb, southArmLeft + southArmWidth / 2, southArmTop, southArmWidth, 8, 0.05, 0.18, false);
    addZebraX(batch, 500, 600, 210, 8);
    addZebraX(batch, 900, 560, 200, 8);
    addZebraY(batch, southArmLeft + southArmWidth / 2, 900, 200, 7);
    addArrow(batch, 280, 680, 0);
    addArrow(batch, 760, 680, 0);
    addArrow(batch, 1240, 680, 0);
    addArrow(batch, 300, 520, Math.PI);
    addArrow(batch, 780, 520, Math.PI);
    addArrow(batch, 1280, 520, Math.PI);
    addArrow(batch, 300, 600, Math.PI);
    addArrow(batch, 1180, 600, Math.PI);
    addArrow(batch, 720, 1120, Math.PI / 2);
    addArrow(batch, 800, 1240, Math.PI / 2);
    addArrow(batch, 880, 1120, Math.PI / 2);

    addPxBox(batch, 0x1d6f99, 1200, 180, 1500, 460, 0.12, -0.02, false);
    addPxBox(batch, 0x174f72, 980, 80, 900, 180, 0.1, -0.04, false);
    addPxBox(batch, 0xd9c7a2, 1150, 400, 1100, 16, 0.2, 0.12, false);
    addPxBox(batch, 0x8d97a1, trackX, 210, 78, 360, 0.16, 0.1, false);
    addPxBox(batch, 0xc5ced6, trackX - 28, 210, 6, 340, 0.55, 0.4, false);
    addPxBox(batch, 0xc5ced6, trackX + 28, 210, 6, 340, 0.55, 0.4, false);
    addPxBox(batch, 0x5d6b78, trackX, 80, 24, 24, 1.4, 0.4, false);
    addPxBox(batch, 0x5d6b78, trackX, 280, 24, 24, 1.4, 0.4, false);

    addPxBox(batch, 0x2b3038, trackX - 9, WORLD / 2, 3.5, WORLD, 0.1, 0.16, false);
    addPxBox(batch, 0x2b3038, trackX + 9, WORLD / 2, 3.5, WORLD, 0.1, 0.16, false);
    for (let py = 16; py < WORLD; py += 36) {
        addPxBox(batch, 0x6d5844, trackX, py, 32, 8, 0.08, 0.13, false);
    }

    const walls = [0xd06a45, 0xe09a62, 0xc4533c, 0xd9846a];
    const roofs = [0x8d3b4a, 0x314e86, 0x2f6d4f, 0x6b3f2a];
    const houses = [
        [90, 980, 150, 130, 5],
        [250, 1120, 170, 140, 6.2],
        [120, 1300, 140, 120, 4.5],
        [300, 1460, 160, 130, 5.4],
        [420, 1000, 110, 100, 4],
        [1180, 980, 150, 120, 5.4],
        [1560, 900, 140, 120, 4.8],
        [1080, 1320, 150, 130, 5.2],
        [1280, 1460, 160, 120, 4.6],
        [1540, 1360, 150, 130, 5.6]
    ];
    houses.forEach((house, index) => {
        const [px, py, w, d, h] = house;
        addPxBox(batch, walls[index % walls.length], px, py, w, d, h, h / 2, true);
        batch.add(CONE, roofs[index % roofs.length], matAt(px, py, h + 1.3, (w + 16) * M_PER_PX, 2.6, (d + 16) * M_PER_PX), true);
        addPxBox(batch, 0x16324f, px, py - d / 2, w * 0.28, 6, 1.1, h * 0.62, false);
        addPxBox(batch, 0x16324f, px + w * 0.22, py - d / 2, w * 0.18, 6, 1.1, h * 0.62, false);
    });

    addPxBox(batch, 0xd7b07a, 250, 220, 200, 120, 6.4, 3.2, true);
    batch.add(CONE, 0x7c2f3b, matAt(250, 220, 6.4 + 1.5, 230 * M_PER_PX, 2.8, 150 * M_PER_PX), true);
    addPxBox(batch, 0xf4efe4, 1420, 1080, 220, 160, 7.5, 3.75, true);
    batch.add(CYL, 0x243140, matAt(1510, 1040, 8, 7.2, 16, 7.2), true);
    batch.add(SPHERE, 0x9fd0e8, matAt(1510, 1040, 16.4, 8.2, 5.2, 8.2), true);
    addPxBox(batch, 0x1b2836, 1420, 1008, 70, 8, 3.2, 4.2, false);

    const trees = [
        [70, 80], [70, 420], [200, 80], [360, 80], [480, 300],
        [40, 860], [480, 860], [40, 1560], [400, 1560],
        [980, 860], [1560, 860], [1560, 1320], [1680, 980],
        [1680, 40]
    ];
    trees.forEach((tree, index) => {
        const [px, py] = tree;
        const canopy = index % 2 === 0 ? 0x2f9e44 : 0x3cba5a;
        addPxBox(batch, 0x8d5a32, px, py, 14, 14, 1.6, 0.8, true);
        batch.add(SPHERE, canopy, matAt(px, py, 2.5, 2.4, 2.2, 2.4), true);
        batch.add(SPHERE, 0x227a38, matAt(px + 8, py + 6, 3.1, 1.5, 1.4, 1.5), true);
    });
}

function buildSignal(spec, toon, outlineMat, scene) {
    const shift = sideShift(spec.face);
    const base = pxToWorld(spec.x + shift.x, spec.y + shift.y, 0);
    const group = new THREE.Group();
    group.position.set(base.x, 0, base.z);
    group.rotation.y = faceRotation(spec.face) + SCENE_YAW;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3.1, 8), toon(0x2c333d));
    pole.position.y = 1.55;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.95, 0.42), toon(0x222831));
    head.position.set(0.02, 3.15, 0);
    const red = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
    red.position.set(0.18, 3.38, 0);
    const green = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshBasicMaterial({ color: 0x1d3d28 }));
    green.position.set(0.18, 2.95, 0);
    const shell = new THREE.Mesh(head.geometry, outlineMat);
    shell.position.copy(head.position);
    shell.scale.setScalar(1.08);
    const label = makeLabel(spec.id);
    label.position.set(0, 3.8, 0);
    label.visible = false;
    group.add(pole, head, shell, red, green, label);
    group.userData = { id: spec.id, red, green, label };
    scene.add(group);
    return group;
}

function makeLabel(text) {
    const board = document.createElement('canvas');
    board.width = 128;
    board.height = 64;
    const ctx = board.getContext('2d');
    ctx.fillStyle = 'rgba(20, 24, 32, 0.8)';
    ctx.fillRect(8, 8, 112, 48);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 32px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 64, 32);
    const map = new THREE.CanvasTexture(board);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true }));
    sprite.scale.set(1.5, 0.75, 1);
    return sprite;
}

function buildGates(toon, scene) {
    const anchors = [trackX - laneWidth * 0.9, trackX + laneWidth * 0.9];
    return anchors.map(px => {
        const pos = pxToWorld(px, horizontalRoadTop + 8, 0);
        const group = new THREE.Group();
        group.position.set(pos.x, 0, pos.z);
        group.rotation.y = SCENE_YAW;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 2.6, 8), toon(0xf0f3f4));
        pole.position.y = 1.3;
        const pivot = new THREE.Group();
        pivot.position.y = 2.45;
        const arm = new THREE.BoxGeometry(0.28, 10.5, 0.36);
        arm.translate(0, 5.25, 0);
        const bar = new THREE.Mesh(arm, toon(0xe74c3c));
        const stripeGeo = new THREE.BoxGeometry(0.32, 1.15, 0.4);
        for (let i = 0; i < 4; i += 1) {
            const stripe = new THREE.Mesh(stripeGeo, toon(0xf7f7f2));
            stripe.position.y = 1.2 + i * 2.2;
            bar.add(stripe);
        }
        pivot.add(bar);
        group.add(pole, pivot);
        pivot.userData.want = 0;
        scene.add(group);
        return pivot;
    });
}

function makeCar(paint, toon) {
    const group = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.55, 1.15), toon(paint || 0xc0392b));
    body.position.y = 0.48;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.48, 1.0), toon(0xb9e6ff));
    cabin.position.set(-0.15, 0.9, 0);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.7), toon(0xfff2a8));
    nose.position.set(1.16, 0.48, 0);
    group.add(body, cabin, nose);
    for (const [x, z] of [[0.7, 0.52], [0.7, -0.52], [-0.7, 0.52], [-0.7, -0.52]]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.16, 8), toon(0x22262e));
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(x, 0.2, z);
        group.add(wheel);
    }
    return group;
}

function makeVan(paint, toon) {
    const group = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.15, 1.25), toon(paint || 0xd5d8dc));
    body.position.y = 0.78;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.42, 1.1), toon(0xb9e6ff));
    glass.position.set(0.85, 1.05, 0);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.8), toon(0xfff2a8));
    nose.position.set(1.38, 0.5, 0);
    group.add(body, glass, nose);
    addWheels(group, toon, [[0.9, 0.58], [0.9, -0.58], [-0.9, 0.58], [-0.9, -0.58]]);
    return group;
}

function makeTruck(toon) {
    const group = new THREE.Group();
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.15, 1.3), toon(0x34495e));
    cab.position.set(1.15, 0.85, 0);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.4, 1.15), toon(0xb9e6ff));
    glass.position.set(1.55, 1.05, 0);
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.85, 1.35), toon(0xc0392b));
    bed.position.set(-0.85, 0.85, 0);
    group.add(cab, glass, bed);
    addWheels(group, toon, [[1.15, 0.62], [1.15, -0.62], [-0.4, 0.62], [-0.4, -0.62], [-1.5, 0.62], [-1.5, -0.62]]);
    return group;
}

function makeBus(toon) {
    const group = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(5.4, 1.35, 1.4), toon(0xf4d03f));
    body.position.y = 0.95;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.16, 1.45), toon(0x1a5276));
    stripe.position.y = 0.7;
    group.add(body, stripe);
    for (let i = -3; i <= 3; i += 1) {
        const windowMesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.08), toon(0x16324f));
        windowMesh.position.set(i * 0.62, 1.15, 0.7);
        group.add(windowMesh);
    }
    addWheels(group, toon, [[1.7, 0.68], [1.7, -0.68], [-1.7, 0.68], [-1.7, -0.68]]);
    return group;
}

function addWheels(group, toon, spots) {
    for (const [x, z] of spots) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.16, 8), toon(0x22262e));
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(x, 0.22, z);
        group.add(wheel);
    }
}

function makeBike(paint, toon) {
    const group = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 0.18), toon(paint || 0x1abc9c));
    frame.position.y = 0.48;
    const rider = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), toon(0xf3c7a1));
    rider.position.set(-0.05, 0.82, 0);
    group.add(frame, rider);
    for (const x of [-0.48, 0.48]) {
        const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.05, 6, 10), toon(0x2c333d));
        wheel.position.set(x, 0.26, 0);
        group.add(wheel);
    }
    return group;
}

function makeCargo(paint, toon) {
    const group = makeBike(paint, toon);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.38, 0.42), toon(0xf5e6c8));
    box.position.set(0.42, 0.62, 0);
    group.add(box);
    return group;
}

function makeScooter(paint, toon) {
    const group = new THREE.Group();
    const deck = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.08, 0.22), toon(paint || 0x95a5a6));
    deck.position.set(0, 0.28, 0);
    const stem = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.45, 0.08), toon(0x2c333d));
    stem.position.set(0.42, 0.5, 0);
    const rider = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), toon(0xf3c7a1));
    rider.position.set(0.05, 0.7, 0);
    group.add(deck, stem, rider);
    for (const x of [-0.4, 0.46]) {
        const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.04, 6, 8), toon(0x2c333d));
        wheel.position.set(x, 0.16, 0);
        group.add(wheel);
    }
    return group;
}

function makeActor(kind, paint, toon) {
    if (kind === 'train') return makeTrain(toon);
    if (kind === 'bike') return makeBike(paint, toon);
    if (kind === 'cargo') return makeCargo(paint, toon);
    if (kind === 'scooter') return makeScooter(paint, toon);
    if (kind === 'bus') return makeBus(toon);
    if (kind === 'truck') return makeTruck(toon);
    if (kind === 'van') return makeVan(paint, toon);
    return makeCar(paint, toon);
}

function makeTrain(toon) {
    const group = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.05, 11), toon(0xf5f6fa));
    body.position.set(0, 0.62, 0);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.85, 1.4), toon(0x4aa3df));
    nose.position.set(0, 0.68, 6.0);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.18, 10.2), toon(0xe74c3c));
    stripe.position.y = 0.82;
    group.add(body, nose, stripe);
    for (let i = -4; i <= 3; i += 1) {
        const windowMesh = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.7), toon(0x16324f));
        windowMesh.position.set(0.68, 0.75, i * 1.15);
        group.add(windowMesh);
    }
    return group;
}

function poseFor(name, junctionTarget) {
    const look = junctionTarget.clone();
    if (name === 'detail') {
        const focus = pxToWorld(760, 620, 1.2);
        const eye = pxToWorld(980, 860, 16);
        return { pos: new THREE.Vector3(eye.x, 16, eye.z), target: new THREE.Vector3(focus.x, 1.2, focus.z) };
    }
    if (name === 'west') {
        const p = pxToWorld(220, 560, 12);
        return { pos: new THREE.Vector3(p.x, 12, p.z), target: look };
    }
    if (name === 'oost') {
        const p = pxToWorld(1380, 620, 11);
        return { pos: new THREE.Vector3(p.x, 11, p.z), target: look };
    }
    if (name === 'zuid') {
        const p = pxToWorld(860, 1280, 14);
        return { pos: new THREE.Vector3(p.x, 14, p.z), target: look };
    }
    if (name === 'spoor') {
        const p = pxToWorld(trackX - 180, 520, 8);
        return { pos: new THREE.Vector3(p.x, 8, p.z), target: pxToWorld(trackX, 640, 1) };
    }
    if (name === 'boven') {
        return { pos: new THREE.Vector3(look.x, 70, look.z), target: new THREE.Vector3(look.x, 0, look.z) };
    }
    const overview = pxToWorld(1280, 1180, 34);
    return { pos: new THREE.Vector3(overview.x, 34, overview.z), target: look };
}
