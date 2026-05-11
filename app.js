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
let lightTimer = 0;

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

    let spawnRate = 10000; // in miliseconden

    carsGroup = this.physics.add.group();
    this.physics.add.collider(carsGroup, carsGroup);

    // Spawn mechanisme: Spawnt elke x seconden een auto
    this.time.addEvent({
        delay: spawnRate,
        callback: () => {
            const car = this.physics.add.sprite(160, 640, 'car');
            car.setScale(0.3);
            car.setVelocityX(100);
            car.setCollideWorldBounds(true);
            carsGroup.add(car);
            cars.push(car);
        },
        loop: true
    });

    // const car = this.physics.add.sprite(160, 640, 'car');
    // car.setScale(0.3);
    // car.setVelocityX(100);
    // car.setCollideWorldBounds(true);
    // cars.push(car);

    // Stopzone: Detectie voor een stoplicht
    this.stopZone = this.add.zone(720, 640, 48, 160);
    this.physics.world.enable(this.stopZone);
    this.stopZone.body.setAllowGravity(false);
    this.stopZone.body.moves = false;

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
    lightTimer += delta;

    if (lightTimer > 3000) {
        lightState = lightState === 'red' ? 'green' : 'red';
        lightTimer = 0;
        this.lightText.setText(`Licht: ${lightState}`);
    }

    cars.forEach(car => {
        const distance = Phaser.Math.Distance.Between(
            car.x, car.y,
            this.stopZone.x, this.stopZone.y
        );

        if (lightState === 'red' && distance < 80 && car.x < this.stopZone.x) {
            car.setVelocityX(0);
        } else {
            car.setVelocityX(100);
        }

        if (Phaser.Geom.Intersects.RectangleToRectangle(car.getBounds(), this.DestroyZone.getBounds())) {
            car.destroy();
            cars = cars.filter(c => c !== car);
        }
    });
}