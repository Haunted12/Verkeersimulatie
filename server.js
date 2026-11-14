// node server.js

const http = require('http');
const fs = require('fs');
const path = require('path');

const port = process.env.PORT || 5501;

const mime = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const distDir = path.join(process.cwd(), 'dist');
const staticRoot = fs.existsSync(path.join(distDir, 'index.html')) ? distDir : process.cwd();

let trafficLightStates = {};
let crossingGateStates = {};
let trainApproachStates = {};

function updateSystemState(payload) {
  if (!payload || !Array.isArray(payload.messages)) {
    console.warn('Payload mist messages array:', payload);
    return;
  }

  payload.messages.forEach((entry) => {
    if (!entry || !entry.type || !entry.message) {
      console.warn('Ongeldig message item:', entry);
      return;
    }

    if (entry.type === 'trafficLightState') {
      const { id, state } = entry.message;
      if (!id || typeof state !== 'string') {
        console.warn('Ongeldige trafficLightState:', entry);
        return;
      }

      trafficLightStates[id] = state.toLowerCase();
      return;
    }

    if (entry.type === 'crossingGate') {
      const { id, state } = entry.message;
      if (!id || typeof state !== 'string') {
        console.warn('Ongeldige crossingGate:', entry);
        return;
      }

      crossingGateStates[id] = state.toLowerCase();
      return;
    }

    if (entry.type === 'trainApproach') {
      const { id, expectedArrival } = entry.message;
      if (!id || typeof expectedArrival !== 'string') {
        console.warn('Ongeldige trainApproach:', entry);
        return;
      }

      trainApproachStates[id] = { id, expectedArrival };
    }

    console.warn('Onbekend message type:', entry.type, entry);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'GET' && pathname === '/data') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      trafficLightStates,
      crossingGateStates,
      trainApproachStates
    }));
    return;
  }

  if (req.method === 'POST' && (pathname === '/data' || pathname === '/post')) {
    console.log('POST', pathname, 'content-type:', req.headers['content-type'] || 'unknown');
    let body = '';
    req.on('data', chunk => (body += chunk.toString()));
    req.on('error', (err) => {
      console.warn('Request stream error:', err);
    });
    req.on('end', () => {
      try {
        const received = JSON.parse(body);
        updateSystemState(received);
        console.log('Received:', received);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
      } catch (e) {
        console.warn('Invalid JSON body:', body.slice(0, 500), e);
        res.writeHead(400);
        res.end('Invalid JSON');
      }
    });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Use POST /data (or /post) for JSON API' }));
    return;
  }

  let requestPath = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.join(staticRoot, requestPath);

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(data);
  });
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Server running on http://0.0.0.0:${port}`);
});
