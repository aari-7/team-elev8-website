// Team Elev8 7539 — site server
// Serves the built site (dist/) and runs the signalling relay for Elev8 Live.
// Video and audio never pass through this process: it only introduces browsers
// to each other (WebRTC), relays chat, and checks host codes.

import express from 'express';
import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const DATA = process.env.DATA_DIR || join(ROOT, 'data');
const portFlag = process.argv.indexOf('--port');
const PORT = Number((portFlag > -1 && process.argv[portFlag + 1]) || process.env.PORT || 8787);
const MAX_VIEWERS = Number(process.env.MAX_VIEWERS || 40);
const MAX_PRESENTERS = 4;

mkdirSync(DATA, { recursive: true });

/* ---------- host codes ---------- */

const CODES_FILE = join(DATA, 'host-codes.json');
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L

function randomCode(groups, size) {
  const bytes = randomBytes(groups * size);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    if (i && i % size === 0) out += '-';
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

function loadCodes() {
  if (existsSync(CODES_FILE)) {
    try {
      return JSON.parse(readFileSync(CODES_FILE, 'utf8'));
    } catch {
      console.error('host-codes.json is unreadable; refusing to overwrite it. Fix or delete the file.');
      process.exit(1);
    }
  }
  const fresh = { admin: randomCode(3, 4), codes: [] };
  writeFileSync(CODES_FILE, JSON.stringify(fresh, null, 2));
  return fresh;
}

const store = loadCodes();
const saveCodes = () => writeFileSync(CODES_FILE, JSON.stringify(store, null, 2));
const adminCode = () => process.env.ADMIN_CODE || store.admin;
const normalise = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function safeEqual(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// Returns 'admin', 'host' or null.
function checkCode(input) {
  const code = normalise(input);
  if (!code) return null;
  if (safeEqual(code, normalise(adminCode()))) return 'admin';
  const hit = store.codes.find((c) => !c.revoked && safeEqual(code, normalise(c.code)));
  if (hit) return 'host';
  // Codes set by the team in the host's settings survive restarts and redeploys.
  return envCodes().some((c) => safeEqual(code, c)) ? 'host' : null;
}

// HOST_CODES="Priya:ABCD-2345, Workshop team:WXYZ-6789" (the label is optional).
function envCodes() {
  return String(process.env.HOST_CODES || '')
    .split(',')
    .map((entry) => normalise(entry.split(':').pop()))
    .filter((c) => c.length >= 6);
}

/* ---------- small rate limiter ---------- */

const buckets = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now > b.reset) {
    buckets.set(key, { n: 1, reset: now + windowMs });
    return false;
  }
  b.n += 1;
  return b.n > max;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (now > b.reset) buckets.delete(k);
}, 60_000).unref();

const ipOf = (req) =>
  (process.env.TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '') ||
  req.socket.remoteAddress ||
  'unknown';

/* ---------- http ---------- */

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '8kb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self), geolocation=()');
  next();
});

app.get('/api/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));

app.get('/api/ice', (_req, res) => {
  const iceServers = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL.split(',').map((s) => s.trim()),
      username: process.env.TURN_USERNAME || '',
      credential: process.env.TURN_CREDENTIAL || '',
    });
  }
  res.json({ iceServers });
});

// Host-code management. Every call needs the admin code.
app.post('/api/codes', (req, res) => {
  const ip = ipOf(req);
  if (limited(`code:${ip}`, 10, 10 * 60_000)) return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
  if (checkCode(req.body?.admin) !== 'admin') return res.status(403).json({ error: 'That is not the admin code.' });
  buckets.delete(`code:${ip}`);

  const { action } = req.body;
  if (action === 'mint') {
    const label = String(req.body.label || '').trim().slice(0, 60) || 'Unnamed host';
    const entry = { code: randomCode(2, 4), label, createdAt: new Date().toISOString(), revoked: false };
    store.codes.push(entry);
    saveCodes();
  } else if (action === 'revoke') {
    const target = normalise(req.body.code);
    const entry = store.codes.find((c) => normalise(c.code) === target);
    if (!entry) return res.status(404).json({ error: 'No such code.' });
    entry.revoked = true;
    saveCodes();
  } else if (action !== 'list') {
    return res.status(400).json({ error: 'Unknown action.' });
  }
  res.json({ codes: store.codes.filter((c) => !c.revoked) });
});

// Contact form. Messages are appended to data/messages.json for mentors to read.
const MESSAGES_FILE = join(DATA, 'messages.json');
app.post('/api/contact', (req, res) => {
  if (limited(`contact:${ipOf(req)}`, 5, 60 * 60_000)) return res.status(429).json({ error: 'Too many messages from this connection. Please try again later.' });
  const b = req.body || {};
  if (b.website) return res.json({ ok: true }); // honeypot
  const name = String(b.name || '').trim().slice(0, 80);
  const email = String(b.email || '').trim().slice(0, 120);
  const topic = String(b.topic || '').trim().slice(0, 40);
  const message = String(b.message || '').trim().slice(0, 3000);
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || message.length < 10) {
    return res.status(400).json({ error: 'Please add your name, a valid email and a message of at least 10 characters.' });
  }
  let all = [];
  try {
    if (existsSync(MESSAGES_FILE)) all = JSON.parse(readFileSync(MESSAGES_FILE, 'utf8'));
  } catch {
    all = [];
  }
  const entry = { name, email, topic, message, at: new Date().toISOString() };
  all.push(entry);
  writeFileSync(MESSAGES_FILE, JSON.stringify(all, null, 2));
  // Free hosts wipe local files on restart, so also forward each message if a
  // Discord or Slack webhook is configured, and print it to the server log.
  console.log(`[contact] ${entry.at} ${topic} from ${name} <${email}>: ${message.replace(/\s+/g, ' ').slice(0, 300)}`);
  forwardMessage(entry).catch((err) => console.error('[contact] webhook failed:', err.message));
  res.json({ ok: true });
});

async function forwardMessage(m) {
  const url = process.env.CONTACT_WEBHOOK;
  if (!url) return;
  const text = `New message from the Elev8 website\n**${m.topic || 'General'}** from ${m.name} <${m.email}>\n${m.message}`.slice(0, 1900);
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: text, text }), // Discord reads content, Slack reads text
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

for (const page of ['live', 'privacy', 'terms']) {
  app.get(`/${page}`, (_req, res) => res.redirect(301, `/${page}.html`));
}
app.use(
  express.static(DIST, {
    extensions: ['html'],
    setHeaders(res, path) {
      if (path.includes(`${join(DIST, 'assets')}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    },
  }),
);
app.use((_req, res) => {
  const notFound = join(DIST, '404.html');
  if (existsSync(notFound)) return res.status(404).sendFile(notFound);
  res.status(404).type('text').send('Not found. Run "npm run build" first if the site has not been built.');
});

/* ---------- signalling ---------- */

const rooms = new Map(); // code -> { code, title, owner, peers: Map<id, peer>, chatMuted }
let nextId = 1;

const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
const publicPeer = (p) => ({ id: p.id, name: p.name, role: p.role, hand: p.hand, state: p.state });
const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 32);

function broadcast(room, msg, exceptId) {
  for (const p of room.peers.values()) if (p.id !== exceptId) send(p.ws, msg);
}

function newRoomCode() {
  let code;
  do code = randomCode(1, 6);
  while (rooms.has(code));
  return code;
}

function enter(room, ws, name, role) {
  const peer = { id: `p${nextId++}`, ws, name, role, hand: false, state: { cam: false, mic: false, screen: false } };
  ws.peer = peer;
  ws.room = room;
  send(ws, {
    t: 'joined',
    room: room.code,
    title: room.title,
    you: peer.id,
    role,
    owner: room.owner,
    chatMuted: room.chatMuted,
    peers: [...room.peers.values()].map(publicPeer),
  });
  room.peers.set(peer.id, peer);
  broadcast(room, { t: 'peer-join', peer: publicPeer(peer) }, peer.id);
  return peer;
}

function leave(ws, reason) {
  const { room, peer } = ws;
  if (!room || !peer) return;
  ws.room = ws.peer = null;
  room.peers.delete(peer.id);
  broadcast(room, { t: 'peer-leave', id: peer.id });

  if (peer.id === room.owner) {
    const heir = [...room.peers.values()].find((p) => p.role === 'presenter');
    if (heir) {
      room.owner = heir.id;
      broadcast(room, { t: 'owner', id: heir.id });
    } else {
      endRoom(room, reason || 'The host ended the webinar.');
    }
  }
  if (room.peers.size === 0) rooms.delete(room.code);
}

function endRoom(room, reason) {
  for (const p of room.peers.values()) {
    send(p.ws, { t: 'ended', reason });
    p.ws.room = p.ws.peer = null;
  }
  room.peers.clear();
  rooms.delete(room.code);
}

const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

wss.on('connection', (ws, req) => {
  const ip = ipOf(req);
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));

  ws.on('message', (raw) => {
    if (limited(`ws:${ip}`, 600, 60_000)) return; // generous: ICE is chatty
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    const fail = (code, message) => send(ws, { t: 'error', code, message });

    switch (m.t) {
      case 'host': {
        if (ws.room) return;
        if (limited(`code:${ip}`, 10, 10 * 60_000)) return fail('rate', 'Too many attempts. Try again in a few minutes.');
        const grade = checkCode(m.code);
        if (!grade) return fail('code', 'That host code was not recognised. Check it with a team mentor.');
        buckets.delete(`code:${ip}`);
        const name = cleanName(m.name);
        if (!name) return fail('name', 'Add your name so attendees know who is presenting.');

        const wanted = normalise(m.room);
        if (wanted) {
          // Co-hosting an existing room.
          const room = rooms.get(wanted);
          if (!room) return fail('room', 'No live webinar has that room code.');
          const presenters = [...room.peers.values()].filter((p) => p.role === 'presenter').length;
          if (presenters >= MAX_PRESENTERS) return fail('full', `A webinar can have up to ${MAX_PRESENTERS} presenters.`);
          enter(room, ws, name, 'presenter');
        } else {
          const room = {
            code: newRoomCode(),
            title: String(m.title || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 80) || 'Elev8 Live',
            owner: null,
            peers: new Map(),
            chatMuted: false,
          };
          rooms.set(room.code, room);
          room.owner = `p${nextId}`;
          enter(room, ws, name, 'presenter');
        }
        break;
      }

      case 'join': {
        if (ws.room) return;
        if (limited(`join:${ip}`, 30, 10 * 60_000)) return fail('rate', 'Too many attempts. Try again in a few minutes.');
        const room = rooms.get(normalise(m.room));
        if (!room) return fail('room', 'No live webinar has that code. Check the code, or wait for the host to start.');
        const name = cleanName(m.name);
        if (!name) return fail('name', 'Add a display name to join.');
        const viewers = [...room.peers.values()].filter((p) => p.role === 'viewer').length;
        if (viewers >= MAX_VIEWERS) return fail('full', 'This webinar is full. Ask the host for the recording or the next session.');
        enter(room, ws, name, 'viewer');
        break;
      }

      case 'signal': {
        const target = ws.room?.peers.get(m.to);
        if (target) send(target.ws, { t: 'signal', from: ws.peer.id, data: m.data });
        break;
      }

      case 'chat': {
        const { room, peer } = ws;
        if (!room) return;
        const text = String(m.text || '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, 500);
        if (!text) return;
        if (room.chatMuted && peer.role !== 'presenter') return fail('chat', 'The host has paused chat.');
        if (limited(`chat:${peer.id}`, 8, 10_000)) return fail('chat', 'Slow down a little.');
        broadcast(room, { t: 'chat', from: peer.id, name: peer.name, role: peer.role, text, ts: Date.now() });
        break;
      }

      case 'hand': {
        const { room, peer } = ws;
        if (!room) return;
        peer.hand = !!m.up;
        broadcast(room, { t: 'hand', id: peer.id, up: peer.hand });
        break;
      }

      case 'state': {
        const { room, peer } = ws;
        if (!room || peer.role !== 'presenter') return;
        peer.state = { cam: !!m.cam, mic: !!m.mic, screen: !!m.screen };
        broadcast(room, { t: 'state', id: peer.id, state: peer.state });
        break;
      }

      case 'lower': {
        const { room, peer } = ws;
        const target = room?.peers.get(m.id);
        if (!target || peer.role !== 'presenter') return;
        target.hand = false;
        broadcast(room, { t: 'hand', id: target.id, up: false });
        break;
      }

      case 'chat-mute': {
        const { room, peer } = ws;
        if (!room || peer.id !== room.owner) return;
        room.chatMuted = !!m.on;
        broadcast(room, { t: 'chat-mute', on: room.chatMuted });
        break;
      }

      case 'kick': {
        const { room, peer } = ws;
        const target = room?.peers.get(m.id);
        if (!target || peer.id !== room.owner || target.id === peer.id) return;
        send(target.ws, { t: 'ended', reason: 'The host removed you from this webinar.' });
        leave(target.ws);
        break;
      }

      case 'end': {
        const { room, peer } = ws;
        if (room && peer.id === room.owner) endRoom(room, 'The host ended the webinar. Thanks for joining.');
        break;
      }

      case 'leave':
        leave(ws);
        break;
    }
  });

  ws.on('close', () => leave(ws, 'The host disconnected, so the webinar has ended.'));
  ws.on('error', () => {});
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) {
      ws.terminate();
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
}, 25_000).unref();

server.listen(PORT, () => {
  console.log(`\n  Team Elev8 7539 — server on http://localhost:${PORT}`);
  if (!existsSync(DIST)) console.log('  (dist/ not built yet: use "npm run dev" for development, or "npm run build" first)');
  if (process.env.ADMIN_CODE) console.log('  Admin code: set from ADMIN_CODE');
  else console.log(`  Admin code: ${store.admin}   (stored in data/host-codes.json — keep it private)`);
  console.log(`  Host codes issued: ${store.codes.filter((c) => !c.revoked).length}\n`);
});
