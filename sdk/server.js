// Couch-multiplayer relay: one big-screen game (the "host") and up to MAX_PLAYERS phone remotes per room.
// It knows nothing about any game. Remotes' messages are stamped with their playerId and passed to the host;
// the host addresses remotes with `to` / `to-each`. See AGENTS.md for the protocol.
//
// Run: npm install && npm start      (PORT, MAX_PLAYERS and GAME_DIR are optional env vars)

const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = Math.max(1, parseInt(process.env.MAX_PLAYERS, 10) || 8);
const GAME_DIR = path.resolve(__dirname, process.env.GAME_DIR || 'public');   // your game: index.html + remote.html + assets
const SDK_DIR = path.join(__dirname, 'sdk');                                   // the infrastructure, served at /sdk

const app = express();
app.get('/remote', (req, res) => res.sendFile(path.join(GAME_DIR, 'remote.html')));
app.use('/sdk', express.static(SDK_DIR));
app.use(express.static(GAME_DIR));

app.get('/qr', async (req, res) => {
  const text = String(req.query.text || '');
  if (!text) return res.status(400).send('Missing text');
  // optional colours as hex (RRGGBB or RRGGBBAA, no #): /qr?text=…&dark=000000e6&light=ff3ca8
  const hex = (v, d) => (/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(String(v || '')) ? '#' + v : d);
  try {
    const buf = await QRCode.toBuffer(text, { errorCorrectionLevel: 'M', margin: 1, width: 256, color: { dark: hex(req.query.dark, '#000000ff'), light: hex(req.query.light, '#ffffffff') } });
    res.setHeader('Content-Type', 'image/png');
    res.send(buf);
  } catch { res.status(500).send('QR error'); }
});

// the LAN origin phones should open (localhost is useless to a phone)
app.get('/host', (req, res) => {
  const ip = getLanIPv4();
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const hostHeader = req.headers.host || '';
  const port = hostHeader.includes(':') ? hostHeader.split(':')[1] : String(PORT);
  const origin = ip ? `${proto}://${ip}:${port}` : `${proto}://${req.headers.host}`;
  res.json({ host: ip, origin, maxPlayers: MAX_PLAYERS });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, perMessageDeflate: false, maxPayload: 256 * 1024 });

// rooms: roomId -> { game, remotes: Map<ws, { id, name, glyph }>, nextPlayerId }
const rooms = new Map();
function getRoom(id) {
  if (!rooms.has(id)) rooms.set(id, { game: null, remotes: new Map(), nextPlayerId: 1 });
  return rooms.get(id);
}
function send(ws, obj) {
  if (ws && ws.readyState === ws.OPEN) ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
}
const cleanName = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9 .\-_!?']/g, '').replace(/\s+/g, ' ').trim().slice(0, 12);
const cleanGlyph = (s) => String(s || '').replace(/[^a-z0-9-]/g, '').slice(0, 16);

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  let roomId = null, role = null, playerId = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'ping') { send(ws, { type: 'pong', t: msg.t }); return; }

    /* ---- join ---- */
    if (msg.type === 'join') {
      if (roomId) return;   // one join per socket
      const id = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (!id) return;
      const room = getRoom(id);

      if (msg.role === 'game') {
        roomId = id; role = 'game';
        if (room.game && room.game !== ws) try { room.game.close(); } catch {}
        room.game = ws;
        send(ws, { type: 'joined', room: id, role, maxPlayers: MAX_PLAYERS });
        // a reloaded game screen gets everyone who's still holding a phone
        for (const [r, info] of room.remotes) {
          send(ws, { type: 'player-join', playerId: info.id, total: room.remotes.size, name: info.name || '', glyph: info.glyph || '' });
          send(r, { type: 'status', ready: true });
        }
        return;
      }

      if (!room.game) {
        send(ws, { type: 'error', code: 'room-not-found', message: 'Room does not exist' });
        if (room.remotes.size === 0) rooms.delete(id);
        return;
      }
      if (room.remotes.size >= MAX_PLAYERS) {
        send(ws, { type: 'error', code: 'room-full', message: `Room full (max ${MAX_PLAYERS})` });
        return;
      }
      roomId = id; role = 'remote';
      // a phone that dropped (sleep, network blip) gets its old id back, so the game can keep its score
      const want = parseInt(msg.playerId, 10);
      const taken = new Set([...room.remotes.values()].map((r) => r.id));
      playerId = want > 0 && want < room.nextPlayerId && !taken.has(want) ? want : room.nextPlayerId++;
      const info = { id: playerId, name: cleanName(msg.name), glyph: cleanGlyph(msg.glyph) };
      room.remotes.set(ws, info);
      send(ws, { type: 'joined', room: id, role, playerId });
      send(ws, { type: 'status', ready: true });
      send(room.game, { type: 'player-join', playerId, total: room.remotes.size, name: info.name, glyph: info.glyph });
      return;
    }
    if (!roomId) return;
    const room = getRoom(roomId);

    /* ---- remote → game ---- */
    if (role === 'remote') {
      const info = room.remotes.get(ws);
      if (!info) return;
      if (msg.type === 'profile') {
        info.name = cleanName(msg.name);
        info.glyph = cleanGlyph(msg.glyph);
        send(room.game, { type: 'profile', playerId, name: info.name, glyph: info.glyph });
        return;
      }
      send(room.game, { ...msg, playerId });
      return;
    }

    /* ---- game → remotes ---- */
    if (role === 'game') {
      if (msg.type === 'to') {
        // { type: 'to', data, playerId? | playerIds? }: no target means every remote
        const data = JSON.stringify(msg.data);
        const ids = msg.playerIds ? new Set(msg.playerIds) : msg.playerId != null ? new Set([msg.playerId]) : null;
        for (const [r, info] of room.remotes) if (!ids || ids.has(info.id)) send(r, data);
      } else if (msg.type === 'to-each') {
        // { type: 'to-each', map: { [playerId]: data } }: a different message per remote in one frame
        const map = msg.map || {};
        for (const [r, info] of room.remotes) if (map[info.id] !== undefined) send(r, map[info.id]);
      }
    }
  });

  ws.on('close', () => {
    if (!roomId) return;
    const room = getRoom(roomId);
    if (role === 'game') {
      if (room.game === ws) {
        room.game = null;
        for (const [r] of room.remotes) send(r, { type: 'status', ready: false });
      }
    } else {
      const info = room.remotes.get(ws);
      room.remotes.delete(ws);
      if (info) send(room.game, { type: 'player-leave', playerId: info.id, total: room.remotes.size });
    }
    if (!room.game && room.remotes.size === 0) rooms.delete(roomId);
  });
});

setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 15000);

function getLanIPv4() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets))
    for (const net of nets[name])
      if (net.family === 'IPv4' && !net.internal) return net.address;
  return null;
}

server.listen(PORT, '0.0.0.0', () => {
  const ip = getLanIPv4();
  console.log('Server running on:');
  console.log(`  • http://localhost:${PORT}`);
  if (ip) console.log(`  • http://${ip}:${PORT}`);
  console.log(`Serving the game from ${path.relative(__dirname, GAME_DIR) || '.'}/ and the SDK from /sdk`);
});
