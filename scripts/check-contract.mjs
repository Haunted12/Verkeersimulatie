import fs from 'node:fs';

const protocol = fs.readFileSync(new URL('../src/protocol.js', import.meta.url), 'utf8');
const simulation = fs.readFileSync(new URL('../src/simulation.js', import.meta.url), 'utf8');
const golden = JSON.parse(fs.readFileSync(new URL('../fixtures/golden-outbound.json', import.meta.url), 'utf8'));

const required = [
    "const ip = '172.16.49.21'",
    'const port = 8000',
    "'/data'",
    "'/post'",
    'export const POLL_MS = 1000',
    "type: 'vehicleWaiting'",
    "type: 'trainApproach'",
    "id: 'train-1'"
];
for (const snippet of required) {
    if (!protocol.includes(snippet)) {
        console.error('protocol.js mist:', snippet);
        process.exit(1);
    }
}
if (!simulation.includes('POLL_MS')) {
    console.error('de poll gebruikt POLL_MS niet');
    process.exit(1);
}
if (simulation.includes('172.16.49.') || simulation.includes('websocket') || simulation.includes('WebSocket')) {
    console.error('simulation.js wijkt af van het transport');
    process.exit(1);
}

const allowedIds = new Set(['2.1', '3.1', '8.1', '4.1', '6.1', '32.1', '24.1', '21.1']);
const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function checkBody(url, body) {
    if (url !== 'http://172.16.49.21:8000/post' && url !== '/post') {
        throw new Error('onbekende url ' + url);
    }
    if (!body || !Array.isArray(body.messages) || body.messages.length !== 1) {
        throw new Error('messages moet lengte 1 zijn');
    }
    const entry = body.messages[0];
    const keys = Object.keys(body).sort();
    if (entry.type === 'vehicleWaiting') {
        const msgKeys = Object.keys(entry.message).sort().join(',');
        if (msgKeys !== 'id') throw new Error('vehicleWaiting message keys ' + msgKeys);
        if (!allowedIds.has(entry.message.id)) throw new Error('onbekend zone-id ' + entry.message.id);
        if (keys.join(',') === 'messages,timestamp') {
            if (!iso.test(body.timestamp)) throw new Error('timestamp geen ISO');
        } else if (keys.join(',') !== 'messages') {
            throw new Error('vehicleWaiting extra velden ' + keys.join(','));
        }
        return entry.type + (keys.includes('timestamp') ? '+ts' : '');
    }
    if (entry.type === 'trainApproach') {
        const msgKeys = Object.keys(entry.message).sort().join(',');
        if (msgKeys !== 'expectedArrival,id') throw new Error('trainApproach keys ' + msgKeys);
        if (entry.message.id !== 'train-1') throw new Error('train id ' + entry.message.id);
        if (!iso.test(entry.message.expectedArrival) || !iso.test(body.timestamp)) {
            throw new Error('trein-tijden');
        }
        if (keys.join(',') !== 'messages,timestamp') throw new Error('train extra velden');
        return 'trainApproach';
    }
    throw new Error('onbekend type ' + entry.type);
}

for (const sample of golden.samples) {
    checkBody(sample.url, sample.body);
}

const capturePath = process.argv[2];
if (capturePath) {
    const posts = JSON.parse(fs.readFileSync(capturePath, 'utf8'));
    const seen = new Set();
    for (const post of posts) {
        const body = JSON.parse(post.body);
        seen.add(post.url + ' ' + checkBody(post.url, body));
    }
    const need = [
        'http://172.16.49.21:8000/post vehicleWaiting+ts',
        '/post vehicleWaiting+ts',
        'http://172.16.49.21:8000/post vehicleWaiting',
        '/post vehicleWaiting'
    ];
    for (const item of need) {
        if (!seen.has(item)) {
            console.error('capture mist', item);
            console.error('gezien', [...seen]);
            process.exit(1);
        }
    }
    console.log('capture ok', posts.length, 'posts', [...seen].join(' | '));
}

console.log('contract ok');
