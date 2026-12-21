/* =========================================================
   PAPAZ KAÇTI — çok oyunculu (PeerJS / WebRTC)
   Odayı kuran tarayıcı "sunucu" (host) olarak çalışır.
   ========================================================= */
(() => {
'use strict';

const PEER_PREFIX = 'papazkacti-tr-v1-';
const TURN_MS = 30000;          // sıra süresi
const OFFLINE_TURN_MS = 1500;   // bağlantısı kopan oyuncu için otomatik hamle
const MAX_PLAYERS = 8;
const SUITS = ['S', 'H', 'D', 'C'];
const SUIT_SYM = { S: '♠', H: '♥', D: '♦', C: '♣' };
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const RANK_LABEL = { J: 'J', Q: 'Q', K: 'K', A: 'A' };
const COLORS = ['#e74c3c', '#3498db', '#9b59b6', '#e67e22', '#1abc9c', '#e84393', '#f1c40f', '#2ecc71'];
const EMOJIS = ['😀','😂','🤣','😎','😍','😘','🤔','😏','😬','😱','😭','😡','🤯','🥳','😴','🙄','👍','👎','👏','🙏','💪','🔥','❤️','💔','🎉','👑','🃏','🍀','😈','🤡'];
const PAIR_COLORS = ['#4cd28a', '#54a0ff', '#ff9f43', '#ee5df0', '#00d2d3', '#feca57', '#ff6b6b', '#c8d6e5'];

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function rid(n = 10) { const c = 'abcdefghijklmnopqrstuvwxyz0123456789'; let s = ''; for (let i = 0; i < n; i++) s += c[Math.floor(Math.random() * c.length)]; return s; }
function makeCode() { const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 5; i++) s += c[Math.floor(Math.random() * c.length)]; return s; }
const rankOf = id => id.slice(1);
const suitOf = id => id[0];
const rankIdx = id => RANKS.indexOf(rankOf(id));

// Sekme başına kimlik (aynı tarayıcıda iki sekmede test edilebilsin; yenilemede korunur)
let CID = sessionStorage.getItem('pk_cid');
if (!CID) { CID = rid(12); sessionStorage.setItem('pk_cid', CID); }

/* =========================================================
   HOST (oda yöneticisi) — oyunun gerçek durumu burada tutulur
   ========================================================= */
let H = null;

function hostCreate(name) {
  return new Promise((resolve, reject) => {
    const tryOpen = (attempt) => {
      const code = makeCode();
      const peer = new Peer(PEER_PREFIX + code);
      let opened = false;
      peer.on('open', () => {
        opened = true;
        H = {
          peer, code, me: CID, conns: {}, phase: 'lobby', round: 0,
          players: [], g: null, seq: 0, events: [], timer: null, deadline: 0,
        };
        H.players.push(newPlayer(CID, name));
        peer.on('connection', hostOnConnection);
        peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
        resolve(code);
      });
      peer.on('error', err => {
        if (!opened && err.type === 'unavailable-id' && attempt < 5) { peer.destroy(); tryOpen(attempt + 1); }
        else if (!opened) reject(err);
        else console.warn('peer error', err);
      });
    };
    tryOpen(0);
  });
}

function newPlayer(id, name) {
  return { id, name, connected: true, points: 0, wins: 0, papaz: 0, rounds: 0, auto: true };
}
const hp = id => H.players.find(p => p.id === id);

function hostOnConnection(conn) {
  conn.on('data', msg => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'hello') return hostHello(conn, msg);
    if (conn.pid) hostHandle(conn.pid, msg);
  });
  conn.on('close', () => hostOnClose(conn));
  conn.on('error', () => hostOnClose(conn));
}

function hostHello(conn, msg) {
  const cid = String(msg.cid || '').slice(0, 20);
  let name = String(msg.name || 'Oyuncu').trim().slice(0, 16) || 'Oyuncu';
  if (!cid) return;
  let p = hp(cid);
  if (p) {
    // yeniden bağlanma
    p.connected = true;
    if (H.conns[cid] && H.conns[cid] !== conn) { try { H.conns[cid].close(); } catch (e) {} }
  } else {
    if (H.players.filter(x => x.connected).length >= MAX_PLAYERS) {
      conn.send({ t: 'error', msg: 'Oda dolu (en fazla ' + MAX_PLAYERS + ' oyuncu).' });
      setTimeout(() => conn.close(), 300);
      return;
    }
    const base = name; let k = 2;
    while (H.players.some(x => x.name.toLowerCase() === name.toLowerCase())) name = base + ' ' + k++;
    p = newPlayer(cid, name);
    H.players.push(p);
    pushEvent({ type: 'join', pid: cid });
  }
  conn.pid = cid;
  H.conns[cid] = conn;
  if (H.phase === 'playing' && H.g && H.g.turn === cid) setTurnTimer();
  hostBroadcast();
}

function hostOnClose(conn) {
  const pid = conn.pid;
  if (!pid || !H || H.conns[pid] !== conn) return;
  delete H.conns[pid];
  const p = hp(pid);
  if (!p) return;
  if (H.phase === 'lobby' && p.rounds === 0) {
    H.players = H.players.filter(x => x.id !== pid);
  } else {
    p.connected = false;
  }
  pushEvent({ type: 'leave', pid, name: p.name });
  if (H.phase === 'playing' && H.g.turn === pid) setTurnTimer();
  hostBroadcast();
}

function pushEvent(e) {
  e.seq = ++H.seq;
  H.events.push(e);
  if (H.events.length > 80) H.events.splice(0, H.events.length - 80);
}

function hostHandle(pid, msg) {
  const p = hp(pid);
  if (!p) return;
  switch (msg.t) {
    case 'start':
      if (pid !== H.me) return;
      if (H.phase === 'playing') return;
      startRound();
      break;
    case 'draw':
      doDraw(pid, msg.idx | 0);
      break;
    case 'discard':
      doDiscard(pid, String(msg.card || ''));
      break;
    case 'discardAll':
      if (H.phase !== 'playing' || !H.g.hands[pid]) return;
      if (discardPairs(pid)) afterChange();
      hostBroadcast();
      break;
    case 'auto':
      p.auto = !!msg.on;
      if (p.auto && H.phase === 'playing' && H.g.hands[pid]) {
        if (discardPairs(pid)) afterChange();
      }
      hostBroadcast();
      break;
    case 'kick':
      if (pid !== H.me || msg.pid === H.me) return;
      hostKick(msg.pid);
      break;
    case 'emoji': {
      if (!EMOJIS.includes(msg.e)) return;
      const now = Date.now();
      p.emojiTimes = (p.emojiTimes || []).filter(t => now - t < 4000);
      if (p.emojiTimes.length >= 5) return;   // flood koruması
      p.emojiTimes.push(now);
      hostSendAll({ t: 'emoji', pid, e: msg.e });
      break;
    }
    case 'close':
      if (pid !== H.me) return;
      hostCloseRoom();
      break;
  }
}

function hostKick(pid) {
  const c = H.conns[pid];
  if (c) { try { c.send({ t: 'kicked' }); } catch (e) {} setTimeout(() => { try { c.close(); } catch (e) {} }, 300); }
  delete H.conns[pid];
  const g = H.g;
  if (H.phase === 'playing' && g && g.order.includes(pid)) {
    const p = hp(pid); if (p) p.connected = false;   // oyunda: otomatik oynatılır
  } else {
    H.players = H.players.filter(x => x.id !== pid);
  }
  hostBroadcast();
}

function hostCloseRoom() {
  if (!H) return;
  clearTimeout(H.timer);
  for (const id in H.conns) { try { H.conns[id].send({ t: 'closed' }); } catch (e) {} }
  const peer = H.peer;
  setTimeout(() => { try { peer.destroy(); } catch (e) {} }, 400);
  H = null;
}

/* ---------- OYUN KURALLARI ---------- */
function buildDeck() {
  const deck = [];
  for (const s of SUITS) for (const r of RANKS) deck.push(s + r);
  // 3 papaz çıkarılır, 1 tanesi kalır
  const kings = shuffle(deck.filter(c => rankOf(c) === 'K'));
  const keep = kings[0];
  return shuffle(deck.filter(c => rankOf(c) !== 'K' || c === keep));
}

function startRound() {
  const order = H.players.filter(p => p.connected).map(p => p.id);
  if (order.length < 2) return;
  H.round++;
  // Başlangıç oyuncusu her elde değişsin
  const shift = (H.round - 1) % order.length;
  const deck = buildDeck();
  const hands = {};
  order.forEach(id => hands[id] = []);
  deck.forEach((c, i) => hands[order[i % order.length]].push(c));
  H.g = { order, hands, finished: [], loser: null, turn: order[shift], discard: [], startCounts: {} };
  order.forEach(id => H.g.startCounts[id] = hands[id].length);
  H.phase = 'playing';
  pushEvent({ type: 'deal', round: H.round, counts: { ...H.g.startCounts } });
  for (const id of order) if (hp(id).auto) discardPairs(id);
  afterChange(true);
  hostBroadcast();
}

// Elde aynı değerden ikili kartları atar. Papaz asla eşlenmez (tek kalır).
function discardPairs(pid) {
  const hand = H.g.hands[pid];
  const byRank = {};
  hand.forEach(c => (byRank[rankOf(c)] = byRank[rankOf(c)] || []).push(c));
  let any = false;
  for (const r in byRank) {
    const cs = byRank[r];
    while (cs.length >= 2) {
      const a = cs.shift(), b = cs.shift();
      removeCards(pid, [a, b]);
      any = true;
    }
  }
  return any;
}

function removeCards(pid, cards) {
  const hand = H.g.hands[pid];
  for (const c of cards) { const i = hand.indexOf(c); if (i >= 0) hand.splice(i, 1); }
  H.g.discard.push(...cards);
  pushEvent({ type: 'discard', pid, cards });
}

function doDiscard(pid, card) {
  if (H.phase !== 'playing') return;
  const hand = H.g.hands[pid];
  if (!hand || !hand.includes(card)) return;
  const mate = hand.find(c => c !== card && rankOf(c) === rankOf(card));
  if (!mate) return;
  removeCards(pid, [card, mate]);
  afterChange();
  hostBroadcast();
}

function nextActive(from) {
  const g = H.g, o = g.order;
  const i = o.indexOf(from);
  for (let k = 1; k <= o.length; k++) {
    const p = o[(i + k) % o.length];
    if (p !== from && g.hands[p].length > 0) return p;
  }
  return null;
}

// Kart, sırası gelen oyuncunun bir önceki (az önce kart çekmiş) oyuncusundan çekilir.
function prevActive(from) {
  const g = H.g, o = g.order;
  const i = o.indexOf(from);
  for (let k = 1; k <= o.length; k++) {
    const p = o[(i - k + o.length * 2) % o.length];
    if (p !== from && g.hands[p].length > 0) return p;
  }
  return null;
}

function doDraw(pid, idx) {
  const g = H.g;
  if (H.phase !== 'playing' || g.turn !== pid) return;
  const target = prevActive(pid);
  if (!target) return;
  const th = g.hands[target];
  if (idx < 0 || idx >= th.length) idx = Math.floor(Math.random() * th.length);
  const card = th.splice(idx, 1)[0];
  g.hands[pid].push(card);
  shuffle(g.hands[pid]); shuffle(th);  // gizli sıra karışsın
  pushEvent({ type: 'draw', from: target, to: pid, idx, card });
  if (hp(pid).auto || !hp(pid).connected) discardPairs(pid);
  markFinished(target); markFinished(pid);
  g.turn = nextActive(pid) || g.turn;
  afterChange(true);
  hostBroadcast();
}

function markFinished(pid) {
  const g = H.g;
  if (g.hands[pid].length === 0 && !g.finished.includes(pid)) {
    g.finished.push(pid);
    pushEvent({ type: 'finish', pid, rank: g.finished.length });
  }
}

function afterChange(resetTimer = false) {
  const g = H.g;
  if (H.phase !== 'playing') return;
  g.order.forEach(markFinished);
  const actives = g.order.filter(p => g.hands[p].length > 0);
  if (actives.length <= 1) return endRound(actives[0] || null);
  if (g.hands[g.turn].length === 0) { g.turn = nextActive(g.turn); resetTimer = true; }
  if (resetTimer) setTurnTimer();
}

function endRound(loser) {
  const g = H.g;
  clearTimeout(H.timer); H.deadline = 0;
  H.phase = 'roundEnd';
  g.loser = loser;
  const n = g.order.length;
  g.gains = {};
  g.finished.forEach((pid, i) => {
    const p = hp(pid); const pts = n - 1 - i;
    p.points += pts; g.gains[pid] = pts;
    if (i === 0) p.wins++;
  });
  if (loser) { hp(loser).papaz++; g.gains[loser] = 0; }
  g.order.forEach(id => hp(id).rounds++);
  pushEvent({ type: 'end', loser });
}

function setTurnTimer() {
  clearTimeout(H.timer);
  if (H.phase !== 'playing') return;
  const pid = H.g.turn;
  const p = hp(pid);
  const ms = p && p.connected ? TURN_MS : OFFLINE_TURN_MS;
  H.deadline = Date.now() + ms;
  H.timer = setTimeout(() => autoTurn(pid), ms);
}

function autoTurn(pid) {
  if (!H || H.phase !== 'playing' || H.g.turn !== pid) return;
  if (discardPairs(pid)) afterChange();
  if (H.phase === 'playing' && H.g.turn === pid) doDraw(pid, -1);
  else hostBroadcast();
}

/* ---------- İSTEMCİYE GÖRÜNÜM ---------- */
function viewFor(pid) {
  const g = H.g;
  const inRound = !!g && (H.phase === 'playing' || H.phase === 'roundEnd');
  return {
    code: H.code, me: pid, hostId: H.me, phase: H.phase, round: H.round,
    players: H.players.map(p => ({
      id: p.id, name: p.name, connected: p.connected, points: p.points, wins: p.wins,
      papaz: p.papaz, rounds: p.rounds, auto: p.auto,
      inGame: inRound && g.order.includes(p.id),
      count: inRound && g.hands[p.id] ? g.hands[p.id].length : 0,
      rank: inRound ? g.finished.indexOf(p.id) : -1,
    })),
    order: inRound ? g.order : [],
    hand: inRound && g.hands[pid] ? g.hands[pid].slice() : [],
    turn: H.phase === 'playing' ? g.turn : null,
    target: H.phase === 'playing' ? prevActive(g.turn) : null,
    turnLeft: H.phase === 'playing' ? Math.max(0, H.deadline - Date.now()) : 0,
    pile: inRound ? g.discard.slice(-2) : [],
    pileCount: inRound ? g.discard.length : 0,
    loser: inRound ? g.loser : null,
    finished: inRound ? g.finished : [],
    gains: H.phase === 'roundEnd' ? g.gains : null,
    events: H.events.map(e => (e.type === 'draw' && e.from !== pid && e.to !== pid) ? { ...e, card: null } : e),
  };
}

function hostSendAll(obj) {
  for (const p of H.players) {
    if (p.id === H.me) setTimeout(() => clientReceive(obj), 0);
    else if (H.conns[p.id] && H.conns[p.id].open) { try { H.conns[p.id].send(obj); } catch (e) {} }
  }
}

function hostBroadcast() {
  if (!H) return;
  for (const p of H.players) {
    if (p.id === H.me) { const v = viewFor(p.id); setTimeout(() => clientReceive({ t: 'state', s: v }), 0); }
    else if (H.conns[p.id] && H.conns[p.id].open) { try { H.conns[p.id].send({ t: 'state', s: viewFor(p.id) }); } catch (e) {} }
  }
}

/* =========================================================
   İSTEMCİ
   ========================================================= */
let C = { conn: null, peer: null, isHost: false, code: null, name: '', closing: false, retries: 0 };
let S = null;            // son uygulanan durum
let lastSeq = -1;
let queue = Promise.resolve();
let pending = 0;
let deadlineLocal = 0;
let dealing = false;

function send(msg) {
  if (C.isHost) { if (H) hostHandle(H.me, msg); }
  else if (C.conn && C.conn.open) C.conn.send(msg);
}

function clientJoin(code, name) {
  return new Promise((resolve, reject) => {
    const peer = C.peer && !C.peer.destroyed ? C.peer : new Peer();
    C.peer = peer;
    let done = false;
    const connect = () => {
      const conn = peer.connect(PEER_PREFIX + code, { reliable: true });
      C.conn = conn;
      const to = setTimeout(() => { if (!done) { done = true; reject(new Error('timeout')); } }, 12000);
      conn.on('open', () => {
        conn.send({ t: 'hello', cid: CID, name });
      });
      conn.on('data', msg => {
        if (!done) { done = true; clearTimeout(to); resolve(); }
        clientReceive(msg);
      });
      conn.on('close', () => onConnLost(conn));
    };
    peer.off && peer.off('error');
    peer.on('error', err => {
      if (!done) { done = true; reject(err); }
      else console.warn(err);
    });
    if (peer.open) connect(); else peer.on('open', connect);
  });
}

async function onConnLost(conn) {
  if (C.closing || C.conn !== conn) return;
  toast('Bağlantı koptu, yeniden bağlanılıyor...');
  for (let i = 0; i < 4; i++) {
    await sleep(2000);
    if (C.closing) return;
    try { await clientJoin(C.code, C.name); toast('Yeniden bağlandın ✔'); return; } catch (e) {}
  }
  goHome('Odaya bağlantı kurulamadı. Oda kapanmış olabilir.');
}

function clientReceive(msg) {
  if (msg.t === 'state') {
    pending++;
    queue = queue.then(() => applyState(msg.s)).catch(e => console.error(e)).finally(() => pending--);
  } else if (msg.t === 'emoji') {
    showEmoji(msg.pid, msg.e);
  } else if (msg.t === 'closed') {
    goHome('Oda yönetici tarafından kapatıldı.');
  } else if (msg.t === 'kicked') {
    goHome('Yönetici seni odadan çıkardı.');
  } else if (msg.t === 'error') {
    goHome(msg.msg);
  }
}

function goHome(message) {
  C.closing = true;
  try { C.conn && C.conn.close(); } catch (e) {}
  try { C.peer && C.peer.destroy(); } catch (e) {}
  C = { conn: null, peer: null, isHost: false, code: null, name: '', closing: false, retries: 0 };
  S = null; lastSeq = -1; queue = Promise.resolve(); pending = 0;
  chatLog.length = 0; $('#chatLog').innerHTML = ''; $('#emojiPicker').classList.remove('open');
  $('#lobby').classList.add('hidden');
  $('#endOverlay').classList.add('hidden');
  showScreen('home');
  $('#homeMsg').textContent = message || '';
  history.replaceState(null, '', location.pathname);
}

function showScreen(id) {
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === id));
}

/* ---------- DURUM UYGULAMA + ANİMASYON ---------- */
async function applyState(s) {
  const first = S === null;
  const events = s.events.filter(e => e.seq > lastSeq);
  const animate = !first && pending <= 2 && !document.hidden;
  const prev = S;
  if (animate) {
    let i = 0;
    while (i < events.length) {
      const e = events[i];
      if (e.type === 'deal') {
        S = s; dealing = true; render(); await animDeal(s); dealing = false;
        i++;
      } else if (e.type === 'discard') {
        const batch = [];
        while (i < events.length && events[i].type === 'discard') batch.push(events[i++]);
        await Promise.all(batch.map((ev, k) => sleep(k * 110).then(() => animDiscard(ev, s))));
      } else if (e.type === 'draw') {
        await animDraw(e, s); i++;
      } else {
        notify(e, s, prev); i++;
      }
    }
  } else if (!first) {
    events.forEach(e => { if (e.type === 'end' || e.type === 'finish') notify(e, s, prev); });
  }
  if (s.events.length) lastSeq = s.events[s.events.length - 1].seq;
  S = s;
  deadlineLocal = Date.now() + (s.turnLeft || 0);
  render(events);
}

function pname(id, s = S) { const p = s && s.players.find(x => x.id === id); return p ? p.name : '?'; }

function notify(e, s) {
  if (e.type === 'finish') {
    const me = e.pid === s.me;
    toast(me ? '🎉 Elini bitirdin! ' + e.rank + '. oldun' : '🎉 ' + pname(e.pid, s) + ' elini bitirdi (' + e.rank + '.)');
    const el = me ? $('#handArea') : seatEl(e.pid);
    if (el) confetti(el.getBoundingClientRect(), me ? 60 : 25);
  } else if (e.type === 'end') {
    // Bitiş paneli render içinde gösterilir
  } else if (e.type === 'join') {
    if (e.pid !== s.me) toast('👋 ' + pname(e.pid, s) + ' odaya katıldı');
  } else if (e.type === 'leave') {
    if (e.pid !== s.me) toast('🚪 ' + (e.name || pname(e.pid, s)) + ' ayrıldı');
  }
}

function seatEl(pid) { return $(`.seat[data-pid="${pid}"]`); }
function rectOf(el) { return el ? el.getBoundingClientRect() : null; }
function centerRect(r) { return { left: r.left + r.width / 2, top: r.top + r.height / 2 }; }

function fly(from, to, html, { duration = 550, flip = false, rotate = 0, scaleTo = 1 } = {}) {
  return new Promise(res => {
    if (!from || !to) return res();
    const d = document.createElement('div');
    d.className = 'fly' + (flip ? ' inner-flip' : '');
    d.innerHTML = html;
    $('#fx').appendChild(d);
    const w = d.firstElementChild.offsetWidth, h = d.firstElementChild.offsetHeight;
    const a = centerRect(from), b = centerRect(to);
    d.style.left = (a.left - w / 2) + 'px';
    d.style.top = (a.top - h / 2) + 'px';
    d.style.transitionDuration = duration + 'ms';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      d.style.transform = `translate(${b.left - a.left}px, ${b.top - a.top}px) rotate(${rotate}deg) scale(${scaleTo})`;
    }));
    setTimeout(() => { d.remove(); res(); }, duration + 30);
  });
}

async function animDeal(s) {
  const total = Object.values(s.events.find(e => e.type === 'deal' && e.seq > lastSeq)?.counts || {}).reduce((a, b) => a + b, 0) || 49;
  const order = s.order;
  const n = Math.min(total, 42);
  const from = rectOf($('#pile'));
  const jobs = [];
  for (let i = 0; i < n; i++) {
    const pid = order[i % order.length];
    const to = pid === s.me ? rectOf($('#handArea')) : rectOf(seatEl(pid));
    jobs.push(sleep(i * 28).then(() => fly(from, to, cardHTML(null), { duration: 420, rotate: (Math.random() * 40 - 20), scaleTo: pid === s.me ? 1 : 0.45 })));
  }
  await Promise.all(jobs);
}

async function animDiscard(e, s) {
  const pileR = rectOf($('#pile'));
  const jobs = e.cards.map((c, k) => {
    let from = null;
    if (e.pid === s.me) from = rectOf($(`#hand .card[data-cid="${c}"]`));
    if (!from) from = rectOf(seatEl(e.pid));
    const mine = $(`#hand .card[data-cid="${c}"]`); if (mine) mine.style.visibility = 'hidden';
    return sleep(k * 90).then(() => fly(from, pileR, cardHTML(c), { duration: 500, rotate: k ? 12 : -10 }));
  });
  await Promise.all(jobs);
  $('#pile').innerHTML = e.cards.map((c, k) => cardHTML(c, `style="transform:rotate(${k ? 12 : -10}deg)"`)).join('');
}

async function animDraw(e, s) {
  const me = s.me;
  let from, to, html, flip = false;
  if (e.to === me) {
    const dz = $$('#drawCards .card')[e.idx];
    from = rectOf(dz) || rectOf(seatEl(e.from));
    if (dz) dz.style.visibility = 'hidden';
    to = rectOf($('#handArea'));
    html = cardHTML(e.card); flip = true;
  } else if (e.from === me) {
    const el = $(`#hand .card[data-cid="${e.card}"]`);
    from = rectOf(el) || rectOf($('#handArea'));
    if (el) el.style.visibility = 'hidden';
    to = rectOf(seatEl(e.to));
    html = cardHTML(e.card);
    toast('😬 ' + pname(e.to, s) + ' senden ' + cardName(e.card) + ' çekti');
  } else {
    from = rectOf(seatEl(e.from)); to = rectOf(seatEl(e.to)); html = cardHTML(null);
  }
  $('#drawZone').classList.add('hidden');
  await fly(from, to, html, { duration: 650, flip, rotate: e.to === me ? 0 : 8 });
  if (e.to === me) {
    lastDrawn = e.card;
    if (rankOf(e.card) === 'K') toast('😱 Papazı çektin!');
    else toast('🃏 ' + cardName(e.card) + ' çektin');
  }
}
let lastDrawn = null;

function cardName(c) { return (RANK_LABEL[rankOf(c)] || rankOf(c)) + SUIT_SYM[suitOf(c)]; }

function cardHTML(c, extra = '') {
  if (!c) return `<div class="card back" ${extra}></div>`;
  const r = rankOf(c), su = suitOf(c);
  const red = su === 'H' || su === 'D';
  const isK = r === 'K';
  const center = isK ? '♚' : SUIT_SYM[su];
  return `<div class="card face${red ? ' red' : ''}${isK ? ' king-card' : ''}" data-cid="${c}" ${extra}>
    <span class="c-rank">${r}<small>${SUIT_SYM[su]}</small></span>
    <span class="c-suit">${center}</span>
    <span class="c-rank bottom">${r}<small>${SUIT_SYM[su]}</small></span>
  </div>`;
}

function confetti(r, n = 40) {
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  for (let i = 0; i < n; i++) {
    const d = document.createElement('div');
    d.className = 'confetti';
    d.style.left = cx + 'px'; d.style.top = cy + 'px';
    d.style.background = PAIR_COLORS[i % PAIR_COLORS.length];
    const ang = Math.random() * Math.PI * 2, dist = 60 + Math.random() * 160;
    d.style.setProperty('--dx', Math.cos(ang) * dist + 'px');
    d.style.setProperty('--dy', (Math.sin(ang) * dist + 80) + 'px');
    d.style.setProperty('--rot', (Math.random() * 720 - 360) + 'deg');
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 1700);
  }
}

function toast(text) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = text;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), 3100);
  while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove();
}

/* ---------- RENDER ---------- */
function colorOf(id, s = S) {
  const i = s.players.findIndex(p => p.id === id);
  return COLORS[(i < 0 ? 0 : i) % COLORS.length];
}

function render() {
  const s = S; if (!s) return;
  const me = s.players.find(p => p.id === s.me);
  const isHost = s.me === s.hostId;
  $('#roomCode').textContent = s.code;
  $('#roundInfo').textContent = s.round ? `El #${s.round} · Atılan: ${s.pileCount}/48` : 'Oyun başlamadı';

  renderSeats(s);
  renderHand(s);
  renderDrawZone(s);
  renderScore(s);

  // atılan kart yığını
  if (!$('#fx').children.length) {
    $('#pile').innerHTML = s.pile.map((c, k) => cardHTML(c, `style="transform:rotate(${k ? 12 : -10}deg)"`)).join('');
  }

  // merkez metni
  let ct = '';
  if (s.phase === 'playing' && s.turn) {
    ct = `<b>${esc(pname(s.turn))}</b> ➜ <b>${esc(pname(s.target))}</b>'den çekiyor`;
  }
  $('#centerText').innerHTML = ct;

  // otomatik at
  $('#autoToggle').checked = !!(me && me.auto);
  const myHasPairs = hasPairs(s.hand);
  $('#discardAllBtn').classList.toggle('hidden', !!(me && me.auto) || s.phase !== 'playing');
  $('#discardAllBtn').disabled = !myHasPairs;

  // durum
  let st = '';
  const inGame = me && me.inGame;
  if (s.phase === 'lobby') st = 'Oyuncular bekleniyor...';
  else if (s.phase === 'playing') {
    if (!inGame) st = '👀 İzliyorsun – bir sonraki elde katılacaksın';
    else if (me.rank >= 0) st = `🎉 Elini bitirdin (${me.rank + 1}.) – izliyorsun`;
    else if (s.turn === s.me) st = `<b>Sıra sende!</b> ${esc(pname(s.target))}'in elinden bir kart çek`;
    else st = `Sıra: <b>${esc(pname(s.turn))}</b>`;
    if (inGame && me.rank < 0 && !me.auto && myHasPairs) st += ' · Çift kartlarına dokunup atabilirsin';
  } else if (s.phase === 'roundEnd') st = 'El bitti';
  $('#status').innerHTML = st;

  // lobi
  const lobby = $('#lobby');
  if (s.phase === 'lobby') {
    lobby.classList.remove('hidden');
    $('#lobbyCode').textContent = s.code;
    $('#lobbyList').innerHTML = s.players.map(p => `
      <li><div class="avatar" style="background:${colorOf(p.id)}">${esc(p.name[0].toUpperCase())}</div>
      <span class="nm">${esc(p.name)}${p.id === s.me ? ' (sen)' : ''}</span>
      ${p.id === s.hostId ? '<span title="Yönetici">👑 Yönetici</span>' : ''}
      ${!p.connected ? '<span title="Bağlantı yok">📴</span>' : ''}
      ${isHost && p.id !== s.me ? `<button class="kick" data-kick="${p.id}" title="Odadan çıkar">✕</button>` : ''}
      </li>`).join('');
    const ready = s.players.filter(p => p.connected).length;
    $('#lobbyActions').innerHTML = isHost
      ? `<button class="btn primary big" id="startBtn" ${ready < 2 ? 'disabled' : ''}>▶ Oyunu Başlat (${ready} oyuncu)</button>
         ${ready < 2 ? '<p class="wait">Başlamak için en az 2 oyuncu gerekli</p>' : ''}`
      : '<p class="wait">Yöneticinin oyunu başlatması bekleniyor...</p>';
  } else lobby.classList.add('hidden');

  // el sonu
  const end = $('#endOverlay');
  if (s.phase === 'roundEnd') {
    const wasHidden = end.classList.contains('hidden');
    end.classList.remove('hidden');
    const loserMe = s.loser === s.me;
    $('#endTitle').innerHTML = s.loser
      ? (loserMe ? '😭 Papaz sende kaldı!' : `👑 Papaz <span style="color:#fff">${esc(pname(s.loser))}</span>'de kaldı!`)
      : 'El bitti';
    const rows = s.finished.map((id, i) => `<li><span>${['🥇', '🥈', '🥉'][i] || (i + 1) + '.'} ${esc(pname(id))}</span><b>+${s.gains?.[id] ?? 0}</b></li>`);
    if (s.loser) rows.push(`<li class="loser"><span>👑 ${esc(pname(s.loser))}</span><b>+0</b></li>`);
    $('#endList').innerHTML = rows.join('');
    const ready = s.players.filter(p => p.connected).length;
    $('#endActions').innerHTML = isHost
      ? `<button class="btn primary big" id="newRoundBtn" ${ready < 2 ? 'disabled' : ''}>🔄 Yeni El Başlat</button>
         <p class="wait" style="margin-top:10px">Odayı kapatana kadar oyun devam eder.</p>`
      : '<p class="wait">Yöneticinin yeni eli başlatması bekleniyor...</p>';
    if (wasHidden) {
      if (loserMe) { $('.end-panel').animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-10px)' }, { transform: 'translateX(10px)' }, { transform: 'translateX(0)' }], { duration: 300, iterations: 3 }); }
      else if (s.finished[0] === s.me) confetti({ left: innerWidth / 2 - 50, top: innerHeight / 3, width: 100, height: 10 }, 80);
    }
  } else end.classList.add('hidden');
}

function hasPairs(hand) {
  const seen = {};
  for (const c of hand) { const r = rankOf(c); if (seen[r]) return true; seen[r] = 1; }
  return false;
}

function seatList(s) {
  if (s.phase === 'lobby' || !s.order.length) return s.players.map(p => p.id);
  return s.order.slice();
}

function renderSeats(s) {
  const ids = seatList(s);
  const myIdx = ids.indexOf(s.me);
  const others = myIdx >= 0 ? [...ids.slice(myIdx + 1), ...ids.slice(0, myIdx)] : ids;
  const total = others.length + 1;
  const pos = [];
  if (myIdx >= 0) pos.push({ id: s.me, x: 50, y: 92 });
  others.forEach((id, i) => {
    const ang = Math.PI / 2 + (i + 1) * (2 * Math.PI / total);
    pos.push({ id, x: 50 + 45 * Math.cos(ang), y: 50 + 41 * Math.sin(ang) });
  });
  const html = pos.map(({ id, x, y }) => {
    const p = s.players.find(q => q.id === id); if (!p) return '';
    const isMe = id === s.me;
    const cls = ['seat'];
    if (s.turn === id) cls.push('turn');
    if (s.target === id && s.turn === s.me) cls.push('target');
    if (!p.connected) cls.push('offline');
    if (p.rank >= 0) cls.push('done');
    const n = dealing ? 0 : p.count;
    const backs = (!isMe && s.phase !== 'lobby') ? `<div class="seat-backs">${Array.from({ length: Math.min(n, 10) }, () => '<div class="card-back-mini"></div>').join('')}</div>` : '';
    let tag = '';
    if (p.rank >= 0) tag = `<span class="seat-tag">${['🥇', '🥈', '🥉'][p.rank] || ''} ${p.rank + 1}.</span>`;
    else if (s.phase === 'roundEnd' && s.loser === id) tag = '<span class="seat-tag" style="background:#d22b3a;color:#fff">👑 Papaz</span>';
    const count = s.phase !== 'lobby' && p.inGame && p.rank < 0 ? `<span class="seat-count">${n} kart</span>` : '';
    return `<div class="${cls.join(' ')}" data-pid="${id}" style="left:${x}%;top:${y}%">
      <div class="avatar" style="background:${colorOf(id)}">${esc(p.name[0].toUpperCase())}
        ${id === s.hostId ? '<span class="badge left" title="Yönetici">👑</span>' : ''}
        ${!p.connected ? '<span class="badge" title="Bağlantı yok">📴</span>' : ''}
      </div>
      <div class="seat-name">${esc(p.name)}${isMe ? ' (sen)' : ''}</div>
      ${tag || count}
      ${backs}
    </div>`;
  }).join('');
  $('#seats').innerHTML = html;
}

function renderHand(s) {
  const handEl = $('#hand');
  const me = s.players.find(p => p.id === s.me);
  if (dealing || s.phase === 'lobby') { handEl.innerHTML = ''; return; }
  if (!me || !me.inGame) { handEl.innerHTML = '<div class="hand-empty">👀 İzleyicisin</div>'; return; }
  if (!s.hand.length) { handEl.innerHTML = `<div class="hand-empty">${me.rank >= 0 ? '🎉 Kartların bitti! Oyunu izliyorsun.' : ''}</div>`; return; }
  // Sırala: çiftler yan yana gelsin, papaz en sonda
  const hand = s.hand.slice().sort((a, b) => rankIdx(a) - rankIdx(b) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)));
  const counts = {}; hand.forEach(c => counts[rankOf(c)] = (counts[rankOf(c)] || 0) + 1);
  const pairRanks = Object.keys(counts).filter(r => counts[r] >= 2);
  const avail = $('#handArea').clientWidth - 24;
  const w = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--card-w')) || 64;
  const n = hand.length;
  let gap = n > 1 ? Math.min(6, (avail - w) / (n - 1) - w) : 0;
  gap = Math.max(gap, -w + 14);
  const clickable = s.phase === 'playing';
  handEl.innerHTML = hand.map((c, i) => {
    const r = rankOf(c);
    const pi = pairRanks.indexOf(r);
    const style = `margin-left:${i ? gap : 0}px;${pi >= 0 ? `--pc:${PAIR_COLORS[pi % PAIR_COLORS.length]}` : ''}`;
    const cls = (pi >= 0 ? ' paired' + (clickable ? ' clickable' : '') : '') + (c === lastDrawn ? ' new-card' : '');
    return cardHTML(c, `style="${style}"`).replace('class="card face', 'class="card face' + cls);
  }).join('');
  lastDrawn = null;
}

let timerInt = null;
function renderDrawZone(s) {
  const dz = $('#drawZone');
  const myTurn = s.phase === 'playing' && s.turn === s.me && s.target && !dealing;
  if (!myTurn) { dz.classList.add('hidden'); return; }
  dz.classList.remove('hidden');
  const tp = s.players.find(p => p.id === s.target);
  $('#drawTitle').textContent = `🎯 ${tp ? tp.name : ''} oyuncusunun elinden bir kart seç`;
  const n = tp ? tp.count : 0;
  const avail = dz.clientWidth - 30;
  const w = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--card-w')) || 64;
  let gap = n > 1 ? Math.min(8, (avail - w) / (n - 1) - w) : 0;
  gap = Math.max(gap, -w + 12);
  $('#drawCards').innerHTML = Array.from({ length: n }, (_, i) => `<div class="card back" data-idx="${i}" style="margin-left:${i ? gap : 0}px"></div>`).join('');
  clearInterval(timerInt);
  const tick = () => {
    const left = Math.max(0, deadlineLocal - Date.now());
    $('#timerBar div').style.width = (left / TURN_MS * 100) + '%';
    if (!left) clearInterval(timerInt);
  };
  tick(); timerInt = setInterval(tick, 250);
}

function renderScore(s) {
  const rows = s.players.slice().sort((a, b) => b.points - a.points || a.papaz - b.papaz);
  $('#scoreBody').innerHTML = rows.map((p, i) => `
    <tr class="${p.id === s.me ? 'me' : ''}">
      <td>${i + 1}</td>
      <td class="nm">${esc(p.name)}${!p.connected ? ' 📴' : ''}</td>
      <td><b>${p.points}</b></td><td>${p.wins}</td><td>${p.papaz}</td>
    </tr>`).join('');
}

/* ---------- ARAYÜZ OLAYLARI ---------- */
function getName() {
  const n = $('#nameInput').value.trim();
  if (!n) { $('#homeMsg').textContent = 'Lütfen adını yaz.'; $('#nameInput').focus(); return null; }
  localStorage.setItem('pk_name', n);
  return n;
}

function inviteLink() { return location.origin + location.pathname + '?oda=' + (S ? S.code : C.code); }

async function copyInvite() {
  const link = inviteLink();
  try { await navigator.clipboard.writeText(link); toast('🔗 Davet bağlantısı kopyalandı'); }
  catch (e) { prompt('Davet bağlantısı:', link); }
}

function enterGame(code) {
  C.code = code;
  showScreen('game');
  history.replaceState(null, '', location.pathname + '?oda=' + code);
}

function setBusy(b) { $('#createBtn').disabled = b; $('#joinBtn').disabled = b; }

$('#createBtn').onclick = async () => {
  const name = getName(); if (!name) return;
  if (typeof Peer === 'undefined') { $('#homeMsg').textContent = 'Bağlantı kütüphanesi yüklenemedi. İnternetini kontrol et.'; return; }
  setBusy(true); $('#homeMsg').textContent = 'Oda kuruluyor...';
  try {
    const code = await hostCreate(name);
    C.isHost = true; C.name = name; C.closing = false;
    $('#homeMsg').textContent = '';
    enterGame(code);
    hostBroadcast();
  } catch (e) {
    console.error(e);
    $('#homeMsg').textContent = 'Oda kurulamadı: ' + (e.type || e.message || e);
  }
  setBusy(false);
};

$('#joinBtn').onclick = async () => {
  const name = getName(); if (!name) return;
  const code = $('#codeInput').value.trim().toUpperCase();
  if (code.length < 4) { $('#homeMsg').textContent = 'Geçerli bir oda kodu gir.'; return; }
  if (typeof Peer === 'undefined') { $('#homeMsg').textContent = 'Bağlantı kütüphanesi yüklenemedi. İnternetini kontrol et.'; return; }
  setBusy(true); $('#homeMsg').textContent = 'Odaya bağlanılıyor...';
  C.closing = false; C.name = name; C.code = code; C.isHost = false;
  try {
    await clientJoin(code, name);
    $('#homeMsg').textContent = '';
    enterGame(code);
  } catch (e) {
    console.error(e);
    try { C.peer && C.peer.destroy(); } catch (x) {}
    C.peer = null; C.conn = null;
    $('#homeMsg').textContent = (e && e.type === 'peer-unavailable') ? 'Oda bulunamadı. Kodu kontrol et.' : 'Bağlanılamadı: ' + (e.type || e.message || e);
  }
  setBusy(false);
};

$('#codeInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('#joinBtn').click(); });
$('#nameInput').addEventListener('keydown', e => { if (e.key === 'Enter') ($('#codeInput').value.trim() ? $('#joinBtn') : $('#createBtn')).click(); });

$('#copyLinkBtn').onclick = copyInvite;
$('#lobbyCopy').onclick = copyInvite;
/* ---------- EMOJİ SOHBET ---------- */
const chatLog = [];
function showEmoji(pid, e) {
  if (!S) return;
  const name = pname(pid);
  chatLog.push({ name, e, me: pid === S.me });
  if (chatLog.length > 40) chatLog.shift();
  $('#chatLog').innerHTML = chatLog.map(m => `<div class="chat-line${m.me ? ' me' : ''}"><b>${esc(m.name)}</b><span>${m.e}</span></div>`).join('');
  $('#chatLog').scrollTop = 1e6;
  // koltuğun üstünde baloncuk
  const lobbyOpen = !$('#lobby').classList.contains('hidden') || !$('#endOverlay').classList.contains('hidden');
  const anchor = lobbyOpen ? null : seatEl(pid);
  const b = document.createElement('div');
  b.className = 'emoji-bubble';
  b.innerHTML = `<span class="eb-emoji">${e}</span>${anchor ? '' : `<span class="eb-name">${esc(name)}</span>`}`;
  const narrow = innerWidth <= 820;
  if (anchor) {
    const av = anchor.querySelector('.avatar') || anchor;
    const r = av.getBoundingClientRect();
    const x = Math.min(innerWidth - 44, Math.max(44, r.left + r.width / 2));
    b.style.left = x + 'px';
    if (r.top < 120) {            // ekranın üstündeki koltuk: baloncuk aşağı açılsın
      b.classList.add('below');
      b.style.top = (r.bottom + 8) + 'px';
    } else {
      b.style.top = (r.top - 8) + 'px';
    }
  } else {
    b.classList.add('floating');
    b.style.left = (20 + Math.random() * 60) + '%';
    b.style.top = '70%';
  }
  document.body.appendChild(b);
  setTimeout(() => b.remove(), 2600);
  // Telefonda sohbet paneli kapalı olduğundan mesajı bildirim olarak da göster
  if (narrow && pid !== S.me) toast(name + ': ' + e);
  if (pid !== S.me && !$('#emojiPicker').classList.contains('open')) {
    $('#emojiBtn').classList.add('ping'); setTimeout(() => $('#emojiBtn').classList.remove('ping'), 700);
  }
}

$('#emojiPicker').innerHTML = EMOJIS.map(e => `<button class="emoji-opt" data-emoji="${e}">${e}</button>`).join('');
$('#emojiBtn').onclick = ev => { ev.stopPropagation(); $('#emojiPicker').classList.toggle('open'); };
$('#emojiPicker').addEventListener('click', ev => {
  const b = ev.target.closest('[data-emoji]'); if (!b) return;
  ev.stopPropagation();
  send({ t: 'emoji', e: b.dataset.emoji });
  if (innerWidth <= 820) $('#emojiPicker').classList.remove('open');  // telefonda kendi baloncuğun görünsün
});
document.addEventListener('click', ev => {
  if (!ev.target.closest('#emojiPicker') && !ev.target.closest('#emojiBtn')) $('#emojiPicker').classList.remove('open');
});

$('#scoreToggle').onclick = () => $('#scorePanel').classList.toggle('open');

$('#leaveBtn').onclick = () => {
  if (C.isHost) {
    if (!confirm('Odayı kapatırsan oyun herkes için sona erer. Kapatılsın mı?')) return;
    send({ t: 'close' });
    goHome('Odayı kapattın.');
  } else {
    if (!confirm('Odadan çıkmak istiyor musun?')) return;
    goHome('');
  }
};

$('#autoToggle').onchange = e => send({ t: 'auto', on: e.target.checked });
$('#discardAllBtn').onclick = () => send({ t: 'discardAll' });

document.addEventListener('click', e => {
  const t = e.target;
  if (t.closest('#startBtn')) send({ t: 'start' });
  else if (t.closest('#newRoundBtn')) send({ t: 'start' });
  else if (t.closest('[data-kick]')) send({ t: 'kick', pid: t.closest('[data-kick]').dataset.kick });
  else if (t.closest('#drawCards .card')) {
    const idx = +t.closest('.card').dataset.idx;
    if (S && S.turn === S.me && !drawLock) {
      drawLock = true; setTimeout(() => drawLock = false, 800);
      t.closest('.card').style.transform = 'translateY(-26px) scale(1.08)';
      send({ t: 'draw', idx });
    }
  } else if (t.closest('#hand .card.paired.clickable')) {
    send({ t: 'discard', card: t.closest('.card').dataset.cid });
  }
});
let drawLock = false;

window.addEventListener('resize', () => { if (S) { renderHand(S); renderDrawZone(S); } });
window.addEventListener('beforeunload', e => {
  if (C.isHost && H) { e.preventDefault(); e.returnValue = ''; }
});
window.addEventListener('pagehide', () => { if (C.isHost && H) hostCloseRoom(); });

// Başlangıç
$('#nameInput').value = localStorage.getItem('pk_name') || '';
const qCode = new URLSearchParams(location.search).get('oda');
if (qCode) { $('#codeInput').value = qCode.toUpperCase(); $('#homeMsg').style.color = '#9fe3bd'; $('#homeMsg').textContent = 'Davet edildin! Adını yazıp "Katıl"a bas.'; }
$('#homeMsg').addEventListener('click', () => {});
['#createBtn', '#joinBtn'].forEach(s => $(s).addEventListener('click', () => { $('#homeMsg').style.color = ''; }));

// test/hata ayıklama için
window.__pk = { get H() { return H; }, get S() { return S; } };
})();
