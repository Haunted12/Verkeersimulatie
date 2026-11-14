import Phaser from 'phaser';
import {
    laneWidth,
    horizontalRoadTop,
    horizontalRoadHeight,
    horizontalRoadBottom,
    southArmWidth,
    southArmLeft,
    southArmTop,
    bikePathHeight,
    bikePathTopY,
    bikePathBottomY,
    westStopLineX,
    eastStopLineX
} from './geometry.js';
import {
    backendGetUrl,
    POLL_MS,
    postToBackends,
    vehicleWaitingPayload,
    trainApproachPayload
} from './protocol.js';

const enableExplosions = true;
const CAR_PAINTS = [0xc0392b, 0x2980b9, 0xf1c40f, 0x16a085, 0x8e44ad, 0xe67e22];
const BIKE_PAINTS = [0x1abc9c, 0xe74c3c, 0x2980b9, 0xf39c12, 0x8e44ad, 0x27ae60];

function isBikeClass(type) {
    return type === 'bike' || type === 'scooter' || type === 'cargo';
}

function pickKind(routeType) {
    const roll = Math.random();
    if (routeType === 'bike') {
        if (roll < 0.38) return 'scooter';
        if (roll < 0.58) return 'cargo';
        return 'bike';
    }
    if (roll < 0.16) return 'bus';
    if (roll < 0.30) return 'truck';
    if (roll < 0.46) return 'van';
    return 'car';
}

let deathListener = () => {};
let pollListener = () => {};
let hoverListener = () => {};
let frameListener = () => {};
let hoverEnabled = false;
let simSeq = 1;
let activeScene = null;
let renderEnabled = true;
let originalRender = null;

export function setDeathListener(fn) { deathListener = fn; }
export function setPollListener(fn) { pollListener = fn; }
export function setHoverListener(fn) { hoverListener = fn; }
export function setFrameListener(fn) { frameListener = fn; }
export function setHoverEnabled(on) { hoverEnabled = on; }
export function getActiveScene() { return activeScene; }
export function getDeathCount() { return deathCount; }

export function describeVehicle(vehicle) {
    if (!vehicle) return '';
    const occupants = Number(vehicle.occupants) || 0;
    const labels = {
        bike: ['Fiets', 'fietser', 'fietsers'],
        cargo: ['Bakfiets', 'fietser', 'fietsers'],
        scooter: ['Scooter', 'rijder', 'rijders'],
        bus: ['Bus', 'reiziger', 'reizigers'],
        truck: ['Vrachtwagen', 'inzittende', 'inzittenden'],
        van: ['Bestelbus', 'inzittende', 'inzittenden'],
        train: ['Trein', 'reiziger', 'reizigers']
    };
    const label = labels[vehicle.vehicleType] || ['Auto', 'inzittende', 'inzittenden'];
    const noun = occupants === 1 ? label[1] : label[2];
    return `${label[0]} · ${occupants} ${noun}`;
}

function rollOccupants(type) {
    if (type === 'bike' || type === 'cargo') return Math.random() < 0.15 ? 2 : 1;
    if (type === 'scooter') return Math.random() < 0.25 ? 2 : 1;
    if (type === 'truck') return Math.random() < 0.35 ? 2 : 1;
    if (type === 'van') return 1 + Math.floor(Math.random() * 3);
    if (type === 'bus') return 5 + Math.floor(Math.random() * 56);
    if (type === 'train') return 20 + Math.floor(Math.random() * 181);
    return 1 + Math.floor(Math.random() * 5);
}

function pairKey(a, b) {
    const ia = a.simId ?? 0;
    const ib = b.simId ?? 0;
    return ia < ib ? ia + '|' + ib : ib + '|' + ia;
}

function scorePair(scene, a, b) {
    if (!scene.scoredPairs) scene.scoredPairs = new Set();
    const key = pairKey(a, b);
    if (scene.scoredPairs.has(key)) return;
    scene.scoredPairs.add(key);
    const occA = Number(a.occupants) || 0;
    const occB = Number(b.occupants) || 0;
    incrementDeathCount(scene, occA + occB);
    console.log('[BOTSING]', a.vehicleType || 'voertuig', occA, '+', b.vehicleType || 'voertuig', occB);
}

function spawnExplosion(scene, x, y) {
    if (!enableExplosions || !scene) {
        return;
    }

    const explosion = scene.add.sprite(x, y, 'explosion');
    explosion.setScale(0.25);
    explosion.setDepth(1000);
    scene.time.delayedCall(2000, () => explosion.destroy());
}

function retireVehicle(scene, vehicle, list) {
    scene.time.delayedCall(900, () => {
        if (!vehicle || !vehicle.active) return;
        const index = list.indexOf(vehicle);
        if (index >= 0) list.splice(index, 1);
        vehicle.destroy();
    });
}

const config = {
    type: Phaser.AUTO,
    parent: 'phaser-root',
    width: 1600,
    height: 1600,
    backgroundColor: '#4c7a34',
    scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH,
        width: 1600,
        height: 1600
    },
    physics: {
        default: 'arcade',
        arcade: {
            debug: false
        }
    },
    scene: {
        preload,
        create,
        update
    }
};

export function setSimulationRendering(enabled) {
    renderEnabled = enabled;
    const game = activeScene && activeScene.game;
    const renderer = game && game.renderer;
    if (!renderer || typeof renderer.render !== 'function') return;
    if (!originalRender) originalRender = renderer.render.bind(renderer);
    renderer.render = enabled ? originalRender : function skipRender() {};
}

export function createGame(parent) {
    if (parent) config.parent = parent;
    return new Phaser.Game(config);
}

let cars = [];
let carsGroup;
let bikes = [];
let bikesGroup;
let trafficLightStates = new Map();
let stopZoneVisuals = new Map();
let knownTrafficZones = new Set();
let deathCount = 0;
let deathCountText;

function incrementDeathCount(scene, amount = 1) {
    deathCount += amount;
    if (deathCountText) {
        deathCountText.setText(`Deaths: ${deathCount}`);
    }
    deathListener(deathCount);
}

function setCrossingLinesState(scene, state) {
    if (!Array.isArray(scene.crossingLines)) {
        return;
    }

    const normalizedState = state === 'closing' || state === 'closed' ? 'closed' : 'open';
    scene.crossingGateState = normalizedState;
    const lineColor = normalizedState === 'closed' ? 0xe74c3c : 0x2ecc71;
    scene.crossingLines.forEach(line => line.setFillStyle(lineColor, 1));
}

function scheduleTrainApproach(scene, payload) {
    if (!payload || !payload.id || !payload.expectedArrival) {
        return;
    }

    const targetTime = Date.parse(payload.expectedArrival);
    if (!Number.isFinite(targetTime)) {
        return;
    }

    if (!scene.lastTrainApproachById) {
        scene.lastTrainApproachById = new Map();
    }

    const lastHandledAt = scene.lastTrainApproachById.get(payload.id);
    if (Number.isFinite(lastHandledAt) && targetTime <= lastHandledAt) {
        return;
    }
    scene.lastTrainApproachById.set(payload.id, targetTime);

    if (!scene.trainApproachTimers) {
        scene.trainApproachTimers = new Map();
    }

    const existingTimer = scene.trainApproachTimers.get(payload.id);
    if (existingTimer) {
        existingTimer.remove(false);
        scene.trainApproachTimers.delete(payload.id);
    }

    const delayMs = Math.max(0, targetTime - Date.now());
    console.log('[TREIN] Aankomst ingepland', {
        id: payload.id,
        expectedArrival: payload.expectedArrival,
        delayMs
    });
    const timer = scene.time.delayedCall(delayMs, () => {
        scene.trainApproachTimers.delete(payload.id);
        if (!scene.train && canSpawnTrain(scene)) {
            spawnTrain(scene, 1);
        }
    });
    scene.trainApproachTimers.set(payload.id, timer);
}

function canSpawnTrain(scene) {
    const lastSpawnAt = scene.lastTrainSpawnAt || 0;
    return Date.now() - lastSpawnAt >= scene.trainSpawnCooldownMs;
}

function spawnTrain(scene, direction) {
    const spawnOffset = 20;
    const startY = direction > 0
        ? scene.trainMinY - spawnOffset
        : scene.trainMaxY + spawnOffset;
    const train = scene.physics.add.sprite(scene.trainTrackX, startY, 'train');
    train.setScale(0.1);
    train.hasCollided = false;
    train.body.setAllowGravity(false);
    train.body.setImmovable(true);
    train.setVelocityY(scene.trainSpeed * direction);
    train.setCollideWorldBounds(false);
    train.simId = simSeq++;
    train.occupants = rollOccupants('train');
    train.vehicleType = 'train';
    train.paint = 0xf5f6fa;
    scene.train = train;
    scene.trainDirection = direction;
    scene.lastTrainSpawnAt = Date.now();
    console.log('[TREIN] Spawned', {
        direction,
        startY
    });
}

export function getTrafficLightState(zoneId) {
    return trafficLightStates.get(zoneId) || 'red';
}

function applyTrafficLightState(zoneId, state, scene) {
    const normalizedState = state === 'green' ? 'green' : 'red';

    if (knownTrafficZones.size > 0 && !knownTrafficZones.has(zoneId)) {
        console.warn('[STOPLICHT] Onbekende zone-id ontvangen:', zoneId, state);
    }

    const previousState = getTrafficLightState(zoneId);
    trafficLightStates.set(zoneId, normalizedState);
    if (scene.lightText && zoneId === '8.1') {
        scene.lightText.setText(`Licht: ${normalizedState}`);
    }
    if (normalizedState === 'red' && previousState !== 'red') {
        cars.forEach(car => {
            car.sentZones = car.sentZones.filter(z => z !== zoneId);
            if (car.stoppedAtZone === zoneId) {
                car.stoppedAtZone = null;
            }
        });
    }

    const stopZoneVisual = stopZoneVisuals.get(zoneId);
    if (stopZoneVisual) {
        stopZoneVisual.setFillStyle(normalizedState === 'green' ? 0x2ecc71 : 0xe74c3c, 0.75);
    }
}

async function syncTrafficLightStates(scene) {
    try {
        const response = await fetch(backendGetUrl, {
            method: 'GET'
        });

        if (!response.ok) {
            pollListener(false);
            return;
        }

        const data = await response.json();
        pollListener(true);
        const trafficLightStates = data.trafficLightStates || {};
        const crossingGateStates = data.crossingGateStates || {};
        const trainApproachStates = data.trainApproachStates || {};

        Object.entries(trafficLightStates).forEach(([zoneId, state]) => {
            applyTrafficLightState(zoneId, state, scene);
        });

        Object.values(crossingGateStates).forEach(state => {
            setCrossingLinesState(scene, state);
        });

        Object.values(trainApproachStates).forEach(payload => {
            scheduleTrainApproach(scene, payload);
        });
    } catch (error) {
        pollListener(false);
        console.warn('Kon verkeerslichtstatus niet ophalen:', error);
    }
}

function preload() {
    this.load.image('car', 'assets/car.png');
    this.load.image('bike', 'assets/fiets.png');
    this.load.image('track', 'assets/track.png');
    this.load.image('train', 'assets/train.png');
    this.load.image('explosion', 'assets/explosion.png');
    this.load.json('routes', 'routes.json');
}

function create() {
    activeScene = this;
    this.scoredPairs = new Set();
    setSimulationRendering(renderEnabled);

    const g = this.add.graphics();

    // Gras
    g.fillStyle(0x4c7a34, 1);
    g.fillRect(0, 0, 1600, 1600);

    // Weg (T-kruispunt): horizontaal (3 rijstroken) + zuidarm (3 rijstroken)
    g.fillStyle(0x3a3a3a, 1);
    g.fillRect(0, horizontalRoadTop, 1600, horizontalRoadHeight);

    g.fillRect(southArmLeft, horizontalRoadBottom, southArmWidth, 1600 - horizontalRoadBottom);

    const drawDashedLine = (x1, y1, x2, y2, dashLength, gapLength) => {
        const dx = x2 - x1;
        const dy = y2 - y1;
        const totalLength = Math.hypot(dx, dy);
        if (totalLength === 0) return;

        const step = dashLength + gapLength;
        const dashDx = (dx / totalLength) * dashLength;
        const dashDy = (dy / totalLength) * dashLength;
        const stepDx = (dx / totalLength) * step;
        const stepDy = (dy / totalLength) * step;

        for (let i = 0, dist = 0; dist < totalLength; i += 1, dist += step) {
            const startX = x1 + stepDx * i;
            const startY = y1 + stepDy * i;
            const endX = startX + dashDx;
            const endY = startY + dashDy;
            g.beginPath();
            g.moveTo(startX, startY);
            g.lineTo(endX, endY);
            g.strokePath();
        }
    };

    const bikePathColor = 0xc0392b;
    const bikePathCrossingColor = 0xe57373;

    // Fietspaden west->oost boven en onder de hoofdweg.
    g.fillStyle(bikePathColor, 0.95);
    g.fillRect(0, bikePathTopY, 1600, bikePathHeight);
    g.fillRect(0, bikePathBottomY, 1600, bikePathHeight);

    // Lichtere/doorzichtige kruising op het grijze wegdek van de zuidarm.
    g.fillStyle(bikePathCrossingColor, 0.45);
    g.fillRect(southArmLeft, bikePathBottomY, southArmWidth, bikePathHeight);

    g.lineStyle(3, 0xffffff, 0.9);
    drawDashedLine(southArmLeft, bikePathBottomY + 2, southArmLeft + southArmWidth, bikePathBottomY + 2, 16, 10);
    drawDashedLine(southArmLeft, bikePathBottomY + bikePathHeight - 2, southArmLeft + southArmWidth, bikePathBottomY + bikePathHeight - 2, 16, 10);

    const verticalBikePathWidth = bikePathHeight;
    const verticalBikePathTop = bikePathBottomY;
    const verticalBikePathHeight = 1600 - verticalBikePathTop;
    const leftVerticalBikePathX = southArmLeft - verticalBikePathWidth;
    const rightVerticalBikePathX = southArmLeft + southArmWidth;

    // Verticale fietspaden langs beide kanten van de zuidarm.
    g.fillStyle(bikePathColor, 0.95);
    g.fillRect(leftVerticalBikePathX, verticalBikePathTop, verticalBikePathWidth, verticalBikePathHeight);
    g.fillRect(rightVerticalBikePathX, verticalBikePathTop, verticalBikePathWidth, verticalBikePathHeight);

    // Verdrijvingsvlak op westzijde: maak van 3 rijstroken effectief 2
    const hatchLeft = 0;
    const hatchRight = westStopLineX - 40;
    const hatchHeight = Math.round(laneWidth * 0.6);
    const hatchTop = horizontalRoadTop + laneWidth + (laneWidth - hatchHeight) / 2;
    g.fillStyle(0x2f2f2f, 1);
    g.fillRect(hatchLeft, hatchTop, hatchRight - hatchLeft, hatchHeight);
    g.lineStyle(3, 0xffffff, 0.6);
    const hatchLineLength = Math.round(hatchHeight * 1.6);
    for (let x = hatchLeft - hatchLineLength; x < hatchRight; x += 24) {
        g.beginPath();
        g.moveTo(x, hatchTop + hatchHeight);
        g.lineTo(x + hatchLineLength, hatchTop);
        g.strokePath();
    }

    // Stopstreep westzijde
    g.lineStyle(6, 0xffffff, 1);
    g.beginPath();
    g.moveTo(westStopLineX, horizontalRoadTop + laneWidth);
    g.lineTo(westStopLineX, horizontalRoadBottom);
    g.strokePath();

    // Stopstreep fietspad onder (bij stopzone 24.1)
    g.lineStyle(4, 0xffffff, 1);
    g.beginPath();
    g.moveTo(westStopLineX, bikePathBottomY);
    g.lineTo(westStopLineX, bikePathBottomY + bikePathHeight);
    g.strokePath();

    // Middenstreep tussen rijrichtingen op de hoofdweg
    const centerLineY = horizontalRoadTop + laneWidth * 2;
    g.lineStyle(4, 0xffffff, 1);
    g.beginPath();
    g.moveTo(0, centerLineY);
    g.lineTo(1600, centerLineY);
    g.strokePath();

    // Rijstrookscheiding west solid, oost deels solid en deels onderbroken
    const dividerY = horizontalRoadTop + laneWidth;
    g.beginPath();
    g.moveTo(0, dividerY);
    g.lineTo(800, dividerY);
    g.strokePath();
    const eastSolidLength = laneWidth * 1.5;
    const eastSolidEnd = 800 + eastSolidLength;
    g.beginPath();
    g.moveTo(800, dividerY);
    g.lineTo(eastSolidEnd, dividerY);
    g.strokePath();
    drawDashedLine(eastSolidEnd, dividerY, 1600, dividerY, 30, 18);

    // Stopstreep oostzijde (alleen bovenste rijstrook, tot de doorgetrokken streep)
    g.lineStyle(6, 0xffffff, 1);
    g.beginPath();
    g.moveTo(eastStopLineX, horizontalRoadTop);
    g.lineTo(eastStopLineX, centerLineY);
    g.strokePath();

    // Rijstrookscheidingen op de zuidarm
    g.beginPath();
    g.moveTo(southArmLeft + laneWidth, southArmTop);
    g.lineTo(southArmLeft + laneWidth, 1600);
    g.strokePath();

    const southSolidLength = laneWidth * 1.5;
    const southSolidEnd = southArmTop + southSolidLength;
    g.beginPath();
    g.moveTo(southArmLeft + laneWidth * 2, southArmTop);
    g.lineTo(southArmLeft + laneWidth * 2, southSolidEnd);
    g.strokePath();
    drawDashedLine(southArmLeft + laneWidth * 2, southSolidEnd, southArmLeft + laneWidth * 2, 1600, 30, 18);

    // Stopstreep op de zuidarm
    g.lineStyle(6, 0xffffff, 1);
    g.beginPath();
    g.moveTo(southArmLeft, southArmTop - 2);
    g.lineTo(southArmLeft + southArmWidth, southArmTop - 2);
    g.strokePath();

    const trackSource = this.textures.get('track').getSourceImage();
    const trackHeight = (trackSource && trackSource.height) ? trackSource.height : 750;
    const trackX = southArmLeft - laneWidth * 1.2;
    const worldHeight = this.scale.height || 1600;
    for (let y = 0; y < worldHeight; y += trackHeight) {
        this.add.image(trackX, y, 'track').setOrigin(0.5, 0);
    }

    const trackSegmentCount = Math.ceil(worldHeight / trackHeight);
    const lastTrackTop = (trackSegmentCount - 1) * trackHeight;
    const lastTrackBottom = lastTrackTop + trackHeight;
    const trainOffset = 20;
    const trainY = Math.min(worldHeight - 40, lastTrackBottom + trainOffset);
    this.trainMinY = 80;
    this.trainMaxY = worldHeight - 80;
    this.trainTrackX = trackX;
    this.trainSpeed = 200;
    this.trainApproachTimers = new Map();
    this.lastTrainApproachById = new Map();
    this.crossingGateState = 'open';
    this.trainSpawnCooldownMs = 10000;
    this.lastTrainSpawnAt = 0;

    const crossingCenterY = horizontalRoadTop + horizontalRoadHeight / 2;
    const lineOffsetX = laneWidth * 0.9;
    const lineWidth = 6;
    const lineHeight = horizontalRoadHeight;
    const leftLine = this.add.rectangle(trackX - lineOffsetX, crossingCenterY, lineWidth, lineHeight, 0x2ecc71, 1);
    const rightLine = this.add.rectangle(trackX + lineOffsetX, crossingCenterY, lineWidth, lineHeight, 0x2ecc71, 1);
    this.crossingLines = [leftLine, rightLine];

    deathCount = 0;
    deathCountText = null;
    deathListener(deathCount);

    const trainIntervalMs = Math.max(1, 1) * 60 * 1000;
    this.time.addEvent({
        delay: trainIntervalMs,
        callback: () => {
            const roll = Math.random();
            if (roll > 1) {
                console.log('[TREIN] Geen aankomst deze cyclus', {
                    roll,
                    chance: 1
                });
                return;
            }
            const now = new Date();
            now.setSeconds(now.getSeconds() + 30);
            const expectedArrival = now.toISOString();
            const payload = trainApproachPayload(expectedArrival);
            postToBackends(payload);
            console.log('Trein-approach gepland:', payload);
        },
        loop: true
    });

    const routesData = this.cache.json.get('routes') || {};
    this.routes = Array.isArray(routesData.routes) ? routesData.routes : [];
    this.routeById = new Map(this.routes.map(route => [route.id, route]));
    const spawnConfigs = Array.isArray(routesData.spawns)
        ? routesData.spawns
        : Object.keys(routesData)
            .filter(key => key.startsWith('spawn') && key !== 'spawns')
            .map(key => routesData[key])
            .filter(Boolean);

    carsGroup = this.physics.add.group();
    bikesGroup = this.physics.add.group();

    const handleVehicleCollision = (vehicleA, vehicleB) => {
        if (!vehicleA || !vehicleB || vehicleA === vehicleB) {
            return;
        }
        if (vehicleA.hasCollided || vehicleB.hasCollided) {
            return;
        }
        vehicleA.hasCollided = true;
        vehicleB.hasCollided = true;
        vehicleA.setVelocity(0, 0);
        vehicleB.setVelocity(0, 0);
        spawnExplosion(this, (vehicleA.x + vehicleB.x) / 2, (vehicleA.y + vehicleB.y) / 2);
        scorePair(this, vehicleA, vehicleB);
        const listA = isBikeClass(vehicleA.vehicleType) ? bikes : cars;
        const listB = isBikeClass(vehicleB.vehicleType) ? bikes : cars;
        retireVehicle(this, vehicleA, listA);
        retireVehicle(this, vehicleB, listB);
    };

    const canProcessVehicleCollision = (vehicleA, vehicleB) => {
        if (!vehicleA || !vehicleB || vehicleA === vehicleB) {
            return false;
        }
        if (vehicleA.ignoreVehicleCollisions || vehicleB.ignoreVehicleCollisions) {
            return false;
        }
        return !vehicleA.hasCollided && !vehicleB.hasCollided;
    };

    this.physics.add.collider(carsGroup, carsGroup, handleVehicleCollision, canProcessVehicleCollision, this);
    this.physics.add.collider(bikesGroup, bikesGroup, handleVehicleCollision, canProcessVehicleCollision, this);

    const routeStopZones = new Map([
        ['east-to-south', ['3.1']],
        ['south-to-west-top', ['6.1']],
        ['south-to-east', ['4.1']],
        ['bike-west-to-east-bottom', ['24.1']],
        ['bike-south-to-east', ['21.1']]
    ]);
    const routeStopZoneAxes = new Map([
        ['east-to-south', 'x'],
        ['bike-south-to-east', 'y']
    ]);
    const spawnDefaultsByType = {
        car: {
            minGapMs: 4000,
            spawnRadius: 80,
            maxActive: 10
        },
        bike: {
                minGapMs: 800,
                spawnRadius: 28,
                maxActive: 18
        }
    };
    this.lastSpawnByKey = new Map();

    const canSpawnVehicleForRoute = (route, vehicleType, spawnConfig) => {
        if (!route || !Array.isArray(route.points) || route.points.length < 1) {
            return false;
        }

        const spawnType = vehicleType === 'bike' ? 'bike' : 'car';
        const defaults = spawnDefaultsByType[spawnType];
        const minGapMs = Number(spawnConfig && spawnConfig.minGapMs) || defaults.minGapMs;
        const spawnRadius = Number(spawnConfig && spawnConfig.spawnRadius) || defaults.spawnRadius;
        const maxActive = Number(spawnConfig && spawnConfig.maxActive) || defaults.maxActive;
        const spawnKey = `${route.id}:${spawnType}`;
        const lastSpawnAt = this.lastSpawnByKey.get(spawnKey) || 0;
        const now = Date.now();

        if (now - lastSpawnAt < minGapMs) {
            return false;
        }

        const activeList = spawnType === 'bike' ? bikes : cars;
        const activeOnRoute = activeList.filter(vehicle => vehicle.routeId === route.id).length;
        if (activeOnRoute >= maxActive) {
            return false;
        }

        const spawnPoint = route.points[0];
        const tooClose = activeList.some(vehicle =>
            Phaser.Math.Distance.Between(vehicle.x, vehicle.y, spawnPoint.x, spawnPoint.y) < spawnRadius
        );
        return !tooClose;
    };

    const spawnVehicleForRoute = (route, vehicleType) => {
        if (!route || !Array.isArray(route.points) || route.points.length < 2) {
            return;
        }

        const spawnType = vehicleType === 'bike' ? 'bike' : 'car';
        const kind = pickKind(spawnType);
        const spriteKey = spawnType === 'bike' ? 'bike' : 'car';
        const scale = spawnType === 'bike' ? 0.05 : 0.3;
        const speedMultiplier = spawnType === 'bike' ? 0.8 : 1;
        const startPoint = route.points[0];
        const vehicle = this.physics.add.sprite(startPoint.x, startPoint.y, spriteKey);
        vehicle.setScale(scale);
        vehicle.setCollideWorldBounds(false);
        vehicle.sentZones = [];
        vehicle.stoppedAtZone = null;
        vehicle.passedZones = new Set();
        vehicle.hasCollided = false;
        const allowedZones = routeStopZones.get(route.id);
        vehicle.allowedZones = allowedZones ? new Set(allowedZones) : null;
        vehicle.allowedZoneAxis = routeStopZoneAxes.get(route.id) || null;
        vehicle.routeId = route.id;
        vehicle.routePoints = route.points;
        vehicle.routeIndex = 1;
        vehicle.routeSpeed = (Number(route.speed) || 100) * speedMultiplier;
        vehicle.vehicleType = kind;
        vehicle.simId = simSeq++;
        vehicle.occupants = rollOccupants(kind);
        if (kind === 'bus') vehicle.paint = 0xf4d03f;
        else if (kind === 'truck') vehicle.paint = 0x34495e;
        else if (kind === 'van') vehicle.paint = 0xd5d8dc;
        else if (kind === 'cargo') vehicle.paint = 0xe67e22;
        else if (isBikeClass(kind)) vehicle.paint = BIKE_PAINTS[vehicle.simId % BIKE_PAINTS.length];
        else vehicle.paint = CAR_PAINTS[vehicle.simId % CAR_PAINTS.length];
        if (kind !== 'car') vehicle.setTint(vehicle.paint);
        const spawnKey = `${route.id}:${spawnType}`;
        this.lastSpawnByKey.set(spawnKey, Date.now());
        if (spawnType === 'bike') {
            bikesGroup.add(vehicle);
            bikes.push(vehicle);
        } else {
            carsGroup.add(vehicle);
            cars.push(vehicle);
        }
    };

    // Spawn mechanisme: Spawnt elke x seconden een voertuig
    if (this.routes.length === 0 || spawnConfigs.length === 0) {
        console.warn('Geen routes gevonden in routes.json');
    } else {
        spawnConfigs.forEach(spawnConfig => {
            const routeId = spawnConfig && spawnConfig.routeId;
            const route = routeId ? this.routeById.get(routeId) : this.routes[0];
            if (!route) {
                return;
            }

            const spawnType = (spawnConfig && spawnConfig.type) || 'car';

            const rawInterval = Number(spawnConfig && spawnConfig.intervalMs);
            if (!Number.isFinite(rawInterval) || rawInterval <= 0) {
                return;
            }
            const spawnRate = rawInterval; // in miliseconden
            this.time.addEvent({
                delay: spawnRate,
                callback: () => {
                    if (canSpawnVehicleForRoute(route, spawnType, spawnConfig)) {
                        spawnVehicleForRoute(route, spawnType);
                    }
                },
                loop: true
            });
        });
    }

    this.laneWidth = laneWidth;

    // Stopzones: Detectie voor stoplichten
    this.stopZones = [];

    const stopZone1 = this.add.zone(westStopLineX, 680, 48, 80);
    stopZone1.name = '8.1';
    stopZone1.axis = 'x';
    this.physics.world.enable(stopZone1);
    stopZone1.body.setAllowGravity(false);
    stopZone1.body.moves = false;
    this.stopZones.push(stopZone1);
    knownTrafficZones.add('8.1');

    const stopZone1Visual = this.add.rectangle(westStopLineX, 680, 48, 80, 0xe74c3c, 0.75);
    stopZoneVisuals.set('8.1', stopZone1Visual);

    const bikeStopZoneY = bikePathBottomY + bikePathHeight / 2;
    const stopZoneBikeBottom = this.add.zone(westStopLineX, bikeStopZoneY, 48, bikePathHeight);
    stopZoneBikeBottom.name = '24.1';
    stopZoneBikeBottom.axis = 'x';
    this.physics.world.enable(stopZoneBikeBottom);
    stopZoneBikeBottom.body.setAllowGravity(false);
    stopZoneBikeBottom.body.moves = false;
    this.stopZones.push(stopZoneBikeBottom);
    knownTrafficZones.add('24.1');

    const stopZoneBikeBottomVisual = this.add.rectangle(westStopLineX, bikeStopZoneY, 48, bikePathHeight, 0xe74c3c, 0.75);
    stopZoneVisuals.set('24.1', stopZoneBikeBottomVisual);

    const stopZone2 = this.add.zone(eastStopLineX, horizontalRoadTop + laneWidth / 2, 48, 80);
    stopZone2.name = '2.1';
    stopZone2.axis = 'x';
    this.physics.world.enable(stopZone2);
    stopZone2.body.setAllowGravity(false);
    stopZone2.body.moves = false;
    this.stopZones.push(stopZone2);
    knownTrafficZones.add('2.1');

    const stopZone2Visual = this.add.rectangle(eastStopLineX, horizontalRoadTop + laneWidth / 2, 48, 80, 0xe74c3c, 0.75);
    stopZoneVisuals.set('2.1', stopZone2Visual);

    const bikeTopStopZoneY = bikePathTopY + bikePathHeight / 2;
    const stopZoneBikeTop = this.add.zone(eastStopLineX, bikeTopStopZoneY, 48, bikePathHeight);
    stopZoneBikeTop.name = '32.1';
    stopZoneBikeTop.axis = 'x';
    this.physics.world.enable(stopZoneBikeTop);
    stopZoneBikeTop.body.setAllowGravity(false);
    stopZoneBikeTop.body.moves = false;
    this.stopZones.push(stopZoneBikeTop);
    knownTrafficZones.add('32.1');

    const stopZoneBikeTopVisual = this.add.rectangle(eastStopLineX, bikeTopStopZoneY, 48, bikePathHeight, 0xe74c3c, 0.75);
    stopZoneVisuals.set('32.1', stopZoneBikeTopVisual);

    const stopZone3 = this.add.zone(eastStopLineX, horizontalRoadTop + laneWidth * 1.5, 48, 80);
    stopZone3.name = '3.1';
    stopZone3.axis = 'x';
    this.physics.world.enable(stopZone3);
    stopZone3.body.setAllowGravity(false);
    stopZone3.body.moves = false;
    this.stopZones.push(stopZone3);
    knownTrafficZones.add('3.1');

    const stopZone3Visual = this.add.rectangle(eastStopLineX, horizontalRoadTop + laneWidth * 1.5, 48, 80, 0xe74c3c, 0.75);
    stopZoneVisuals.set('3.1', stopZone3Visual);

    const southStopZoneY = southArmTop + laneWidth / 2;
    const stopZone4 = this.add.zone(southArmLeft + laneWidth * 1.5, southStopZoneY, 80, 48);
    stopZone4.name = '6.1';
    stopZone4.axis = 'y';
    this.physics.world.enable(stopZone4);
    stopZone4.body.setAllowGravity(false);
    stopZone4.body.moves = false;
    this.stopZones.push(stopZone4);
    knownTrafficZones.add('6.1');

    const stopZone4Visual = this.add.rectangle(southArmLeft + laneWidth * 1.5, southStopZoneY, 80, 48, 0xe74c3c, 0.75);
    stopZoneVisuals.set('6.1', stopZone4Visual);

    const stopZone5 = this.add.zone(southArmLeft + laneWidth * 2.5, southStopZoneY, 80, 48);
    stopZone5.name = '4.1';
    stopZone5.axis = 'y';
    this.physics.world.enable(stopZone5);
    stopZone5.body.setAllowGravity(false);
    stopZone5.body.moves = false;
    this.stopZones.push(stopZone5);
    knownTrafficZones.add('4.1');

    const stopZone5Visual = this.add.rectangle(southArmLeft + laneWidth * 2.5, southStopZoneY, 80, 48, 0xe74c3c, 0.75);
    stopZoneVisuals.set('4.1', stopZone5Visual);

    const rightBikeStopZoneX = rightVerticalBikePathX + verticalBikePathWidth / 2;
    const stopZoneBikeRight = this.add.zone(rightBikeStopZoneX, southStopZoneY, verticalBikePathWidth, 48);
    stopZoneBikeRight.name = '21.1';
    stopZoneBikeRight.axis = 'y';
    this.physics.world.enable(stopZoneBikeRight);
    stopZoneBikeRight.body.setAllowGravity(false);
    stopZoneBikeRight.body.moves = false;
    this.stopZones.push(stopZoneBikeRight);
    knownTrafficZones.add('21.1');

    const stopZoneBikeRightVisual = this.add.rectangle(rightBikeStopZoneX, southStopZoneY, verticalBikePathWidth, 48, 0xe74c3c, 0.75);
    stopZoneVisuals.set('21.1', stopZoneBikeRightVisual);

    this.simCars = cars;
    this.simBikes = bikes;

    syncTrafficLightStates(this);

    this.time.addEvent({
        delay: POLL_MS,
        callback: () => syncTrafficLightStates(this),
        loop: true
    });

    this.events.on('postupdate', () => {
        if (hoverEnabled && this.input && this.cameras && this.cameras.main) {
            const pointer = this.input.activePointer;
            const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
            const pool = cars.concat(bikes);
            if (this.train && this.train.active) pool.push(this.train);
            let best = null;
            let bestDistance = 52;
            for (const vehicle of pool) {
                if (!vehicle.active) continue;
                const distance = Phaser.Math.Distance.Between(world.x, world.y, vehicle.x, vehicle.y);
                if (distance < bestDistance) {
                    best = vehicle;
                    bestDistance = distance;
                }
            }
            hoverListener(best, pointer.x, pointer.y);
        }
        frameListener(this);
    });
}

function update(time, delta) {
    if (this.train) {
        if (this.train.body) {
            // Keep the train moving even after impacts.
            this.train.setVelocityY(this.trainSpeed * this.trainDirection);
        }
        this.physics.overlap(carsGroup, this.train, (car, train) => {
            if (!car || !train) {
                return;
            }
            if (car.hasCollided) {
                return;
            }
            car.hasCollided = true;
            car.setVelocity(0, 0);
            spawnExplosion(this, (car.x + train.x) / 2, (car.y + train.y) / 2);
            scorePair(this, car, train);
            retireVehicle(this, car, cars);
        });
        this.physics.overlap(bikesGroup, this.train, (bike, train) => {
            if (!bike || !train) {
                return;
            }
            if (bike.hasCollided) {
                return;
            }
            bike.hasCollided = true;
            bike.setVelocity(0, 0);
            spawnExplosion(this, (bike.x + train.x) / 2, (bike.y + train.y) / 2);
            scorePair(this, bike, train);
            retireVehicle(this, bike, bikes);
        });
    }
    if (this.train) {
        const despawnMargin = 40;
        const reachedBottom = this.train.y > this.trainMaxY + despawnMargin;
        const reachedTop = this.train.y < this.trainMinY - despawnMargin;
        if (reachedBottom || reachedTop) {
            this.train.destroy();
            this.train = null;
        }
    }
    const updateVehicle = (vehicle, vehicles) => {
        if (vehicle.hasCollided) {
            vehicle.setVelocity(0, 0);
            return;
        }
        if (!Array.isArray(vehicle.routePoints) || vehicle.routePoints.length < 2) {
            vehicle.destroy();
            const nextVehicles = vehicles.filter(entry => entry !== vehicle);
            vehicles.length = 0;
            vehicles.push(...nextVehicles);
            return;
        }

        const targetPoint = vehicle.routePoints[vehicle.routeIndex];
        if (!targetPoint) {
            vehicle.destroy();
            const nextVehicles = vehicles.filter(entry => entry !== vehicle);
            vehicles.length = 0;
            vehicles.push(...nextVehicles);
            return;
        }

        const targetDistance = Phaser.Math.Distance.Between(vehicle.x, vehicle.y, targetPoint.x, targetPoint.y);
        if (targetDistance <= 6) {
            vehicle.routeIndex += 1;
            if (vehicle.routeIndex >= vehicle.routePoints.length) {
                vehicle.destroy();
                const nextVehicles = vehicles.filter(entry => entry !== vehicle);
                vehicles.length = 0;
                vehicles.push(...nextVehicles);
                return;
            }
        }

        const activeTarget = vehicle.routePoints[vehicle.routeIndex];
        const previousTarget = vehicle.routePoints[Math.max(0, vehicle.routeIndex - 1)] || activeTarget;
        const segmentDx = activeTarget.x - previousTarget.x;
        const segmentDy = activeTarget.y - previousTarget.y;
        const segmentLenSq = segmentDx * segmentDx + segmentDy * segmentDy;
        let followX = activeTarget.x;
        let followY = activeTarget.y;
        if (segmentLenSq > 0.01) {
            const toVehicleX = vehicle.x - previousTarget.x;
            const toVehicleY = vehicle.y - previousTarget.y;
            let t = (toVehicleX * segmentDx + toVehicleY * segmentDy) / segmentLenSq;
            t = Math.max(0, Math.min(1, t));
            const segmentLen = Math.sqrt(segmentLenSq);
            const lookahead = 24;
            const tLookahead = Math.min(1, (t * segmentLen + lookahead) / segmentLen);
            followX = previousTarget.x + segmentDx * tLookahead;
            followY = previousTarget.y + segmentDy * tLookahead;
        }
        const targetAngle = Phaser.Math.Angle.Between(vehicle.x, vehicle.y, followX, followY);
        const desiredVelocityX = Math.cos(targetAngle) * vehicle.routeSpeed;
        const desiredVelocityY = Math.sin(targetAngle) * vehicle.routeSpeed;
        vehicle.setRotation(targetAngle);
        if (vehicle.body && vehicle.body.setSize) {
            const baseWidth = vehicle.displayWidth;
            const baseHeight = vehicle.displayHeight;
            const isVertical = Math.abs(desiredVelocityY) > Math.abs(desiredVelocityX);
            vehicle.body.setSize(isVertical ? baseHeight : baseWidth, isVertical ? baseWidth : baseHeight, true);
        }
        const vehicleBounds = vehicle.getBounds();
        const movingRight = desiredVelocityX >= 0;
        const vehicleFrontX = movingRight ? vehicleBounds.right : vehicleBounds.left;
        const movingDown = desiredVelocityY >= 0;
        const vehicleFrontY = movingDown ? vehicleBounds.bottom : vehicleBounds.top;

        if (!vehicle.passedZones) {
            vehicle.passedZones = new Set();
        }
        const primaryAxisIsX = Math.abs(desiredVelocityX) >= Math.abs(desiredVelocityY);
        this.stopZones.forEach(zone => {
            if (vehicle.passedZones.has(zone.name)) {
                return;
            }
            const zoneAxis = zone.axis === 'y' ? 'y' : 'x';
            const movingPositiveZone = zoneAxis === 'x' ? movingRight : movingDown;
            const vehicleFrontAxisZone = zoneAxis === 'x' ? vehicleFrontX : vehicleFrontY;
            const zoneBounds = zone.getBounds();
            const zoneFarAxis = zoneAxis === 'x'
                ? (movingPositiveZone ? zoneBounds.right : zoneBounds.left)
                : (movingPositiveZone ? zoneBounds.bottom : zoneBounds.top);
            const passed = movingPositiveZone
                ? vehicleFrontAxisZone > zoneFarAxis + 4
                : vehicleFrontAxisZone < zoneFarAxis - 4;
            if (passed) {
                vehicle.passedZones.add(zone.name);
                vehicle.ignoreVehicleCollisions = true;
                if (vehicle.stoppedAtZone === zone.name) {
                    vehicle.stoppedAtZone = null;
                }
            }
        });

        const laneWidth = this.laneWidth || 80;
        const movingPositive = primaryAxisIsX ? movingRight : movingDown;
        const vehicleFrontAxis = primaryAxisIsX ? vehicleFrontX : vehicleFrontY;
        const getZoneAxis = zone => (zone.axis === 'y' ? 'y' : 'x');
        const getZoneDistance = zone => {
            const zoneAxis = getZoneAxis(zone);
            const movingPositiveZone = zoneAxis === 'x' ? movingRight : movingDown;
            const vehicleFrontAxisZone = zoneAxis === 'x' ? vehicleFrontX : vehicleFrontY;
            const zoneBounds = zone.getBounds();
            const zoneExtent = zoneAxis === 'x' ? zoneBounds.width : zoneBounds.height;
            const zoneFrontAxis = zoneAxis === 'x'
                ? (movingPositiveZone ? zoneBounds.left : zoneBounds.right)
                : (movingPositiveZone ? zoneBounds.top : zoneBounds.bottom);
            const distanceAhead = movingPositiveZone
                ? zoneFrontAxis - vehicleFrontAxisZone
                : vehicleFrontAxisZone - zoneFrontAxis;
            return {
                distanceAhead,
                zoneAxis,
                movingPositiveZone,
                vehicleFrontAxisZone,
                zoneBounds,
                zoneExtent
            };
        };

        const stopZonesAhead = this.stopZones.filter(zone => {
            if (vehicle.passedZones && vehicle.passedZones.has(zone.name)) {
                return false;
            }
            if (zone.axis && zone.axis !== (primaryAxisIsX ? 'x' : 'y') && vehicle.stoppedAtZone !== zone.name) {
                return false;
            }
            if (vehicle.allowedZones && !vehicle.allowedZones.has(zone.name)) {
                return false;
            }
            if (vehicle.allowedZoneAxis && zone.axis && zone.axis !== vehicle.allowedZoneAxis && vehicle.stoppedAtZone !== zone.name) {
                return false;
            }
            const zoneAxis = getZoneAxis(zone);
            const zoneLaneAxis = zoneAxis === 'x' ? zone.y : zone.x;
            const vehicleLaneAxis = zoneAxis === 'x' ? vehicle.y : vehicle.x;
            const inSameLane = Math.abs(zoneLaneAxis - vehicleLaneAxis) < laneWidth * 0.6;
            const { distanceAhead, zoneExtent } = getZoneDistance(zone);
            const isAhead = distanceAhead >= -zoneExtent || vehicle.stoppedAtZone === zone.name;
            return inSameLane && isAhead;
        });
        const closestZone = stopZonesAhead.length > 0 ?
            stopZonesAhead.reduce((closest, zone) => {
                const { distanceAhead } = getZoneDistance(zone);
                const { distanceAhead: closestDistance } = getZoneDistance(closest);
                return distanceAhead < closestDistance ? zone : closest;
            })
            : null;

        const vehiclesAhead = vehicles.filter(other => {
            if (other === vehicle) {
                return false;
            }
            const axisAhead = primaryAxisIsX
                ? (movingPositive ? other.x > vehicle.x : other.x < vehicle.x)
                : (movingPositive ? other.y > vehicle.y : other.y < vehicle.y);
            const lateralDiff = primaryAxisIsX
                ? Math.abs(other.y - vehicle.y)
                : Math.abs(other.x - vehicle.x);
            return axisAhead && lateralDiff < 50;
        });
        const closestVehicleAhead = vehiclesAhead.length > 0 ?
            vehiclesAhead.reduce((closest, other) => {
                if (primaryAxisIsX) {
                    return (movingPositive ? other.x < closest.x : other.x > closest.x) ? other : closest;
                }
                return (movingPositive ? other.y < closest.y : other.y > closest.y) ? other : closest;
            }) : null;

        const light = isBikeClass(vehicle.vehicleType);
        const minDistance = light ? 60 : 160;
        const redStopBuffer = light ? 40 : 80;
        const zoneState = closestZone ? getTrafficLightState(closestZone.name) : 'red';
        const distanceToZone = closestZone ? getZoneDistance(closestZone).distanceAhead : null;
        const closestZoneExtent = closestZone ? getZoneDistance(closestZone).zoneExtent : null;
        const vehicleLabel = light ? 'Fiets' : 'Auto';

        const redLightStop = (() => {
            if (!closestZone || zoneState !== 'red') return false;
            const distToZone = distanceToZone;
            const vehicleIsAtStopZone = distToZone <= redStopBuffer && distToZone > -closestZoneExtent;
            return vehicleIsAtStopZone || vehicle.stoppedAtZone === closestZone.name;
        })();

        if (redLightStop) {
            if (vehicle.stoppedAtZone !== closestZone.name) {
                vehicle.stoppedAtZone = closestZone.name;
                console.log(`[STOPLICHT] ${vehicleLabel} gestopt bij zone "${closestZone.name}" — licht is ROOD`);
            }
            if (!vehicle.sentZones.includes(closestZone.name)) {
                vehicle.sentZones.push(closestZone.name);
                const zoneId = closestZone.name;
                postToBackends(vehicleWaitingPayload(zoneId, true));
            }
            vehicle.setVelocity(0, 0);
        } else if (closestVehicleAhead) {
            const distanceToVehicleAhead = primaryAxisIsX
                ? (movingPositive ? closestVehicleAhead.x - vehicle.x : vehicle.x - closestVehicleAhead.x)
                : (movingPositive ? closestVehicleAhead.y - vehicle.y : vehicle.y - closestVehicleAhead.y);
            if (distanceToVehicleAhead < minDistance) {
                if (primaryAxisIsX) {
                    const followVelocityX = closestVehicleAhead.body.velocity.x + (movingPositive ? -10 : 10);
                    vehicle.setVelocity(followVelocityX, desiredVelocityY);
                } else {
                    const followVelocityY = closestVehicleAhead.body.velocity.y + (movingPositive ? -10 : 10);
                    vehicle.setVelocity(desiredVelocityX, followVelocityY);
                }
            } else if (distanceToVehicleAhead > minDistance + 20) {
                vehicle.setVelocity(desiredVelocityX, desiredVelocityY);
            } else {
                if (primaryAxisIsX) {
                    vehicle.setVelocity(closestVehicleAhead.body.velocity.x, desiredVelocityY);
                } else {
                    vehicle.setVelocity(desiredVelocityX, closestVehicleAhead.body.velocity.y);
                }
            }
        } else if (closestZone) {
            const distanceToStopLine = distanceToZone;

            if (distanceToStopLine < 80 && distanceToStopLine > -closestZoneExtent && !vehicle.sentZones.includes(closestZone.name)) {
                vehicle.sentZones.push(closestZone.name);
                const zoneId = closestZone.name;
                postToBackends(vehicleWaitingPayload(zoneId, false));
            }

            const shouldStop = zoneState === 'red' &&
                (distanceToStopLine <= redStopBuffer || vehicle.stoppedAtZone === closestZone.name);

            if (shouldStop) {
                if (vehicle.stoppedAtZone !== closestZone.name) {
                    vehicle.stoppedAtZone = closestZone.name;
                    console.log(`[STOPLICHT] ${vehicleLabel} gestopt bij zone "${closestZone.name}" — licht is ROOD`);
                }
                vehicle.setVelocity(0, 0);
            } else if (vehicle.stoppedAtZone === closestZone.name && zoneState !== 'red') {
                vehicle.stoppedAtZone = null;
                console.log(`[STOPLICHT] Zone "${closestZone.name}" is nu GROEN — ${vehicleLabel.toLowerCase()} rijdt weer`);
                vehicle.setVelocity(desiredVelocityX, desiredVelocityY);
            } else if (zoneState !== 'red') {
                vehicle.setVelocity(desiredVelocityX, desiredVelocityY);
            }
            else if (zoneState === 'red' &&
                     distanceToStopLine <= redStopBuffer &&
                     distanceToStopLine > -closestZone.width) {
                vehicle.stoppedAtZone = closestZone.name;
                vehicle.setVelocity(0, 0);
            } else {
                vehicle.setVelocity(desiredVelocityX, desiredVelocityY);
            }
        } else {
            vehicle.setVelocity(desiredVelocityX, desiredVelocityY);
        }
    };

    const updateVehicles = vehicles => {
        vehicles.slice().forEach(vehicle => updateVehicle(vehicle, vehicles));
    };

    updateVehicles(cars);
    updateVehicles(bikes);
}
