const ip = "172.16.48.240";
let port = 8266;

const link = "http://"+ip+":"+port.toString() 
const backendGetUrl = (typeof window !== 'undefined')
    ? '/data'
    : 'http://0.0.0.0:5501/data';
const backendPostUrls = [link + "/TrafficRequest"];
let AllowPOST = false;
const enableExplosions = false;

function postToBackends(payload) {
    if (!AllowPOST) {
        return;
    }

    backendPostUrls.forEach(url => {
        fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        }).catch(error => console.warn('POST mislukt:', url, error));
    });
}

function spawnExplosion(scene, x, y) {
    if (!enableExplosions || !scene) {
        return;
    }

    const explosion = scene.add.sprite(x, y, 'explosion');
    explosion.setScale(0.25);
    scene.time.delayedCall(2000, () => explosion.destroy());
}

const config = {
    type: Phaser.AUTO,
    width: 1600,
    height: 1600,
    physics: {
        default: 'arcade',
        arcade: {
            debug: true
        }
    },
    scene: {
        preload,
        create,
        update
    }
};

let cars = [];
let carsGroup;
let trafficLightStates = new Map();
let stopZoneVisuals = new Map();
let knownTrafficZones = new Set();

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
    train.setVelocityY(scene.trainSpeed * direction);
    train.setCollideWorldBounds(false);
    scene.train = train;
    scene.trainDirection = direction;
    scene.lastTrainSpawnAt = Date.now();
    console.log('[TREIN] Spawned', {
        direction,
        startY
    });
}

function getTrafficLightState(zoneId) {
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
            return;
        }

        const data = await response.json();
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
        console.warn('Kon verkeerslichtstatus niet ophalen:', error);
    }
}


const game = new Phaser.Game(config);

function preload() {
    this.load.image('car', 'assets/car.png');
    this.load.image('track', 'assets/track.png');
    this.load.image('train', 'assets/train.png');
    this.load.image('explosion', 'assets/explosion.png');
    this.load.json('routes', 'routes.json');
}

function create() {

    const g = this.add.graphics();

    // Gras
    g.fillStyle(0x4c7a34, 1);
    g.fillRect(0, 0, 1600, 1600);

    // Weg (T-kruispunt): horizontaal (3 rijstroken) + zuidarm (3 rijstroken)
    const laneWidth = 80;
    const horizontalRoadHeight = laneWidth * 3; // 1 rijstrook west->oost, 2 rijstroken oost->west
    const horizontalRoadTop = 480;
    const horizontalRoadBottom = horizontalRoadTop + horizontalRoadHeight;

    g.fillStyle(0x3a3a3a, 1);
    g.fillRect(0, horizontalRoadTop, 1600, horizontalRoadHeight);

    const southArmWidth = laneWidth * 3; // 3 rijstroken vanuit het zuiden
    const southArmLeft = 800 - southArmWidth / 2;
    const southOffset = 120; // ruimte voor fietspad tussen hoofdweg en zuidarm
    const southArmTop = horizontalRoadBottom + southOffset;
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

    const bikePathHeight = 32;
    const bikePathTopY = horizontalRoadTop - bikePathHeight;
    const bikePathBottomY = horizontalRoadBottom;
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

    const westStopLineX = 450;
    const eastStopLineX = 1000;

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
            const payload = {
                messages: [
                    {
                        type: 'trainApproach',
                        message: {
                            id: 'train-1',
                            expectedArrival
                        }
                    }
                ],
                timestamp: new Date().toISOString()
            };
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

    const handleCarCollision = (carA, carB) => {
        if (!carA || !carB || carA === carB) {
            return;
        }
        if (carA.hasCollided || carB.hasCollided) {
            return;
        }
        carA.hasCollided = true;
        carB.hasCollided = true;
        carA.setVelocity(0, 0);
        carB.setVelocity(0, 0);
        spawnExplosion(this, (carA.x + carB.x) / 2, (carA.y + carB.y) / 2);
    };

    const canProcessCarCollision = (carA, carB) => {
        if (!carA || !carB || carA === carB) {
            return false;
        }
        return !carA.hasCollided && !carB.hasCollided;
    };

    this.physics.add.collider(carsGroup, carsGroup, handleCarCollision, canProcessCarCollision, this);

    const routeStopZones = new Map([
        ['east-to-south', ['3.1']],
        ['south-to-west-top', ['6.1']],
        ['south-to-east', ['4.1']]
    ]);

    const spawnCarForRoute = route => {
        if (!route || !Array.isArray(route.points) || route.points.length < 2) {
            return;
        }

        const startPoint = route.points[0];
        const car = this.physics.add.sprite(startPoint.x, startPoint.y, 'car');
        car.setScale(0.3);
        car.setCollideWorldBounds(false);
        car.sentZones = [];
        car.stoppedAtZone = null;
        car.passedZones = new Set();
        car.hasCollided = false;
        const allowedZones = routeStopZones.get(route.id);
        car.allowedZones = allowedZones ? new Set(allowedZones) : null;
        car.routeId = route.id;
        car.routePoints = route.points;
        car.routeIndex = 1;
        car.routeSpeed = Number(route.speed) || 100;
        carsGroup.add(car);
        cars.push(car);
    };

    // Spawn mechanisme: Spawnt elke x seconden een auto
    if (this.routes.length === 0 || spawnConfigs.length === 0) {
        console.warn('Geen routes gevonden in routes.json');
    } else {
        spawnConfigs.forEach(spawnConfig => {
            const routeId = spawnConfig && spawnConfig.routeId;
            const route = routeId ? this.routeById.get(routeId) : this.routes[0];
            if (!route) {
                return;
            }

            const rawInterval = Number(spawnConfig && spawnConfig.intervalMs);
            if (!Number.isFinite(rawInterval) || rawInterval <= 0) {
                return;
            }
            const spawnRate = rawInterval; // in miliseconden
            this.time.addEvent({
                delay: spawnRate,
                callback: () => spawnCarForRoute(route),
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

    syncTrafficLightStates(this);

    this.time.addEvent({
        delay: 1000,
        callback: () => syncTrafficLightStates(this),
        loop: true
    });
    
}

function update(time, delta) {
    if (this.train) {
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
    cars.forEach(car => {
        if (!Array.isArray(car.routePoints) || car.routePoints.length < 2) {
            car.destroy();
            cars = cars.filter(c => c !== car);
            return;
        }

        const targetPoint = car.routePoints[car.routeIndex];
        if (!targetPoint) {
            car.destroy();
            cars = cars.filter(c => c !== car);
            return;
        }

        const targetDistance = Phaser.Math.Distance.Between(car.x, car.y, targetPoint.x, targetPoint.y);
        if (targetDistance <= 6) {
            car.routeIndex += 1;
            if (car.routeIndex >= car.routePoints.length) {
                car.destroy();
                cars = cars.filter(c => c !== car);
                return;
            }
        }

        const activeTarget = car.routePoints[car.routeIndex];
        const previousTarget = car.routePoints[Math.max(0, car.routeIndex - 1)] || activeTarget;
        const segmentDx = activeTarget.x - previousTarget.x;
        const segmentDy = activeTarget.y - previousTarget.y;
        const segmentLenSq = segmentDx * segmentDx + segmentDy * segmentDy;
        let followX = activeTarget.x;
        let followY = activeTarget.y;
        if (segmentLenSq > 0.01) {
            const toCarX = car.x - previousTarget.x;
            const toCarY = car.y - previousTarget.y;
            let t = (toCarX * segmentDx + toCarY * segmentDy) / segmentLenSq;
            t = Math.max(0, Math.min(1, t));
            const segmentLen = Math.sqrt(segmentLenSq);
            const lookahead = 24;
            const tLookahead = Math.min(1, (t * segmentLen + lookahead) / segmentLen);
            followX = previousTarget.x + segmentDx * tLookahead;
            followY = previousTarget.y + segmentDy * tLookahead;
        }
        const targetAngle = Phaser.Math.Angle.Between(car.x, car.y, followX, followY);
        const desiredVelocityX = Math.cos(targetAngle) * car.routeSpeed;
        const desiredVelocityY = Math.sin(targetAngle) * car.routeSpeed;
        car.setRotation(targetAngle);
        if (car.body && car.body.setSize) {
            const baseWidth = car.displayWidth;
            const baseHeight = car.displayHeight;
            const isVertical = Math.abs(desiredVelocityY) > Math.abs(desiredVelocityX);
            car.body.setSize(isVertical ? baseHeight : baseWidth, isVertical ? baseWidth : baseHeight, true);
        }
        const carBounds = car.getBounds();
        const movingRight = desiredVelocityX >= 0;
        const carFrontX = movingRight ? carBounds.right : carBounds.left;
        const movingDown = desiredVelocityY >= 0;
        const carFrontY = movingDown ? carBounds.bottom : carBounds.top;

        if (!car.passedZones) {
            car.passedZones = new Set();
        }
        const primaryAxisIsX = Math.abs(desiredVelocityX) >= Math.abs(desiredVelocityY);
        this.stopZones.forEach(zone => {
            if (car.passedZones.has(zone.name)) {
                return;
            }
            const zoneAxis = zone.axis === 'y' ? 'y' : 'x';
            const movingPositiveZone = zoneAxis === 'x' ? movingRight : movingDown;
            const carFrontAxisZone = zoneAxis === 'x' ? carFrontX : carFrontY;
            const zoneBounds = zone.getBounds();
            const zoneFarAxis = zoneAxis === 'x'
                ? (movingPositiveZone ? zoneBounds.right : zoneBounds.left)
                : (movingPositiveZone ? zoneBounds.bottom : zoneBounds.top);
            const passed = movingPositiveZone
                ? carFrontAxisZone > zoneFarAxis + 4
                : carFrontAxisZone < zoneFarAxis - 4;
            if (passed) {
                car.passedZones.add(zone.name);
                if (car.stoppedAtZone === zone.name) {
                    car.stoppedAtZone = null;
                }
            }
        });

        const laneWidth = this.laneWidth || 80;
        const movingPositive = primaryAxisIsX ? movingRight : movingDown;
        const carFrontAxis = primaryAxisIsX ? carFrontX : carFrontY;
        const carLaneAxis = primaryAxisIsX ? car.y : car.x;
        const getZoneAxis = zone => (zone.axis === 'y' ? 'y' : 'x');
        const getZoneDistance = zone => {
            const zoneAxis = getZoneAxis(zone);
            const movingPositiveZone = zoneAxis === 'x' ? movingRight : movingDown;
            const carFrontAxisZone = zoneAxis === 'x' ? carFrontX : carFrontY;
            const zoneBounds = zone.getBounds();
            const zoneExtent = zoneAxis === 'x' ? zoneBounds.width : zoneBounds.height;
            const zoneFrontAxis = zoneAxis === 'x'
                ? (movingPositiveZone ? zoneBounds.left : zoneBounds.right)
                : (movingPositiveZone ? zoneBounds.top : zoneBounds.bottom);
            const distanceAhead = movingPositiveZone
                ? zoneFrontAxis - carFrontAxisZone
                : carFrontAxisZone - zoneFrontAxis;
            return {
                distanceAhead,
                zoneAxis,
                movingPositiveZone,
                carFrontAxisZone,
                zoneBounds,
                zoneExtent
            };
        };

        const stopZonesAhead = this.stopZones.filter(zone => {
            if (car.passedZones && car.passedZones.has(zone.name)) {
                return false;
            }
            if (zone.axis && zone.axis !== (primaryAxisIsX ? 'x' : 'y') && car.stoppedAtZone !== zone.name) {
                return false;
            }
            if (car.allowedZones && !car.allowedZones.has(zone.name)) {
                return false;
            }
            const zoneAxis = getZoneAxis(zone);
            const zoneLaneAxis = zoneAxis === 'x' ? zone.y : zone.x;
            const carLaneAxisZone = zoneAxis === 'x' ? car.y : car.x;
            const inSameLane = Math.abs(zoneLaneAxis - carLaneAxisZone) < laneWidth * 0.6;
            const { distanceAhead, zoneExtent } = getZoneDistance(zone);
            const isAhead = distanceAhead >= -zoneExtent || car.stoppedAtZone === zone.name;
            return inSameLane && isAhead;
        });
        const closestZone = stopZonesAhead.length > 0 ?
            stopZonesAhead.reduce((closest, zone) => {
                const { distanceAhead } = getZoneDistance(zone);
                const { distanceAhead: closestDistance } = getZoneDistance(closest);
                return distanceAhead < closestDistance ? zone : closest;
            })
            : null;

        const carsAhead = cars.filter(c => {
            const axisAhead = primaryAxisIsX
                ? (movingPositive ? c.x > car.x : c.x < car.x)
                : (movingPositive ? c.y > car.y : c.y < car.y);
            const lateralDiff = primaryAxisIsX
                ? Math.abs(c.y - car.y)
                : Math.abs(c.x - car.x);
            return axisAhead && lateralDiff < 50;
        });
        const closestCarAhead = carsAhead.length > 0 ?
            carsAhead.reduce((closest, c) => {
                if (primaryAxisIsX) {
                    return (movingPositive ? c.x < closest.x : c.x > closest.x) ? c : closest;
                }
                return (movingPositive ? c.y < closest.y : c.y > closest.y) ? c : closest;
            }) : null;

        const minDistance = 160;
        const redStopBuffer = 80;

        const zoneState = closestZone ? getTrafficLightState(closestZone.name) : 'red';

        const distanceToZone = closestZone ? getZoneDistance(closestZone).distanceAhead : null;
        const closestZoneExtent = closestZone ? getZoneDistance(closestZone).zoneExtent : null;

        const redLightStop = (() => {
            if (!closestZone || zoneState !== 'red') return false;
            const distToZone = distanceToZone;
            const carIsAtStopZone = distToZone <= redStopBuffer && distToZone > -closestZoneExtent;
            return carIsAtStopZone || car.stoppedAtZone === closestZone.name;
        })();

        if (redLightStop) {
            // Red-light stop always wins — overrides car-following.
            if (car.stoppedAtZone !== closestZone.name) {
                car.stoppedAtZone = closestZone.name;
                console.log(`[STOPLICHT] Auto gestopt bij zone "${closestZone.name}" — licht is ROOD`);
            }
            // Send vehicleWaiting POST if not yet sent for this zone.
            if (!car.sentZones.includes(closestZone.name)) {
                car.sentZones.push(closestZone.name);
                const zoneId = closestZone.name;
                const payload = {
                    messages: [{ type: 'vehicleWaiting', message: { id: zoneId } }],
                    timestamp: new Date().toISOString()
                };
                postToBackends(payload);
            }
            car.setVelocity(0, 0);
        } else if (closestCarAhead) {
            const distanceToCarAhead = primaryAxisIsX
                ? (movingPositive ? closestCarAhead.x - car.x : car.x - closestCarAhead.x)
                : (movingPositive ? closestCarAhead.y - car.y : car.y - closestCarAhead.y);
            if (distanceToCarAhead < minDistance) {
                if (primaryAxisIsX) {
                    const followVelocityX = closestCarAhead.body.velocity.x + (movingPositive ? -10 : 10);
                    car.setVelocity(followVelocityX, desiredVelocityY);
                } else {
                    const followVelocityY = closestCarAhead.body.velocity.y + (movingPositive ? -10 : 10);
                    car.setVelocity(desiredVelocityX, followVelocityY);
                }
            } else if (distanceToCarAhead > minDistance + 20) {
                car.setVelocity(desiredVelocityX, desiredVelocityY);
            } else {
                if (primaryAxisIsX) {
                    car.setVelocity(closestCarAhead.body.velocity.x, desiredVelocityY);
                } else {
                    car.setVelocity(desiredVelocityX, closestCarAhead.body.velocity.y);
                }
            }
        } else if (closestZone) {
            const distanceToStopLine = distanceToZone;

            if (distanceToStopLine < 80 && distanceToStopLine > -closestZoneExtent && !car.sentZones.includes(closestZone.name)) {
                car.sentZones.push(closestZone.name);
                const zoneId = closestZone.name;
                const payload = {
                    messages: [{ type: 'vehicleWaiting', message: { id: zoneId } }]
                };
                postToBackends(payload);
            }

            const shouldStop = zoneState === 'red' &&
                (distanceToStopLine <= redStopBuffer || car.stoppedAtZone === closestZone.name);

            if (shouldStop) {
                if (car.stoppedAtZone !== closestZone.name) {
                    car.stoppedAtZone = closestZone.name;
                    console.log(`[STOPLICHT] Auto gestopt bij zone "${closestZone.name}" — licht is ROOD`);
                }
                car.setVelocity(0, 0);
            } else if (car.stoppedAtZone === closestZone.name && zoneState !== 'red') {
                car.stoppedAtZone = null;
                console.log(`[STOPLICHT] Zone "${closestZone.name}" is nu GROEN — auto rijdt weer`);
                car.setVelocity(desiredVelocityX, desiredVelocityY);
            } else if (zoneState !== 'red') {
                car.setVelocity(desiredVelocityX, desiredVelocityY);
            }
            else if (zoneState === 'red' &&
                     distanceToStopLine <= redStopBuffer &&
                     distanceToStopLine > -closestZone.width) {
                car.stoppedAtZone = closestZone.name;
                car.setVelocity(0, 0);
            } else {
                car.setVelocity(desiredVelocityX, desiredVelocityY);
            }
        } else {
            car.setVelocity(desiredVelocityX, desiredVelocityY);
        }
    });
}