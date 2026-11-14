import '../style.css';
import {
    createGame,
    setSimulationRendering,
    setDeathListener,
    setPollListener,
    setHoverListener,
    setFrameListener,
    setHoverEnabled,
    describeVehicle
} from './simulation.js';
import { createView } from './view3d.js';

const stage = document.getElementById('stage');
const phaserRoot = document.getElementById('phaser-root');
const threeCanvas = document.getElementById('three-canvas');
const deathsEl = document.getElementById('deaths');
const pillEl = document.getElementById('connection');
const tooltipEl = document.getElementById('tooltip');
const legendEl = document.getElementById('legend');
const presetBar = document.getElementById('presets');
const attractEl = document.getElementById('attract');
const viewButton = document.getElementById('view-toggle');
const presentButton = document.getElementById('presentation');
const idsButton = document.getElementById('ids-toggle');

const params = new URLSearchParams(window.location.search);
let mode = '3d';
let presentation = params.get('present') === '1';
let pinned = false;
let webglOk = true;

let view = null;
try {
    view = createView(threeCanvas, {
        onAttract(on) {
            attractEl.hidden = !on;
        }
    });
} catch (error) {
    webglOk = false;
    mode = '2d';
    console.warn('WebGL niet beschikbaar, 2D blijft actief.', error);
}

const presetLabels = {
    overzicht: 'Overzicht',
    detail: 'Detail',
    west: 'West',
    oost: 'Oost',
    zuid: 'Zuid',
    spoor: 'Spoor',
    boven: 'Boven'
};

if (view) {
    for (const name of view.presetNames) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = presetLabels[name] || name;
        button.addEventListener('click', () => view.goPreset(name));
        presetBar.appendChild(button);
    }
}

setDeathListener(value => {
    deathsEl.textContent = `Deaths: ${value}`;
});
deathsEl.textContent = 'Deaths: 0';

setPollListener(ok => {
    pillEl.classList.toggle('ok', ok);
    pillEl.classList.toggle('bad', !ok);
    pillEl.textContent = ok ? 'Verbonden' : 'Geen verbinding';
});

function placeTooltip(x, y, text) {
    if (!text) {
        if (!pinned) tooltipEl.hidden = true;
        return;
    }
    tooltipEl.hidden = false;
    tooltipEl.textContent = text;
    tooltipEl.style.left = `${x + 14}px`;
    tooltipEl.style.top = `${y + 14}px`;
}

setHoverListener((vehicle, x, y) => {
    if (mode !== '2d' || pinned) return;
    placeTooltip(x, y, vehicle ? describeVehicle(vehicle) : '');
});

setFrameListener(scene => {
    const cars = scene.simCars ? scene.simCars.length : 0;
    const bikes = scene.simBikes ? scene.simBikes.length : 0;
    const train = scene.train && scene.train.active ? 1 : 0;
    stage.dataset.vehicles = String(cars + bikes + train);
    stage.dataset.gate = scene.crossingGateState || 'open';
    if (view) view.sync(scene);
});

createGame('phaser-root');

function applyPresentation() {
    document.body.classList.toggle('presentation', presentation);
    presentButton.classList.toggle('active', presentation);
    presentButton.setAttribute('aria-pressed', presentation ? 'true' : 'false');
}

function applyMode() {
    const is3d = mode === '3d' && webglOk;
    mode = is3d ? '3d' : '2d';
    threeCanvas.hidden = !is3d;
    phaserRoot.classList.toggle('is-hidden', is3d);
    presetBar.hidden = !is3d;
    setSimulationRendering(!is3d);
    setHoverEnabled(!is3d);
    if (view) view.setActive(is3d);
    viewButton.textContent = is3d ? 'Toon 2D' : 'Toon 3D';
    viewButton.setAttribute('aria-pressed', is3d ? 'true' : 'false');
    if (!is3d) attractEl.hidden = true;
    pinned = false;
    tooltipEl.hidden = true;
    if (is3d && view) view.resize();
}

viewButton.addEventListener('click', () => {
    if (!webglOk) return;
    mode = mode === '3d' ? '2d' : '3d';
    applyMode();
});

document.getElementById('fullscreen').addEventListener('click', () => {
    if (!document.fullscreenElement) {
        stage.requestFullscreen?.() || document.documentElement.requestFullscreen?.();
    } else {
        document.exitFullscreen?.();
    }
});

presentButton.addEventListener('click', () => {
    presentation = !presentation;
    applyPresentation();
});

idsButton.addEventListener('click', () => {
    const on = idsButton.classList.toggle('active');
    idsButton.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (view) view.setShowIds(on);
});

threeCanvas.addEventListener('pointermove', event => {
    if (mode !== '3d' || !view || pinned) return;
    const hit = view.pick(event.clientX, event.clientY);
    placeTooltip(event.clientX, event.clientY, hit ? hit.label : '');
});

threeCanvas.addEventListener('click', event => {
    if (mode !== '3d' || !view) return;
    const hit = view.pick(event.clientX, event.clientY);
    if (!hit) {
        pinned = false;
        tooltipEl.hidden = true;
        return;
    }
    pinned = true;
    placeTooltip(event.clientX, event.clientY, hit.label);
});

phaserRoot.addEventListener('click', event => {
    if (mode !== '2d') return;
    if (tooltipEl.hidden) {
        pinned = false;
        return;
    }
    pinned = !pinned;
    if (!pinned) tooltipEl.hidden = true;
    else placeTooltip(event.clientX, event.clientY, tooltipEl.textContent);
});

window.addEventListener('resize', () => {
    if (view && mode === '3d') view.resize();
});
document.addEventListener('fullscreenchange', () => {
    if (view && mode === '3d') view.resize();
});

applyPresentation();
applyMode();
legendEl.hidden = false;
