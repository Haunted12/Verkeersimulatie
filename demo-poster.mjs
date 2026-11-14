// Opt-in demo backend. Not started by the page or by server.js.
// Speaks the existing POST /post contract on this machine's state broker.

const base = process.env.DEMO_URL || 'http://127.0.0.1:5501';
const chaos = process.argv.includes('--chaos');
const ids = ['2.1', '3.1', '8.1', '4.1', '6.1', '32.1', '24.1', '21.1'];

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function post(messages) {
    const body = {
        messages,
        timestamp: new Date().toISOString()
    };
    const response = await fetch(base + '/post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    console.log(response.status, messages.map(entry => `${entry.type} ${JSON.stringify(entry.message)}`).join(' | '));
}

function lights(greenIds) {
    const open = new Set(Array.isArray(greenIds) ? greenIds : greenIds ? [greenIds] : []);
    return ids.map(id => ({
        type: 'trafficLightState',
        message: { id, state: open.has(id) ? 'green' : 'red' }
    }));
}

async function phase(label, messages, ms) {
    console.log('[demo]', label);
    await post(messages);
    await sleep(ms);
}

async function cycle() {
    await phase('alles rood, spoorboom open', [
        ...lights([]),
        { type: 'crossingGate', message: { id: 'rail-1', state: 'open' } }
    ], 4000);

    for (const id of ids) {
        await phase(`groen ${id}`, lights(id), 2500);
        await phase(`rood ${id}`, lights([]), 800);
    }

    const arrival = new Date(Date.now() + 2000).toISOString();
    await phase('spoorboom dicht + trein', [
        ...lights(['8.1', '2.1']),
        { type: 'crossingGate', message: { id: 'rail-1', state: 'closed' } },
        { type: 'trainApproach', message: { id: 'train-demo', expectedArrival: arrival } }
    ], 8000);

    await phase('spoorboom open', [
        { type: 'crossingGate', message: { id: 'rail-1', state: 'open' } }
    ], 2000);

    if (!chaos) return;

    await phase('chaos: kruisende groenen', [
        ...lights(['8.1', '2.1', '6.1', '4.1'])
    ], 8000);

    const openArrival = new Date(Date.now() + 1500).toISOString();
    await phase('chaos: trein bij open boom', [
        ...lights(['8.1', '3.1']),
        { type: 'crossingGate', message: { id: 'rail-1', state: 'open' } },
        { type: 'trainApproach', message: { id: 'train-demo', expectedArrival: openArrival } }
    ], 8000);

    await phase('chaos: alles groen', [
        ...lights(ids)
    ], 12000);
}

console.log('Demo-poster naar', base + '/post', chaos ? '(chaos aan)' : '(veilig, chaos uit)');
for (;;) {
    await cycle();
}
