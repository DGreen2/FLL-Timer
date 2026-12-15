import express from 'express';
import { WebSocketServer } from 'ws';
import { createServer } from 'http';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync } from 'fs';
import { createHash, timingSafeEqual } from 'crypto';
import { networkInterfaces } from 'os';
import { reverse as dnsReverse } from 'dns/promises';
import { parse } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
// Version comes from package.json (read when the server starts, so it shows what is actually running)
const VERSION = JSON.parse(readFileSync(join(__dirname, 'package.json'), 'utf8')).version;
const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

// Store timer state per room code
const rooms = new Map();

function getRoom(roomCode) {
  if (!rooms.has(roomCode)) {
    rooms.set(roomCode, {
      timeLeft: 150,
      isRunning: false,
      startTime: null,
      clients: new Set()
    });
  }
  return rooms.get(roomCode);
}

app.use(express.static('public'));
app.use('/sounds', express.static('sounds'));

// Status: active rooms and how many devices are connected to each
function getStatus() {
  const activeRooms = [...rooms.entries()]
    .filter(([, room]) => room.clients.size > 0)
    .map(([code, room]) => ({
      room: code,
      devices: room.clients.size,
      isRunning: room.isRunning,
      timeLeft: room.timeLeft
    }))
    .sort((a, b) => a.room.localeCompare(b.room));
  return {
    version: VERSION,
    activeRooms: activeRooms.length,
    totalDevices: activeRooms.reduce((sum, r) => sum + r.devices, 0),
    rooms: activeRooms
  };
}

// Per-device details (shown on the /status page only, not in /status.json)
const hostnameCache = new Map();

function cleanIp(addr = '') {
  if (addr === '::1') return '127.0.0.1';
  return addr.replace(/^::ffff:/, '');
}

function isPrivateIp(ip) {
  return /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip)
    || /^(fe80|fc|fd)/i.test(ip);
}

// When hosted online, the server sits behind the host's proxy, so the connection's own address is the
// proxy's. Use the address the proxy reports instead. This is only trusted when the connection comes
// from a private/loopback address (a proxy on the same network) or TRUST_PROXY=1 is set.
const TRUST_PROXY = ['1', 'true'].includes(String(process.env.TRUST_PROXY).toLowerCase());

function getClientIp(req) {
  const direct = cleanIp(req.socket.remoteAddress);
  if (!(TRUST_PROXY || isPrivateIp(direct))) return direct;
  const h = req.headers;
  const forwarded = h['cf-connecting-ip'] || h['fly-client-ip'] || h['x-real-ip']
    || (h['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded ? cleanIp(forwarded) : direct;
}

// Best-effort reverse DNS lookup for local devices; many networks have no hostnames, so this may stay empty.
// Skipped for public addresses (online visitors), where it would only return an ISP's name.
async function lookupHostname(ip) {
  if (!isPrivateIp(ip)) return '';
  if (hostnameCache.has(ip)) return hostnameCache.get(ip);
  let name = '';
  try {
    const names = await Promise.race([
      dnsReverse(ip),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1500))
    ]);
    name = names[0] || '';
  } catch (e) {
    name = '';
  }
  hostnameCache.set(ip, name);
  return name;
}

function describeDevice(userAgent = '') {
  let os = 'Unknown device';
  if (/AFT[A-Z0-9]+/.test(userAgent)) os = 'Fire TV / Fire Stick';
  else if (/Windows/i.test(userAgent)) os = 'Windows';
  else if (/iPhone/i.test(userAgent)) os = 'iPhone';
  else if (/iPad/i.test(userAgent)) os = 'iPad';
  else if (/Android/i.test(userAgent)) os = 'Android';
  else if (/CrOS/i.test(userAgent)) os = 'Chromebook';
  else if (/Mac OS X|Macintosh/i.test(userAgent)) os = 'Mac';
  else if (/Linux/i.test(userAgent)) os = 'Linux';
  let browser = '';
  if (/Silk\//.test(userAgent)) browser = 'Silk';
  else if (/Edg\//.test(userAgent)) browser = 'Edge';
  else if (/Firefox\//.test(userAgent)) browser = 'Firefox';
  else if (/Chrome\/|CriOS\//.test(userAgent)) browser = 'Chrome';
  else if (/Safari\//.test(userAgent)) browser = 'Safari';
  return browser ? `${os} (${browser})` : os;
}

function formatDuration(ms) {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function getDeviceList() {
  const devices = [];
  for (const [code, room] of rooms) {
    for (const ws of room.clients) {
      devices.push({
        room: code,
        ip: ws.ip || '',
        hostname: ws.hostname || '',
        device: describeDevice(ws.userAgent),
        connected: formatDuration(Date.now() - (ws.connectedAt || Date.now()))
      });
    }
  }
  return devices.sort((a, b) => a.room.localeCompare(b.room) || a.ip.localeCompare(b.ip));
}

// Addresses other devices can use to reach this server (one per network adapter)
function getServerAddresses() {
  const addresses = [];
  for (const [name, nets] of Object.entries(networkInterfaces())) {
    for (const net of nets || []) {
      // Some Node versions report family as the number 4, others as 'IPv4'
      if ((net.family === 'IPv4' || net.family === 4) && !net.internal) {
        addresses.push({ adapter: name, url: `http://${net.address}:${PORT}` });
      }
    }
  }
  return addresses;
}

// How other devices reach the server. Hosted online (behind a proxy, or PUBLIC_URL set) this is the site's
// own address, with no port. Run locally it is the list of this computer's network addresses.
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');

function getAccessInfo(req) {
  const h = req.headers;
  if (PUBLIC_URL) return { hosted: true, urls: [{ url: PUBLIC_URL }] };
  if (h['x-forwarded-proto'] || h['x-forwarded-host'] || h['x-forwarded-for']) {
    const proto = (h['x-forwarded-proto'] || 'https').split(',')[0].trim();
    const host = (h['x-forwarded-host'] || h.host || '').split(',')[0].trim();
    return { hosted: true, urls: [{ url: `${proto}://${host}` }] };
  }
  return { hosted: false, urls: getServerAddresses() };
}

// Optional password for the /status page (it lists device IP addresses). Set STATUS_PASSWORD to turn it on;
// the browser asks for a password (any username). Recommended when hosted online.
const STATUS_PASSWORD = process.env.STATUS_PASSWORD || '';
const sha256 = (s) => createHash('sha256').update(String(s)).digest();

function requireStatusPassword(req, res, next) {
  if (!STATUS_PASSWORD) return next();
  const [scheme, encoded] = (req.headers.authorization || '').split(' ');
  if (scheme === 'Basic' && encoded) {
    const supplied = Buffer.from(encoded, 'base64').toString().split(':').slice(1).join(':');
    if (timingSafeEqual(sha256(supplied), sha256(STATUS_PASSWORD))) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="Timer status"').status(401).send('Password required');
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

app.get('/status.json', (req, res) => res.json(getStatus()));

app.get('/status', requireStatusPassword, (req, res) => {
  const s = getStatus();
  const rows = s.rooms.map(r =>
    `<tr><td>${escapeHtml(r.room)}</td><td>${r.devices}</td><td>${r.isRunning ? 'Running' : 'Stopped'}</td></tr>`
  ).join('') || '<tr><td colspan="3">No active rooms</td></tr>';
  const access = getAccessInfo(req);
  const addressItems = access.urls.map(a =>
    `<li><b>${escapeHtml(a.url)}</b>${a.adapter ? ` <span class="small">(${escapeHtml(a.adapter)})</span>` : ''}</li>`
  ).join('') || '<li>No network connection found</li>';
  const addressIntro = access.hosted
    ? 'This timer is hosted online. Other devices open:'
    : 'Other devices connect to this server at:';
  const addressNote = access.hosted
    ? 'Add <b>/roomname</b> to the end to go straight to a room.'
    : 'If there are several addresses, use the one on the same network as the other devices (usually Wi-Fi or Ethernet). Add <b>/roomname</b> to the end to go straight to a room.';
  const deviceRows =getDeviceList().map(d =>
    `<tr><td>${escapeHtml(d.room)}</td><td>${escapeHtml(d.ip)}</td><td>${escapeHtml(d.hostname)}</td><td>${escapeHtml(d.device)}</td><td>${escapeHtml(d.connected)}</td></tr>`
  ).join('') || '<tr><td colspan="5">No devices connected</td></tr>';
  res.send(`<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta http-equiv="refresh" content="5">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Timer Status</title>
<style>
  body { font-family: sans-serif; background: #000; color: #fff; padding: 20px; }
  table { border-collapse: collapse; margin-top: 15px; }
  th, td { border: 1px solid #555; padding: 8px 16px; text-align: left; }
  th { background: #222; }
  .small { color: #aaa; font-size: 0.9em; }
</style></head><body>
<h1>Timer Status</h1>
<p>${addressIntro}</p>
<ul>${addressItems}</ul>
<p class="small">${addressNote}</p>
<p>Active rooms: <b>${s.activeRooms}</b> &nbsp; Total devices: <b>${s.totalDevices}</b></p>
<table><tr><th>Room</th><th>Devices</th><th>Timer</th></tr>${rows}</table>
<h2>Connected devices</h2>
<table><tr><th>Room</th><th>IP address</th><th>Hostname</th><th>Device</th><th>Connected</th></tr>${deviceRows}</table>
<p class="small">Hostname is looked up from the network's DNS and is often blank. Every open timer page is one device, even if it is on the same computer as another.</p>
<p class="small">Version ${escapeHtml(VERSION)}. Refreshes every 5 seconds. JSON version: <a href="/status.json" style="color:#4caf50">/status.json</a></p>
</body></html>`);
});

// Direct room links: http://host:port/<room> serves the timer page, and the page joins that room
const RESERVED_PATHS = ['status', 'sounds'];
app.get('/:room', (req, res, next) => {
  const room = req.params.room;
  if (!/^[a-z0-9_-]{3,20}$/i.test(room) || RESERVED_PATHS.includes(room.toLowerCase())) return next();
  res.sendFile(join(__dirname, 'public', 'index.html'));
});

wss.on('connection', (ws, req) => {
  const { query } = parse(req.url, true);
  const roomCode = query.room?.toLowerCase();
  
  if (!roomCode || roomCode.length < 3 || roomCode.length > 20) {
    ws.close();
    return;
  }
  
  const room = getRoom(roomCode);
  room.clients.add(ws);
  ws.roomCode = roomCode;
  ws.ip = getClientIp(req);
  ws.userAgent = req.headers['user-agent'] || '';
  ws.connectedAt = Date.now();
  lookupHostname(ws.ip).then(name => { ws.hostname = name; });
  
  // Send current state to new client
  ws.send(JSON.stringify({ type: 'state', timeLeft: room.timeLeft, isRunning: room.isRunning, startTime: room.startTime }));

  ws.on('message', (message) => {
    const data = JSON.parse(message);
    const room = getRoom(ws.roomCode);
    
    switch(data.type) {
      case 'sync':
        // Send server time back for clock synchronization
        ws.send(JSON.stringify({ 
          type: 'sync', 
          serverTime: Date.now(),
          clientTime: data.clientTime 
        }));
        break;
        
      case 'start':
        room.isRunning = true;
        room.startTime = Date.now();
        broadcastToRoom(ws.roomCode, { type: 'start', timeLeft: room.timeLeft, isRunning: room.isRunning, startTime: room.startTime });
        break;
      
      case 'stop':
        if (room.isRunning) {
          room.isRunning = false;
          room.timeLeft = data.timeLeft;
          broadcastToRoom(ws.roomCode, { type: 'stop', timeLeft: room.timeLeft, isRunning: room.isRunning, startTime: room.startTime });
        }
        break;
      
      case 'end':
        room.isRunning = false;
        room.timeLeft = 0;
        broadcastToRoom(ws.roomCode, { type: 'end', timeLeft: room.timeLeft, isRunning: room.isRunning, startTime: room.startTime });
        break;
      
      case 'reset':
        room.timeLeft = 150;
        room.isRunning = false;
        room.startTime = null;
        broadcastToRoom(ws.roomCode, { type: 'reset', timeLeft: room.timeLeft, isRunning: room.isRunning, startTime: room.startTime });
        break;
    }
  });
  
  ws.on('close', () => {
    const room = rooms.get(ws.roomCode);
    if (room) {
      room.clients.delete(ws);
      // Clean up empty rooms after 5 minutes
      if (room.clients.size === 0) {
        setTimeout(() => {
          const r = rooms.get(ws.roomCode);
          if (r && r.clients.size === 0) {
            rooms.delete(ws.roomCode);
          }
        }, 300000);
      }
    }
  });
});

function broadcastToRoom(roomCode, data) {
  const room = rooms.get(roomCode);
  if (room) {
    room.clients.forEach(client => {
      if (client.readyState === 1) {
        client.send(JSON.stringify(data));
      }
    });
  }
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Timer server v${VERSION} running on http://localhost:${PORT}`);
  console.log(`Access from other devices using your local IP on port ${PORT}`);
});
