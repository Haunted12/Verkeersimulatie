let backendUrl = (typeof window !== 'undefined') ? '/data' : 'http://172.16.48.202:8000/post';
let AllowPOST = false;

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
let lightState = 'red';

const game = new Phaser.Game(config);

function preload() {
    this.load.image('car', 'assets/car.png');
}

function create() {

    const g = this.add.graphics();

    // Gras
    g.fillStyle(0x4c7a34, 1);
    g.fillRect(0, 0, 1600, 1600);

    // Weg
    g.fillStyle(0x3a3a3a, 1);
    g.fillRect(0, 400, 1600, 320);

    // Fietspad
    g.fillStyle(0xb32020, 1);
    g.fillRect(0, 720, 1600, 80);

    // Wegmarkering middenstreep
    g.lineStyle(4, 0xffffff, 1);
    g.beginPath();
    g.moveTo(0, 560);
    g.lineTo(1600, 560);
    g.strokePath();

    // Stopstreep
    g.lineStyle(6, 0xffffff, 1);
    g.beginPath();
    g.moveTo(720, 400);
    g.lineTo(720, 800);
    g.strokePath();

    let spawnRate = 5000; // in miliseconden

    carsGroup = this.physics.add.group();

    // Spawn mechanisme: Spawnt elke x seconden een auto
    this.time.addEvent({
        delay: spawnRate,
        callback: () => {
            const car = this.physics.add.sprite(160, 640, 'car');
            car.setScale(0.3);
            car.setVelocityX(100);
            car.setCollideWorldBounds(true);
            car.sentZones = [];
            car.stoppedAtZone = null;
            carsGroup.add(car);
            cars.push(car);
        },
        loop: true
    });

    // Stopzones: Detectie voor stoplichten
    this.stopZones = [];

    const stopZone1 = this.add.zone(720, 640, 48, 160);
    stopZone1.name = '8.1';
    this.physics.world.enable(stopZone1);
    stopZone1.body.setAllowGravity(false);
    stopZone1.body.moves = false;
    this.stopZones.push(stopZone1);

    // Destroyzone: Detectie voor het vernietigen van auto's
    this.DestroyZone = this.add.zone(1600, 640, 48, 160);
    this.physics.world.enable(this.DestroyZone);
    this.DestroyZone.body.setAllowGravity(false);
    this.DestroyZone.body.moves = false;

    this.lightText = this.add.text(20, 20, 'Licht: rood', {
        fontSize: '24px',
        color: '#ffffff'
    });
}

function update(time, delta) {
    cars.forEach(car => {
        const carFront = car.getBounds().right;

        const stopZonesAhead = this.stopZones.filter(
            zone => zone.getBounds().left > car.getBounds().left || car.stoppedAtZone === zone.name
        );
        const closestZone = stopZonesAhead.length > 0 ?
            stopZonesAhead.reduce((closest, zone) =>
                zone.getBounds().left - car.getBounds().left < closest.getBounds().left - car.getBounds().left ? zone : closest)
            : null;

        const carsAhead = cars.filter(c => c.x > car.x && Math.abs(c.y - car.y) < 50);
        const closestCarAhead = carsAhead.length > 0 ?
            carsAhead.reduce((closest, c) => c.x < closest.x ? c : closest) : null;

        const minDistance = 160;

        if (closestCarAhead) {
            const distanceToCarAhead = closestCarAhead.x - car.x;
            if (distanceToCarAhead < minDistance) {
                car.setVelocityX(closestCarAhead.body.velocity.x - 10);
            } else if (distanceToCarAhead > minDistance + 20) {
                car.setVelocityX(100);
            } else {
                car.setVelocityX(closestCarAhead.body.velocity.x);
            }
        } else if (closestZone) {
            const distanceToStopLine = closestZone.getBounds().left - carFront;

            // POST versturen als de auto binnen 80px van de stopzone komt (eenmalig per zone)
            if (distanceToStopLine < 80 && distanceToStopLine > -closestZone.width && !car.sentZones.includes(closestZone.name)) {
                car.sentZones.push(closestZone.name);
                const zoneId = closestZone.name;
                if (AllowPOST) {
                    fetch(backendUrl, {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify({
                        "messages":[
                            {
                                "type": "vehicleWaiting",
                                "message": {
                                    "id": zoneId
                                }
                            }
                        ]
                    })
                });
                    console.log(`POST verstuurd voor zone ${zoneId}`);
                }
            }

            const shouldStop = lightState === 'red' &&
                (distanceToStopLine <= 5 || car.stoppedAtZone === closestZone.name);

            if (shouldStop) {
                if (car.stoppedAtZone !== closestZone.name) {
                    car.stoppedAtZone = closestZone.name;
                    console.log(`[STOPLICHT] Auto gestopt bij zone "${closestZone.name}" — licht is ROOD`);
                }
                car.setVelocityX(0);
            } else if (car.stoppedAtZone === closestZone.name && lightState !== 'red') {
                car.stoppedAtZone = null;
                console.log(`[STOPLICHT] Zone "${closestZone.name}" is nu GROEN — auto rijdt weer`);
                car.setVelocityX(100);
            } else if (lightState !== 'red') {
                car.setVelocityX(100);
            }
            else {
                car.setVelocityX(100);
            }
        } else {
            car.setVelocityX(100);
        }

        if (Phaser.Geom.Intersects.RectangleToRectangle(car.getBounds(), this.DestroyZone.getBounds())) {
            car.destroy();
            cars = cars.filter(c => c !== car);
        }
    });
}