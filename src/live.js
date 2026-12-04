// Elev8 Live — webinar room.
//
// Topology: every presenter opens one send-only WebRTC connection to every
// other person in the room. Attendees only ever receive. The server relays
// the handshake and chat; media goes browser to browser.

import './styles/site.css';
import './styles/live.css';

const $ = (id) => document.getElementById(id);
const store = {
  get: (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const cleanCode = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/* ================= tabs ================= */
function initTabs(list) {
  const tabs = [...list.querySelectorAll('[role=tab]')];
  const select = (tab, focus) => {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute('aria-controls')).hidden = !on;
    }
    if (focus) tab.focus();
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') select(tabs[(i + 1) % tabs.length], true);
      if (e.key === 'ArrowLeft') select(tabs[(i - 1 + tabs.length) % tabs.length], true);
    });
  });
  return select;
}
const selectLobbyTab = initTabs(document.querySelector('.lobby-panel .tabs'));
initTabs(document.querySelector('.tabs-side'));

/* ================= lobby ================= */
const params = new URLSearchParams(location.search);
const jRoom = $('jRoom');
const jName = $('jName');
const hName = $('hName');
const hCode = $('hCode');
const hRoom = $('hRoom');

jRoom.value = cleanCode(params.get('room') || '').slice(0, 6);
jName.value = hName.value = store.get('elev8.name');
if (params.has('host')) selectLobbyTab($('tabHost'));
else (jRoom.value ? jName : jRoom).focus({ preventScroll: true });

for (const input of [jRoom, hRoom]) input.addEventListener('input', () => (input.value = cleanCode(input.value)));

$('showCode').addEventListener('click', (e) => {
  const show = hCode.type === 'password';
  hCode.type = show ? 'text' : 'password';
  e.target.textContent = show ? 'Hide' : 'Show';
});

/* ---- media ---- */
let localStream = null; // camera + mic
let screenStream = null;

async function getLocalMedia() {
  if (localStream) return localStream;
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser cannot share a camera or microphone here. Open the site over https, in a current browser.');
  }
  const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } };
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const attempts = [{ video, audio }, { audio }, { video }];
  let lastError;
  for (const constraints of attempts) {
    try {
      localStream = await navigator.mediaDevices.getUserMedia(constraints);
      return localStream;
    } catch (err) {
      lastError = err;
      if (err.name === 'NotAllowedError' || err.name === 'SecurityError') break;
    }
  }
  if (lastError?.name === 'NotAllowedError') {
    throw new Error('Camera and microphone access was blocked. Allow it in your browser\'s site settings, then try again.');
  }
  throw new Error('No working camera or microphone was found. Plug one in, or close other apps that are using it.');
}

$('previewBtn').addEventListener('click', async () => {
  const note = $('previewNote');
  try {
    const stream = await getLocalMedia();
    $('previewVideo').srcObject = stream;
    $('previewVideo').classList.add('is-on');
    const hasCam = stream.getVideoTracks().length > 0;
    const hasMic = stream.getAudioTracks().length > 0;
    note.textContent = hasCam && hasMic ? 'Camera and microphone are working.' : hasMic ? 'Microphone is working. No camera found, so you can present by voice and screen share.' : 'Camera is working. No microphone found.';
  } catch (err) {
    note.textContent = err.message;
  }
});

/* ---- host-code admin ---- */
async function codesCall(payload) {
  const errorEl = $('adminError');
  errorEl.textContent = '';
  if (!hCode.value.trim()) {
    errorEl.textContent = 'Enter the admin code in the host code box first.';
    hCode.focus();
    return;
  }
  try {
    const res = await fetch('/api/codes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ admin: hCode.value, ...payload }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'That did not work. Try again.');
    renderCodes(body.codes);
  } catch (err) {
    errorEl.textContent = err instanceof TypeError ? 'Could not reach the server.' : err.message;
  }
}

function renderCodes(codes) {
  const list = $('codeList');
  list.replaceChildren();
  if (!codes.length) {
    const li = document.createElement('li');
    li.textContent = 'No host codes yet. Create one above and send it to your presenter.';
    list.append(li);
    return;
  }
  for (const c of codes) {
    const li = document.createElement('li');
    const code = document.createElement('code');
    code.textContent = c.code;
    const label = document.createElement('span');
    label.textContent = c.label;
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'link';
    copy.textContent = 'Copy';
    copy.addEventListener('click', () => copyText(c.code, copy));
    const revoke = document.createElement('button');
    revoke.type = 'button';
    revoke.className = 'link link-danger';
    revoke.textContent = 'Revoke';
    revoke.addEventListener('click', () => {
      if (confirm(`Revoke the host code for "${c.label}"? They will not be able to host with it again.`)) codesCall({ action: 'revoke', code: c.code });
    });
    li.append(code, label, copy, revoke);
    list.append(li);
  }
}
$('mintBtn').addEventListener('click', async () => {
  await codesCall({ action: 'mint', label: $('mintLabel').value });
  $('mintLabel').value = '';
});
$('listBtn').addEventListener('click', () => codesCall({ action: 'list' }));

async function copyText(text, button) {
  const original = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
  } catch {
    prompt('Copy this:', text);
  }
  setTimeout(() => (button.textContent = original), 1600);
}

/* ================= session ================= */
let ws = null;
let me = null; // { id, role }
let ownerId = null;
let roomCode = '';
let iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
let leaving = false;
const peers = new Map(); // id -> { id, name, role, hand, state }
const outgoing = new Map(); // peerId -> { pc, audio, video, pending }
const incoming = new Map(); // peerId -> { pc, stream, pending }
const tiles = new Map(); // peerId -> { el, video }

const isPresenter = () => me?.role === 'presenter';
const isOwner = () => me && me.id === ownerId;
const sendWs = (msg) => ws?.readyState === 1 && ws.send(JSON.stringify(msg));

function openSocket(hello, errorEl, button, busyLabel) {
  const idleLabel = button.textContent;
  button.disabled = true;
  button.textContent = busyLabel;
  errorEl.textContent = '';
  const fail = (message) => {
    errorEl.textContent = message;
    button.disabled = false;
    button.textContent = idleLabel;
    ws?.close();
    ws = null;
  };

  fetch('/api/ice').then((r) => r.json()).then((b) => (iceServers = b.iceServers)).catch(() => {});

  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.addEventListener('open', () => sendWs(hello));
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'error' && !me) return fail(m.message);
    if (m.t === 'joined') {
      button.disabled = false;
      button.textContent = idleLabel;
    }
    onMessage(m);
  });
  ws.addEventListener('close', () => {
    if (!me && !leaving) return fail('Could not reach the live server. Check your connection and try again.');
    if (me && !leaving) showEnded('Connection lost', 'Your connection to the session dropped. If it is still running you can rejoin from the lobby.', true);
  });
}

$('paneJoin').addEventListener('submit', (e) => {
  e.preventDefault();
  const errorEl = $('joinError');
  if (jRoom.value.length !== 6) {
    errorEl.textContent = 'Room codes are six characters, like ABC234.';
    return jRoom.focus();
  }
  if (!jName.value.trim()) {
    errorEl.textContent = 'Add a display name to join.';
    return jName.focus();
  }
  store.set('elev8.name', jName.value.trim());
  openSocket({ t: 'join', room: jRoom.value, name: jName.value }, errorEl, $('joinBtn'), 'Joining…');
});

$('paneHost').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errorEl = $('hostError');
  errorEl.textContent = '';
  if (!hCode.value.trim()) {
    errorEl.textContent = 'Enter your host code. Team mentors can issue one.';
    return hCode.focus();
  }
  if (!hName.value.trim()) {
    errorEl.textContent = 'Add your name so attendees know who is presenting.';
    return hName.focus();
  }
  if (hRoom.value && hRoom.value.length !== 6) {
    errorEl.textContent = 'Room codes are six characters. Leave it empty to open a new room.';
    return hRoom.focus();
  }
  const button = $('hostBtn');
  button.disabled = true;
  try {
    await getLocalMedia(); // ask before the room exists, so a refusal costs nothing
  } catch (err) {
    errorEl.textContent = err.message;
    button.disabled = false;
    return;
  }
  store.set('elev8.name', hName.value.trim());
  openSocket({ t: 'host', code: hCode.value, name: hName.value, title: $('hTitle').value, room: hRoom.value }, errorEl, button, 'Starting…');
});

/* ---- server messages ---- */
function onMessage(m) {
  switch (m.t) {
    case 'joined': {
      me = { id: m.you, role: m.role };
      ownerId = m.owner;
      roomCode = m.room;
      for (const p of m.peers) peers.set(p.id, p);
      peers.set(me.id, { id: me.id, name: (isPresenter() ? hName : jName).value.trim(), role: me.role, hand: false, state: { cam: false, mic: false, screen: false } });
      enterRoom(m);
      break;
    }
    case 'peer-join':
      peers.set(m.peer.id, m.peer);
      if (isPresenter()) connectTo(m.peer.id);
      if (m.peer.role === 'presenter') ensureTile(m.peer.id);
      note(`${m.peer.name} joined${m.peer.role === 'presenter' ? ' as a presenter' : ''}.`);
      renderPeople();
      break;
    case 'peer-leave': {
      const p = peers.get(m.id);
      peers.delete(m.id);
      closePeer(m.id);
      if (p?.role === 'presenter') note(`${p.name} left.`);
      renderPeople();
      break;
    }
    case 'signal':
      onSignal(m.from, m.data).catch((err) => console.warn('signal', err));
      break;
    case 'chat':
      addChat(m);
      break;
    case 'hand': {
      const p = peers.get(m.id);
      if (!p) break;
      p.hand = m.up;
      if (m.id === me.id) setHand(m.up);
      else if (m.up && isPresenter()) note(`${p.name} raised a hand.`);
      renderPeople();
      break;
    }
    case 'state': {
      const p = peers.get(m.id);
      if (!p) break;
      p.state = m.state;
      paintTile(m.id);
      break;
    }
    case 'owner':
      ownerId = m.id;
      paintControls();
      renderPeople();
      break;
    case 'chat-mute':
      $('chatMute').checked = m.on;
      if (!isPresenter()) {
        $('chatInput').disabled = m.on;
        $('chatInput').placeholder = m.on ? 'The host has paused chat' : 'Ask a question';
      }
      note(m.on ? 'The host paused attendee chat.' : 'Chat is open again.');
      break;
    case 'error':
      note(m.message);
      break;
    case 'ended':
      showEnded('This session has ended.', m.reason, false);
      break;
  }
}

/* ---- WebRTC ---- */
function newPc() {
  return new RTCPeerConnection({ iceServers });
}

function currentVideoTrack() {
  return screenStream?.getVideoTracks()[0] || localStream?.getVideoTracks()[0] || null;
}

async function connectTo(id) {
  if (id === me.id || outgoing.has(id)) return;
  const pc = newPc();
  const audio = pc.addTransceiver('audio', { direction: 'sendonly' }).sender;
  const video = pc.addTransceiver('video', { direction: 'sendonly' }).sender;
  const link = { pc, audio, video, pending: [] };
  outgoing.set(id, link);

  await audio.replaceTrack(localStream?.getAudioTracks()[0] || null);
  await video.replaceTrack(currentVideoTrack());

  pc.onicecandidate = (e) => e.candidate && sendWs({ t: 'signal', to: id, data: { k: 'ice', pub: true, c: e.candidate } });
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed' && outgoing.get(id) === link) offer(id, link, true);
    if (pc.connectionState === 'connected') tuneBitrate();
  };
  await offer(id, link, false);
}

async function offer(id, link, iceRestart) {
  const description = await link.pc.createOffer({ iceRestart });
  await link.pc.setLocalDescription(description);
  sendWs({ t: 'signal', to: id, data: { k: 'offer', sdp: link.pc.localDescription } });
}

async function onSignal(from, d) {
  if (d.k === 'offer') {
    let link = incoming.get(from);
    if (!link) {
      const pc = newPc();
      link = { pc, stream: new MediaStream(), pending: [] };
      incoming.set(from, link);
      pc.ontrack = (e) => {
        link.stream.addTrack(e.track);
        attachStream(from, link.stream);
      };
      pc.onicecandidate = (e) => e.candidate && sendWs({ t: 'signal', to: from, data: { k: 'ice', pub: false, c: e.candidate } });
    }
    await link.pc.setRemoteDescription(d.sdp);
    await flush(link);
    await link.pc.setLocalDescription(await link.pc.createAnswer());
    sendWs({ t: 'signal', to: from, data: { k: 'answer', sdp: link.pc.localDescription } });
  } else if (d.k === 'answer') {
    const link = outgoing.get(from);
    if (!link) return;
    await link.pc.setRemoteDescription(d.sdp);
    await flush(link);
  } else if (d.k === 'ice') {
    const link = (d.pub ? incoming : outgoing).get(from);
    if (!link) return;
    if (link.pc.remoteDescription) await link.pc.addIceCandidate(d.c).catch(() => {});
    else link.pending.push(d.c);
  }
}

async function flush(link) {
  for (const c of link.pending.splice(0)) await link.pc.addIceCandidate(c).catch(() => {});
}

function closePeer(id) {
  outgoing.get(id)?.pc.close();
  outgoing.delete(id);
  incoming.get(id)?.pc.close();
  incoming.delete(id);
  tiles.get(id)?.el.remove();
  tiles.delete(id);
  layoutTiles();
  tuneBitrate();
}

// Share the presenter's upload fairly: the more people watching, the lower
// the bitrate each connection gets.
function tuneBitrate() {
  if (!outgoing.size) return;
  const screen = !!screenStream;
  const budget = screen ? 12_000_000 : 9_000_000;
  const each = Math.round(Math.min(screen ? 2_500_000 : 1_500_000, Math.max(250_000, budget / outgoing.size)));
  for (const { video } of outgoing.values()) {
    const p = video.getParameters();
    if (!p.encodings?.length) continue;
    p.encodings[0].maxBitrate = each;
    video.setParameters(p).catch(() => {});
  }
}

/* ---- video tiles ---- */
function ensureTile(id) {
  if (tiles.has(id)) return tiles.get(id);
  const el = document.createElement('figure');
  el.className = 'tile';
  const video = document.createElement('video');
  video.autoplay = true;
  video.playsInline = true;
  const avatar = document.createElement('div');
  avatar.className = 'tile-avatar';
  const caption = document.createElement('figcaption');
  el.append(video, avatar, caption);
  $('videos').append(el);
  const tile = { el, video, avatar, caption };
  tiles.set(id, tile);
  paintTile(id);
  layoutTiles();
  return tile;
}

function paintTile(id) {
  const tile = tiles.get(id);
  const p = peers.get(id);
  if (!tile || !p) return;
  const mine = id === me.id;
  tile.caption.textContent = `${p.name}${mine ? ' (you)' : ''}${p.state.mic ? '' : ' · muted'}${p.state.screen ? ' · sharing screen' : ''}`;
  tile.avatar.textContent = p.name.slice(0, 1).toUpperCase();
  tile.el.classList.toggle('no-video', !p.state.cam && !p.state.screen);
  tile.el.classList.toggle('is-screen', !!p.state.screen);
  tile.el.classList.toggle('is-mirrored', mine && !p.state.screen);
}

function layoutTiles() {
  $('videos').dataset.count = String(tiles.size);
  $('videosEmpty').hidden = tiles.size > 0;
}

let soundBlocked = false;
function attachStream(id, stream) {
  const { video } = ensureTile(id);
  if (video.srcObject !== stream) video.srcObject = stream;
  video.muted = soundBlocked;
  video.play().catch(() => {
    // Autoplay with sound was refused: play silently and offer a button.
    soundBlocked = true;
    video.muted = true;
    video.play().catch(() => {});
    $('soundBtn').hidden = false;
    $('viewerControls').hidden = false;
  });
}

$('soundBtn').addEventListener('click', () => {
  soundBlocked = false;
  for (const [id, { video }] of tiles) {
    if (id === me.id) continue;
    video.muted = false;
    video.play().catch(() => {});
  }
  $('soundBtn').hidden = true;
  if (isPresenter()) $('viewerControls').hidden = true;
});

/* ---- entering the room ---- */
function enterRoom(m) {
  $('lobby').hidden = true;
  $('room').hidden = false;
  document.body.classList.add('in-room');
  $('barTitle').textContent = m.title;
  document.title = `${m.title} — Elev8 Live`;
  $('roomCode').textContent = m.room;
  $('barBack').hidden = true;
  history.replaceState(null, '', `/live.html?room=${m.room}`);

  for (const p of peers.values()) if (p.role === 'presenter' && p.id !== me.id) ensureTile(p.id);

  if (isPresenter()) {
    const tile = ensureTile(me.id);
    tile.video.muted = true;
    tile.video.srcObject = localStream;
    $('previewVideo').srcObject = null;
    for (const p of m.peers) connectTo(p.id);
    publishState();
    $('chatInput').placeholder = 'Message everyone';
    note(m.peers.length ? 'You joined as a presenter.' : 'Your room is open. Share the room code or invite link to let people in.');
  } else {
    note('You are in. The host can see your name and any chat you send.');
    if (m.chatMuted) onMessage({ t: 'chat-mute', on: true });
  }
  paintControls();
  renderPeople();
  if (matchMedia('(max-width: 900px)').matches) setSide(false);
}

function paintControls() {
  $('presenterControls').hidden = !isPresenter();
  $('viewerControls').hidden = isPresenter() && $('soundBtn').hidden;
  $('handBtn').hidden = isPresenter();
  $('chatMuteRow').hidden = !isOwner();
  $('leaveLabel').textContent = isOwner() ? 'End for all' : 'Leave';
  if (isPresenter()) {
    const hasCam = !!localStream?.getVideoTracks().length;
    const hasMic = !!localStream?.getAudioTracks().length;
    $('camBtn').disabled = !hasCam || !!screenStream;
    $('micBtn').disabled = !hasMic;
    $('screenBtn').disabled = !navigator.mediaDevices?.getDisplayMedia;
    if (!navigator.mediaDevices?.getDisplayMedia) setCtl($('screenBtn'), false, 'Screen share unavailable');
  }
}

function setCtl(button, pressed, label) {
  button.setAttribute('aria-pressed', String(pressed));
  button.querySelector('span').textContent = label;
}

function publishState() {
  const cam = !!localStream?.getVideoTracks()[0]?.enabled && !screenStream;
  const mic = !!localStream?.getAudioTracks()[0]?.enabled;
  const state = { cam, mic, screen: !!screenStream };
  peers.get(me.id).state = state;
  sendWs({ t: 'state', ...state });
  paintTile(me.id);
  setCtl($('micBtn'), mic, mic ? 'Mic on' : 'Mic off');
  setCtl($('camBtn'), cam, cam ? 'Camera on' : 'Camera off');
  setCtl($('screenBtn'), !!screenStream, screenStream ? 'Stop sharing' : 'Share screen');
}

$('micBtn').addEventListener('click', () => {
  const track = localStream?.getAudioTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  publishState();
});

$('camBtn').addEventListener('click', () => {
  const track = localStream?.getVideoTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  publishState();
});

async function swapVideo() {
  const track = currentVideoTrack();
  await Promise.all([...outgoing.values()].map((l) => l.video.replaceTrack(track).catch(() => {})));
  tiles.get(me.id).video.srcObject = screenStream || localStream;
  tuneBitrate();
  paintControls();
  publishState();
}

$('screenBtn').addEventListener('click', async () => {
  if (screenStream) {
    screenStream.getTracks().forEach((t) => t.stop());
    screenStream = null;
    return swapVideo();
  }
  try {
    screenStream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } }, audio: false });
  } catch {
    return; // picker cancelled
  }
  const track = screenStream.getVideoTracks()[0];
  track.contentHint = 'detail';
  track.addEventListener('ended', () => {
    if (!screenStream) return;
    screenStream = null;
    swapVideo();
  });
  swapVideo();
});

/* ---- hand, side panel, leave ---- */
function setHand(up) {
  setCtl($('handBtn'), up, up ? 'Lower hand' : 'Raise hand');
}
$('handBtn').addEventListener('click', () => {
  const up = $('handBtn').getAttribute('aria-pressed') !== 'true';
  setHand(up);
  peers.get(me.id).hand = up;
  sendWs({ t: 'hand', up });
  renderPeople();
});

function setSide(open) {
  $('room').classList.toggle('side-closed', !open);
  $('sideBtn').setAttribute('aria-pressed', String(open));
}
$('sideBtn').addEventListener('click', () => setSide($('room').classList.contains('side-closed')));

$('copyBtn').addEventListener('click', (e) => copyText(`${location.origin}/live.html?room=${roomCode}`, e.currentTarget));

$('leaveBtn').addEventListener('click', () => {
  if (isOwner()) {
    if (!confirm('End the webinar for everyone?')) return;
    leaving = true;
    sendWs({ t: 'end' });
    showEnded('Webinar ended', 'You ended the session for everyone.', false);
  } else {
    leaving = true;
    sendWs({ t: 'leave' });
    showEnded('You left the session', 'You can rejoin with the same room code while it is still running.', true);
  }
});

$('chatMute').addEventListener('change', (e) => sendWs({ t: 'chat-mute', on: e.target.checked }));

window.addEventListener('beforeunload', (e) => {
  if (me && isPresenter() && !leaving) e.preventDefault();
});

/* ---- chat + people ---- */
const chat = $('chat');
function stickToBottom(fn) {
  const pinned = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 60;
  fn();
  if (pinned) chat.scrollTop = chat.scrollHeight;
}

function addChat(m) {
  stickToBottom(() => {
    const li = document.createElement('li');
    const head = document.createElement('p');
    head.className = 'chat-head';
    const name = document.createElement('b');
    name.textContent = m.from === me.id ? 'You' : m.name;
    head.append(name);
    if (m.role === 'presenter') {
      const tag = document.createElement('span');
      tag.textContent = 'Host';
      head.append(tag);
    }
    const time = document.createElement('time');
    time.textContent = new Date(m.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    head.append(time);
    const body = document.createElement('p');
    body.textContent = m.text;
    li.append(head, body);
    chat.append(li);
    while (chat.children.length > 300) chat.firstChild.remove();
  });
}

function note(text) {
  $('status').textContent = text;
  stickToBottom(() => {
    const li = document.createElement('li');
    li.className = 'chat-note';
    li.textContent = text;
    chat.append(li);
  });
}

$('chatForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('chatInput');
  const text = input.value.trim();
  if (!text) return;
  sendWs({ t: 'chat', text });
  input.value = '';
});

function renderPeople() {
  const list = $('people');
  const all = [...peers.values()].sort((a, b) => (a.role === b.role ? Number(b.hand) - Number(a.hand) : a.role === 'presenter' ? -1 : 1));
  $('peopleCount').textContent = String(all.length);
  list.replaceChildren(
    ...all.map((p) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'people-name';
      name.textContent = p.name + (p.id === me.id ? ' (you)' : '');
      li.append(name);
      if (p.role === 'presenter') {
        const tag = document.createElement('span');
        tag.className = 'people-tag';
        tag.textContent = p.id === ownerId ? 'Host' : 'Co-host';
        li.append(tag);
      }
      if (p.hand) {
        const hand = document.createElement('span');
        hand.className = 'people-tag people-hand';
        hand.textContent = 'Hand raised';
        li.append(hand);
        if (isPresenter() && p.id !== me.id) {
          const lower = document.createElement('button');
          lower.className = 'link';
          lower.textContent = 'Lower';
          lower.addEventListener('click', () => sendWs({ t: 'lower', id: p.id }));
          li.append(lower);
        }
      }
      if (isOwner() && p.id !== me.id) {
        const kick = document.createElement('button');
        kick.className = 'link link-danger';
        kick.textContent = 'Remove';
        kick.addEventListener('click', () => {
          if (confirm(`Remove ${p.name} from this webinar?`)) sendWs({ t: 'kick', id: p.id });
        });
        li.append(kick);
      }
      return li;
    }),
  );
}

/* ---- ending ---- */
function showEnded(title, reason, canRejoin) {
  leaving = true;
  for (const id of [...outgoing.keys(), ...incoming.keys()]) closePeer(id);
  localStream?.getTracks().forEach((t) => t.stop());
  screenStream?.getTracks().forEach((t) => t.stop());
  localStream = screenStream = null;
  ws?.close();
  $('room').hidden = true;
  $('lobby').hidden = true;
  $('ended').hidden = false;
  document.body.classList.remove('in-room');
  $('barBack').hidden = false;
  $('endedTitle').textContent = title;
  $('endedReason').textContent = reason || '';
  const back = $('ended').querySelector('a');
  back.href = canRejoin && roomCode ? `/live.html?room=${roomCode}` : '/live.html';
  back.textContent = canRejoin && roomCode ? 'Rejoin' : 'Back to the lobby';
  if (!canRejoin) history.replaceState(null, '', '/live.html');
}
