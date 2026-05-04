const config = {
    type: Phaser.AUTO,
    width: 800,
    height: 600,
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
    g.fillRect(0, 0, 1000, 700);

    // Weg
    g.fillStyle(0x3a3a3a, 1);
    g.fillRect(0, 250, 1000, 200);

    // Fietspad
    g.fillStyle(0xb32020, 1);
    g.fillRect(0,450,1000,50);

    // Wegmarkering middenstreep
    g.lineStyle(4, 0xffffff, 1);
    g.beginPath();
    g.moveTo(0,350);
    g.lineTo(1000, 350);
    g.strokePath();

    // Stopstreep
    g.lineStyle(6, 0xffffff, 1);
    g.beginPath();
    g.moveTo(450, 250);
    g.lineTo(450, 450);
    g.strokePath();

    const car = this.physics.add.sprite(100, 400, 'car');
    car.setScale(0.3);
    car.setVelocityX(100);
    car.setCollideWorldBounds(true);
    cars.push(car);

    this.stopZone = this.add.zone(450, 400, 30, 100);
    this.physics.world.enable(this.stopZone);
    this.stopZone.body.setAllowGravity(false);
    this.stopZone.body.moves = false;

    this.lightText = this.add.text(20,20, 'Licht: rood', {
        fontSize: '24px',
        color: '#ffffff'
    });
}

function update(time, delta) {
    lightTimer += delta;

    if (lightTimer > 3000) {
        lightState = lightState === 'red' ? 'green' : 'red';
        lightTimer = 0;
        this.lightTimer.setText(' Licht: ${lightState}');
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
    });
}