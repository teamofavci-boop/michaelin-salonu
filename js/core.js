/* =========================================================
   MICHAEL'IN SALONU — oda / ağ / lobi / skor / sohbet çekirdeği
   Odayı kuran tarayıcı "sunucu" (host) olarak çalışır (PeerJS).
   Çevrim dışı modda ağ kullanılmaz, sadece botlarla oynanır.
   ========================================================= */
(() => {
'use strict';
const { $, $$, esc, sleep, shuffle, rid, makeCode, toast } = U;
const APP_NAME = "Michael'ın Salonu";
const PEER_PREFIX = 'michaelsalon-v1-';
const MAX_ROOM = 8;
const BOT_NAMES = ['Ahmet', 'Elif', 'Can', 'Zeynep', 'Mert', 'Ayşe', 'Emre', 'Deniz', 'Burak', 'Selin', 'Kerem', 'Ece', 'Ozan', 'Defne'];
const EMOJIS = ['😀','😂','🤣','😎','😍','😘','🤔','😏','😬','😱','😭','😡','🤯','🥳','😴','🙄','👍','👎','👏','🙏','💪','🔥','❤️','💔','🎉','👑','🃏','🍀','😈','🤡'];
// Eşli oyunda takım arkadaşına hazır mesajlar (yalnızca takım görür)
const TEAM_MSGS = {
  okey: ['Biteyim mi?', 'Elin nasıl?', 'Bitmeye yakınım', 'Bitebilirim!', 'Okeyim var 🀄', 'Elim kötü', 'Bekle, bitme', 'Sen bit!', 'Çifte gidiyorum', 'Ne atayım?'],
  pisti: ['Keseyim mi?', 'Kes!', 'Kesme, bekle', 'Valem (joker) var', 'Valem yok', 'Elin nasıl?', 'Sağlamın var mı?', 'Sağlamım var', 'Pişti kolluyorum', 'Valeyi sakla'],
};
// ana sayfada kar yağsın
{ const hs = document.getElementById('homeSnow'); if (hs) hs.innerHTML = Array.from({ length: 22 }, (_, i) => `<i style="left:${(i * 41) % 100}%;animation-delay:-${(i * 1.3) % 9}s;animation-duration:${8 + (i % 5)}s;font-size:${10 + (i % 4) * 4}px">❄</i>`).join(''); }
const GAME_ORDER = ['tombala', 'papaz', 'okey', 'pisti', 'bloom'];

let CID = sessionStorage.getItem('ms_cid');
if (!CID) { CID = rid(12); sessionStorage.setItem('ms_cid', CID); }
// Son oda birkaç dakika hatırlanır: uygulama kapanıp açılınca aynı oyuncu olarak masaya dönülür
const REJOIN_MS = 15 * 60 * 1000;
function getLast() { try { const l = JSON.parse(localStorage.getItem('ms_last') || 'null'); return l && Date.now() - l.t < REJOIN_MS ? l : null; } catch (e) { return null; } }
function saveLast() { if (C.code && C.code !== 'OFFLINE' && !C.isHost) localStorage.setItem('ms_last', JSON.stringify({ cid: CID, code: C.code, name: C.name, t: Date.now() })); }
function clearLast() { localStorage.removeItem('ms_last'); }
function useCidFor(code) { const l = getLast(); if (l && l.code === code && l.cid) { CID = l.cid; sessionStorage.setItem('ms_cid', CID); } }
setInterval(() => { if (C.code && !C.closing) saveLast(); }, 20000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { saveLast(); return; }
  // geri gelince bağlantı kopmuşsa hemen yeniden bağlan
  if (!C.isHost && C.code && !C.closing && C.conn && !C.conn.open && !C.reconnecting) onConnLost(C.conn);
});
const GRACE_MS = 15 * 60 * 1000;           // kopan oyuncunun koltuğu bu süre ayrılır (bot onun yerine oynar)
const isActive = p => p.connected || p.bot || (p.awayAt && Date.now() - p.awayAt < GRACE_MS);

const isApk = () => !!window.AndroidBridge;
const isAndroid = /android/i.test(navigator.userAgent);

/* =========================================================
   HOST
   ========================================================= */
let H = null;

function newHost(code, peer, name, offline) {
  H = {
    peer, offline, code, me: CID, conns: {}, players: [], gameId: 'papaz', phase: 'lobby', round: 0,
    G: null, scores: {}, prefs: {}, seq: 0, events: [], timer: null, deadline: 0, botTimer: null,
    turnKey: null, summary: null, chatTimes: {}, seats: [null, null, null, null], teams: {}, opts: {},
  };
  H.players.push({ id: CID, name, connected: true, bot: false });
  if (peer) {
    peer.on('connection', hostOnConnection);
    peer.on('disconnected', () => { try { if (!peer._msDead && !peer.destroyed) peer.reconnect(); } catch (e) {} });
    peer.on('error', err => { if (err && err.type === 'unavailable-id' && H && H.peer === peer) demoteHost(); });
    // yoklama: sessiz kalan oyuncu kopmuş sayılır (bot hemen yerine oynar)
    const hb = setInterval(() => {
      if (!H || H.peer !== peer) { clearInterval(hb); return; }
      const now = Date.now();
      for (const id in H.conns) {
        const c = H.conns[id];
        if (c.lastSeen && now - c.lastSeen > 16000) { try { c.close(); } catch (e) {} hostOnClose(c); continue; }
        try { c.send({ t: 'ping' }); } catch (e) {}
      }
    }, 4000);
  }
}

function hostCreate(name) {
  return new Promise((resolve, reject) => {
    const tryOpen = (attempt) => {
      const code = makeCode();
      const peer = new Peer(PEER_PREFIX + code);
      let opened = false;
      const to = setTimeout(() => { if (!opened) { try { peer.destroy(); } catch (e) {} reject(new Error('timeout')); } }, 10000);
      peer.on('open', () => { opened = true; clearTimeout(to); newHost(code, peer, name, false); resolve(code); });
      peer.on('error', err => {
        if (!opened && err.type === 'unavailable-id' && attempt < 5) { clearTimeout(to); peer.destroy(); tryOpen(attempt + 1); }
        else if (!opened) { clearTimeout(to); reject(err); }
        else console.warn('peer error', err);
      });
    };
    tryOpen(0);
  });
}

// Peer'i kalıcı kapat (kapanırken kendini yeniden bağlamasın ki oda kimliği serbest kalsın)
function killPeer(peer, delay) { if (!peer) return; peer._msDead = true; setTimeout(() => { try { peer.destroy(); } catch (e) {} }, delay || 0); }
const hp = id => H.players.find(p => p.id === id);
const mod = () => GAMES[H.gameId];

function hostOnConnection(conn) {
  conn.on('data', msg => {
    if (!msg || typeof msg !== 'object') return;
    conn.lastSeen = Date.now();
    if (msg.t === 'pong') return;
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
    p.connected = true; p.awayAt = 0; p.left = false;
    const old = H.conns[cid];
    H.conns[cid] = conn; conn.pid = cid;                       // önce yenisini kaydet: eskisinin kapanışı oyuncuyu düşürmesin
    if (old && old !== conn) { try { old.close(); } catch (e) {} }
  } else {
    if (H.players.filter(x => x.connected || x.bot).length >= MAX_ROOM) {
      conn.send({ t: 'error', msg: 'Oda dolu (en fazla ' + MAX_ROOM + ' oyuncu). Yönetici bir botu çıkarabilir.' });
      setTimeout(() => conn.close(), 300);
      return;
    }
    name = uniqueName(name);
    p = { id: cid, name, connected: true, bot: false };
    H.players.push(p);
    pushEvent({ type: 'join', pid: cid });
  }
  conn.pid = cid;
  H.conns[cid] = conn;
  H.turnKey = null;
  afterChange();
}

function uniqueName(name) {
  const base = name; let k = 2;
  while (H.players.some(x => x.name.toLowerCase() === name.toLowerCase())) name = base + ' ' + k++;
  return name;
}

function hostOnClose(conn) {
  const pid = conn.pid;
  if (!pid || !H || H.conns[pid] !== conn) return;
  delete H.conns[pid];
  const p = hp(pid);
  if (!p) return;
  const inGame = H.G && H.G.order && H.G.order.includes(pid);
  if (!inGame && !hasScore(pid)) H.players = H.players.filter(x => x.id !== pid);
  else { p.connected = false; p.awayAt = p.left ? 0 : Date.now(); }
  pushEvent({ type: 'leave', pid, name: p.name });
  H.turnKey = null;
  afterChange();
}

function hasScore(pid) { return Object.values(H.scores).some(s => s[pid] && s[pid].rounds > 0); }

function pushEvent(e) {
  e.seq = ++H.seq;
  H.events.push(e);
  if (H.events.length > 120) H.events.splice(0, H.events.length - 120);
}

function makeCtx() {
  return {
    players: H.players,
    name: id => (hp(id) || {}).name || '?',
    isBot: id => !!(hp(id) || {}).bot,
    prefs: pid => (H.prefs[pid] = H.prefs[pid] || { auto: true, autoplay: false }),
    ev: pushEvent,
    end: summary => endRound(summary),
    // özel an (ör. pişti müziği): oyun bir süre bekler, yapan "Geç" diyebilir
    hold: (ms, pid, musicMs) => { const t = H.music !== false && musicMs ? musicMs : ms; H.fx = { pid, until: Date.now() + t }; H.turnKey = null; },
    round: H.round,
    hostId: H.me,
    opts: () => optsOf(H.gameId),
    // Eşli oyun: karşılıklı koltuklar (1-3 = A, 2-4 = B)
    teams: order => (H.teams[H.gameId] && order.length === 4 && mod().meta.teams) ? Object.fromEntries(order.map(id => [id, Math.max(0, H.seats.indexOf(id)) % 2])) : null,
  };
}

// Oyuna özel lobi seçenekleri (ör. Tombala: sayıyı kim çeksin, kartlar nasıl dağıtılsın)
function optsOf(gid) {
  const o = {}, saved = (H.opts && H.opts[gid]) || {};
  (GAMES[gid].meta.options || []).forEach(op => { o[op.k] = op.choices.some(c => c[0] === saved[op.k]) ? saved[op.k] : op.def; });
  return o;
}

function hostHandle(pid, msg) {
  const p = hp(pid);
  if (!p) return;
  const isHost = pid === H.me;
  switch (msg.t) {
    case 'start': if (isHost && H.phase !== 'playing') startRound(); break;
    case 'lobby': if (isHost) { stopTimers(); H.phase = 'lobby'; H.G = null; H.summary = null; afterChange(); } break;
    case 'setGame':
      if (isHost && H.phase !== 'playing' && GAMES[msg.game]) { H.gameId = msg.game; H.G = null; H.summary = null; H.phase = 'lobby'; afterChange(); }
      break;
    case 'switchGame':
      if (isHost && H.phase !== 'playing' && GAMES[msg.game]) {
        H.gameId = msg.game; H.G = null; H.summary = null; H.phase = 'lobby';
        startRound();                              // yeterli oyuncu varsa yeni oyun hemen başlar
        if (H.phase !== 'playing') afterChange();
      }
      break;
    case 'addBot': {
      if (!isHost) return;
      if (newBot()) afterChange();
      break;
    }
    case 'kick': {
      if (!isHost || msg.pid === H.me) return;
      const t = hp(msg.pid); if (!t) return;
      const inGame = H.phase === 'playing' && H.G && H.G.order.includes(t.id);
      if (!t.bot) {
        const c = H.conns[t.id];
        if (c) { try { c.send({ t: 'kicked' }); } catch (e) {} setTimeout(() => { try { c.close(); } catch (e) {} }, 300); }
        delete H.conns[t.id];
      }
      if (inGame) { t.connected = false; if (t.bot) t.kickAfter = true; }
      else H.players = H.players.filter(x => x.id !== t.id);
      H.turnKey = null;
      afterChange();
      break;
    }
    case 'pref': {
      const pr = makeCtx().prefs(pid);
      if (msg.k === 'autoplay') { pr.autoplay = !!msg.v; H.turnKey = null; }
      if (msg.k === 'auto') pr.auto = !!msg.v;
      if (H.phase === 'playing' && mod().onPref) mod().onPref(makeCtx(), H.G, pid, msg.k, !!msg.v);
      afterChange();
      break;
    }
    case 'act':
      if (H.phase !== 'playing' || !H.G || !msg.a) return;
      if (H.fx && Date.now() < H.fx.until) return;
      if (mod().action(makeCtx(), H.G, pid, msg.a)) afterChange();
      break;
    case 'emoji': {
      if (!EMOJIS.includes(msg.e)) return;
      const now = Date.now();
      const arr = (H.chatTimes[pid] || []).filter(t => now - t < 4000);
      if (arr.length >= 5) return;
      arr.push(now); H.chatTimes[pid] = arr;
      hostSendAll({ t: 'emoji', pid, e: msg.e });
      break;
    }
    case 'team': {
      const list = TEAM_MSGS[H.gameId], G = H.G;
      if (!list || !G || !G.team || G.team[pid] === undefined || H.phase !== 'playing') return;
      const i = msg.i | 0; if (i < 0 || i >= list.length) return;
      const now = Date.now();
      const arr = (H.chatTimes[pid] || []).filter(t => now - t < 4000);
      if (arr.length >= 5) return;
      arr.push(now); H.chatTimes[pid] = arr;
      hostSendTeam(pid, i);
      // takım arkadaşı botsa eline bakıp cevap versin
      const m = mod();
      G.order.filter(id => id !== pid && G.team[id] === G.team[pid] && hp(id) && hp(id).bot).forEach(bot => {
        const r = m.teamReply ? m.teamReply(G, bot, i) : null;
        if (r !== null && r !== undefined) setTimeout(() => { if (H && H.G === G) hostSendTeam(bot, r); }, 900 + Math.random() * 900);
      });
      break;
    }
    case 'close': if (isHost) hostCloseRoom(); break;
    case 'bye': p.left = true; p.awayAt = 0; break;
    case 'music': if (isHost) { H.music = !!msg.on; afterChange(); } break;
    case 'skipFx':
      if (H.fx && (pid === H.fx.pid || isHost)) { H.fx = null; hostSendAll({ t: 'fxStop' }); H.turnKey = null; afterChange(); }
      break;
    case 'sit': {
      if (H.phase === 'playing') return;
      const idx = msg.idx | 0; if (idx < 0 || idx > 3) return;
      let who = pid;
      if (msg.pid && isHost && hp(msg.pid)) who = msg.pid;
      if (H.seats[idx] && H.seats[idx] !== who) { if (!isHost) return; }
      H.seats = H.seats.map(x => x === who ? null : x);
      H.seats[idx] = who;
      afterChange();
      break;
    }
    case 'sitBot': {
      if (!isHost || H.phase === 'playing') return;
      const idx = msg.idx | 0; if (idx < 0 || idx > 3 || H.seats[idx]) return;
      let b = H.players.find(x => x.bot && !H.seats.includes(x.id));
      if (!b) { b = newBot(); if (!b) return; }
      H.seats[idx] = b.id;
      afterChange();
      break;
    }
    case 'stand': {
      if (H.phase === 'playing') return;
      const idx = msg.idx | 0;
      if (H.seats[idx] && (isHost || H.seats[idx] === pid)) { H.seats[idx] = null; afterChange(); }
      break;
    }
    case 'teams': if (isHost) { H.teams[H.gameId] = !!msg.on; afterChange(); } break;
    case 'opt': {
      if (!isHost || H.phase === 'playing') return;
      const op = (mod().meta.options || []).find(o => o.k === msg.k);
      if (!op || !op.choices.some(c => c[0] === msg.v)) return;
      H.opts = H.opts || {}; (H.opts[H.gameId] = H.opts[H.gameId] || {})[op.k] = msg.v;
      afterChange();
      break;
    }
  }
}

function newBot(force) {
  if (!force && H.players.filter(x => x.connected || x.bot).length >= MAX_ROOM) return null;
  const used = new Set(H.players.map(x => x.name));
  const nm = BOT_NAMES.find(n => !used.has('🤖 ' + n)) || ('Bot ' + rid(2));
  const b = { id: 'bot-' + rid(6), name: '🤖 ' + nm, connected: true, bot: true };
  H.players.push(b);
  return b;
}

function cleanSeats() {
  H.seats = H.seats.map(id => { const p = id && hp(id); return p && isActive(p) ? id : null; });
}

// Koltuklu oyunlar (Okey, Pişti): oturulan koltuk sırasına göre; boşlara oturmayanlar, gerekirse bot
function seatOrder(m) {
  cleanSeats();
  const avail = H.players.filter(isActive);
  const unseated = [...avail.filter(p => !p.bot), ...avail.filter(p => p.bot)].filter(p => !H.seats.includes(p.id));
  const teamsOn = H.teams[H.gameId] && m.teams;
  const want = (m.fill || teamsOn) ? 4 : Math.min(4, avail.length);
  for (let i = 0; i < 4; i++) {
    const filled = H.seats.filter(Boolean).length;
    if (H.seats[i] || filled >= want) continue;
    const p = unseated.shift() || newBot(true);
    H.seats[i] = p.id;
  }
  return H.seats.filter(Boolean);
}

function seatedPlayers(m) {
  if (m.seats) return seatOrder(m);
  const avail = H.players.filter(isActive);
  const humans = avail.filter(p => !p.bot), bots = avail.filter(p => p.bot);
  let chosen = [...humans, ...bots].slice(0, m.max);
  // Eksik koltuklara bot (ör. Okey 4 kişi)
  if (m.fill) {
    while (chosen.length < m.fill && H.players.length < MAX_ROOM + 4) {
      const used = new Set(H.players.map(x => x.name));
      const nm = BOT_NAMES.find(n => !used.has('🤖 ' + n)) || ('Bot' + rid(2));
      const b = { id: 'bot-' + rid(6), name: '🤖 ' + nm, connected: true, bot: true };
      H.players.push(b); chosen.push(b);
    }
  }
  // Oda sırasını koru
  return H.players.filter(p => chosen.includes(p)).map(p => p.id);
}

function startRound() {
  const m = mod();
  const order = seatedPlayers(m.meta);
  if (!m.meta.seats) { /* koltuksuz oyun */ }
  if (order.length < m.meta.min) return;
  H.round++;
  const sc = scoreTable();
  order.forEach(id => { if (!sc[id]) sc[id] = initScore(); });
  // Oyuncu sırası her elde bir kaydırılır (başlayan değişsin)
  const shift = (H.round - 1) % order.length;
  const rotated = [...order.slice(shift), ...order.slice(0, shift)];
  H.summary = null; H.fx = null;
  H.phase = 'playing';
  H.G = m.start(makeCtx(), rotated, order);
  H.turnKey = null;
  pushEvent({ type: 'start', game: H.gameId, round: H.round });
  afterChange();
}

function scoreTable() { return (H.scores[H.gameId] = H.scores[H.gameId] || {}); }
function initScore() { const m = mod(); const s = { rounds: 0 }; m.meta.columns.forEach(c => s[c.k] = c.init ?? (c.type === 'marks' ? '' : 0)); return s; }

function endRound(summary) {
  stopTimers();
  H.phase = 'roundEnd';
  const sc = scoreTable();
  for (const pid in (summary.deltas || {})) {
    if (!sc[pid]) sc[pid] = initScore();
    const d = summary.deltas[pid];
    for (const k in d) {
      if (typeof d[k] === 'number') sc[pid][k] = (sc[pid][k] || 0) + d[k];
      else if (typeof d[k] === 'string') sc[pid][k] = (sc[pid][k] || '') + d[k];
    }
    sc[pid].rounds++;
  }
  H.summary = summary;
  pushEvent({ type: 'end' });
  // Oyundan atılan botları temizle
  H.players = H.players.filter(p => !(p.bot && p.kickAfter));
}

function stopTimers() { clearTimeout(H.timer); clearTimeout(H.botTimer); H.timer = H.botTimer = null; H.deadline = 0; H.turnKey = null; }

// Her durum değişiminden sonra: sıra / bot / zamanlayıcı + yayın
function afterChange() {
  if (!H) return;
  if (H.phase !== 'playing') cleanSeats();
  if (H.phase === 'playing' && H.G) {
    const m = mod();
    const pid = m.turn(H.G);
    const key = pid ? pid + ':' + (H.G.step || 0) : null;
    if (key !== H.turnKey) {
      clearTimeout(H.timer); clearTimeout(H.botTimer); H.deadline = 0;
      H.turnKey = key;
      const wait = H.fx ? Math.max(0, H.fx.until - Date.now()) : 0;
      if (wait > 0) {
        H.botTimer = setTimeout(() => { if (H) { H.fx = null; H.turnKey = null; afterChange(); } }, wait);
      } else if (pid) {
        H.fx = null;
        const p = hp(pid);
        const auto = !p || p.bot || !p.connected || makeCtx().prefs(pid).autoplay;
        if (auto) {
          const delay = (p && p.bot) ? (m.meta.botDelay || 1000) + Math.random() * 500 : (!p && m.tickMs) ? m.tickMs(H.G) : 900;
          H.deadline = 0;
          H.botTimer = setTimeout(() => runBot(pid, key), delay);
        } else {
          const ms = m.meta.turnMs || 30000;
          H.deadline = Date.now() + ms;
          H.timer = setTimeout(() => runBot(pid, key), ms);
        }
      }
    }
  }
  hostBroadcast();
}

function runBot(pid, key) {
  if (!H || H.phase !== 'playing' || H.turnKey !== key) return;
  try { mod().bot(makeCtx(), H.G, pid); } catch (e) { console.error('bot error', e); }
  H.turnKey = null;
  afterChange();
}

function hostCloseRoom() {
  if (!H) return;
  localStorage.removeItem('ms_host'); clearTimeout(H.snapTimer);
  stopTimers();
  for (const id in H.conns) { try { H.conns[id].send({ t: 'closed' }); } catch (e) {} }
  const peer = H.peer;
  killPeer(peer, 400);
  H = null;
}

function viewFor(pid) {
  const m = mod();
  const ctx = makeCtx();
  const turn = H.phase === 'playing' && H.G ? m.turn(H.G) : null;
  return {
    code: H.code, offline: H.offline, me: pid, hostId: H.me, phase: H.phase, gameId: H.gameId, round: H.round,
    players: H.players.map(p => ({ id: p.id, name: p.name, connected: p.connected, bot: p.bot, away: !p.connected && !p.bot && isActive(p) })),
    music: H.music !== false,
    prefs: ctx.prefs(pid),
    scores: H.scores,
    summary: H.summary,
    order: H.G ? H.G.order : [],
    turn,
    turnLeft: H.deadline ? Math.max(0, H.deadline - Date.now()) : 0,
    game: H.G ? m.view(ctx, H.G, pid) : null,
    events: H.events.map(e => m.filterEvent ? m.filterEvent(e, pid) : e),
    seats: H.seats, teams: !!H.teams[H.gameId], opts: optsOf(H.gameId),
  };
}

function hostSendAll(obj) {
  for (const p of H.players) {
    if (p.id === H.me) setTimeout(() => clientReceive(obj), 0);
    else if (H.conns[p.id] && H.conns[p.id].open) { try { H.conns[p.id].send(obj); } catch (e) {} }
  }
}

function hostSendTeam(pid, i) {
  const G = H.G; if (!G || !G.team) return;
  const obj = { t: 'team', pid, i, game: H.gameId };
  for (const id of G.order) {
    if (G.team[id] !== G.team[pid]) continue;
    if (id === H.me) setTimeout(() => clientReceive(obj), 0);
    else if (H.conns[id] && H.conns[id].open) { try { H.conns[id].send(obj); } catch (e) {} }
  }
}

/* ---------- Yönetici devri: oda durumu sıradaki oyuncuda yedeklenir ---------- */
const ROOM_KEEP_MS = 10 * 60 * 1000;      // yönetici kopsa da oda 10 dk yaşar
const SNAP_KEYS = ['code', 'players', 'gameId', 'phase', 'round', 'G', 'scores', 'prefs', 'seq', 'events', 'summary', 'seats', 'teams', 'music', 'opts'];
function snapshot() {
  const d = { hostId: H.me, t: Date.now() };
  SNAP_KEYS.forEach(k => d[k] = H[k]);
  return JSON.parse(JSON.stringify(d));
}
function successorId() {
  const p = H.players.find(x => x.id !== H.me && !x.bot && x.connected && H.conns[x.id] && H.conns[x.id].open);
  return p ? p.id : null;
}
function queueSnap() {
  if (!H || H.offline || H.snapTimer) return;
  H.snapTimer = setTimeout(() => {
    if (!H) return;
    H.snapTimer = null;
    const snap = snapshot(), succ = successorId();
    snap.succ = succ;
    try { localStorage.setItem('ms_host', JSON.stringify({ cid: H.me, name: C.name, snap })); } catch (e) {}
    if (H.succ && H.succ !== succ && H.conns[H.succ]) { try { H.conns[H.succ].send({ t: 'snap', d: null }); } catch (e) {} }
    H.succ = succ;
    if (succ) { try { H.conns[succ].send({ t: 'snap', d: snap }); } catch (e) {} }
  }, 700);
}
// başka biri yönetici olduysa (bağlantı kopmuşken) bu cihaz oyuncu olarak masaya döner
function demoteHost() {
  if (!H || H.offline) return;
  for (const id in H.conns) { try { H.conns[id].send({ t: 'moved' }); } catch (e) {} }
  const code = H.code, peer = H.peer;
  stopTimers(); clearTimeout(H.snapTimer); H = null;
  killPeer(peer, 300);
  localStorage.removeItem('ms_host');
  C.isHost = false; C.peer = null; C.conn = null; C.code = code;
  toast('Bağlantın koptuğu için yöneticilik devredildi, masaya oyuncu olarak dönülüyor...');
  rejoinLoop();
}
// odanın kimliğini almaya çalış (yönetici olmak için)
function claimRoom(code) {
  return new Promise(res => {
    if (typeof Peer === 'undefined') return res(null);
    const peer = new Peer(PEER_PREFIX + code);
    let done = false;
    const fin = v => { if (done) return; done = true; clearTimeout(to); if (!v) { try { peer.destroy(); } catch (e) {} } res(v); };
    const to = setTimeout(() => fin(null), 8000);
    peer.on('open', () => fin(peer));
    peer.on('error', e => { console.warn('claimRoom', e && e.type); fin(null); });
  });
}
function restoreHost(snap, peer, leaving) {
  newHost(snap.code, peer, C.name, false);
  SNAP_KEYS.forEach(k => { if (k in snap) H[k] = snap[k]; });
  const now = Date.now();
  H.players.forEach(p => {
    if (p.bot) return;
    if (p.id === CID) { p.connected = true; p.awayAt = 0; p.left = false; }
    else if (p.id === snap.hostId && leaving) { p.connected = false; p.awayAt = 0; p.left = true; }
    else { p.connected = false; p.awayAt = p.left ? 0 : now; }
  });
  if (!H.players.some(p => p.id === CID)) H.players.push({ id: CID, name: C.name, connected: true, bot: false });
  H.turnKey = null; H.fx = null;
}
async function becomeHost(snap, leaving) {
  const peer = await claimRoom(snap.code);
  if (!peer) return false;
  const old = C.conn, oldPeer = C.peer;
  C.conn = null; C.peer = null;
  try { old && old.close(); } catch (e) {}
  try { oldPeer && oldPeer.destroy(); } catch (e) {}
  restoreHost(snap, peer, leaving);
  C.isHost = true; C.code = snap.code; C.snap = null; C.reconnecting = false; C.closing = false;
  clearLast();
  if (!$('#game').classList.contains('active')) enterGame(C.code, false);
  afterChange();
  toast('👑 Yöneticilik sana geçti. Oda devam ediyor.');
  return true;
}

function hostBroadcast() {
  if (!H) return;
  queueSnap();
  for (const p of H.players) {
    if (p.bot) continue;
    if (p.id === H.me) { const v = viewFor(p.id); setTimeout(() => clientReceive({ t: 'state', s: v }), 0); }
    else if (H.conns[p.id] && H.conns[p.id].open) { try { H.conns[p.id].send({ t: 'state', s: viewFor(p.id) }); } catch (e) {} }
  }
}

/* =========================================================
   İSTEMCİ
   ========================================================= */
let C = { conn: null, peer: null, isHost: false, code: null, name: '', closing: false };
let S = null, lastSeq = -1, queue = Promise.resolve(), pending = 0, deadlineLocal = 0, curGame = null;

function send(msg) {
  if (C.isHost) { if (H) hostHandle(H.me, msg); }
  else if (C.conn && C.conn.open) C.conn.send(msg);
}
const act = a => send({ t: 'act', a });

function clientJoin(code, name) {
  return new Promise((resolve, reject) => {
    if (C.peer && (C.peer.destroyed || C.peer.disconnected)) { try { C.peer.destroy(); } catch (e) {} C.peer = null; }
    const peer = C.peer || new Peer();
    C.peer = peer;
    let done = false;
    const connect = () => {
      const conn = peer.connect(PEER_PREFIX + code, { reliable: true });
      C.conn = conn;
      const to = setTimeout(() => { if (!done) { done = true; reject(new Error('timeout')); } }, 12000);
      conn.on('open', () => conn.send({ t: 'hello', cid: CID, name }));
      conn.on('data', msg => {
        if (C.conn !== conn) return;
        C.lastMsg = Date.now();
        if (msg && msg.t === 'ping') { try { conn.send({ t: 'pong' }); } catch (e) {} return; }
        if (!done) { done = true; clearTimeout(to); resolve(); }
        clientReceive(msg);
      });
      conn.on('close', () => onConnLost(conn));
    };
    peer.off && peer.off('error');
    peer.on('error', err => { if (!done) { done = true; reject(err); } else console.warn(err); });
    if (peer.open) connect(); else peer.on('open', connect);
  });
}

// yöneticiden 12 sn ses gelmezse bağlantı kopmuş say ve yeniden bağlan / gerekirse yönetici ol
setInterval(() => {
  if (C.isHost || !C.code || C.closing || C.reconnecting || !C.conn || document.hidden) return;
  if (C.lastMsg && Date.now() - C.lastMsg > 15000) { const c = C.conn; try { c.close(); } catch (e) {} onConnLost(c); }
}, 3000);

async function onConnLost(conn) {
  if (C.closing || C.conn !== conn || C.reconnecting) return;
  rejoinLoop();
}

// Masaya geri dön: 10 dk boyunca dener. Yedek bendeyse ve yönetici yoksa yönetici olurum.
async function rejoinLoop(firstMsg) {
  if (C.reconnecting) return;
  C.reconnecting = true;
  toast(firstMsg || 'Bağlantı koptu, yeniden bağlanılıyor...');
  const start = Date.now();
  for (let i = 0; Date.now() - start < ROOM_KEEP_MS; i++) {
    await sleep(i ? Math.min(5000, 1500 + i * 400) : 600);
    while (document.hidden && !C.closing) await sleep(1000);       // arka plandayken bekle
    if (C.closing || C.isHost) { C.reconnecting = false; return; }
    const snap = C.snap && C.snap.succ === CID ? C.snap : null;
    if (snap && i >= 1 && await becomeHost(snap, false)) return;
    if (i > 2) { try { C.peer && C.peer.destroy(); } catch (e) {} C.peer = null; }
    try {
      await clientJoin(C.code, C.name);
      C.reconnecting = false; saveLast(); toast('Masaya geri döndün ✔');
      if (!$('#game').classList.contains('active')) enterGame(C.code, false);
      return;
    } catch (e) {}
    if (i % 6 === 5) toast('Masa bekleniyor... (yönetici geri dönerse ya da devredilirse girilecek)');
  }
  C.reconnecting = false;
  goHome('Odaya bağlantı kurulamadı. Oda kapanmış olabilir.');
}

function clientReceive(msg) {
  if (msg.t === 'state') {
    pending++;
    queue = queue.then(() => applyState(msg.s)).catch(e => console.error(e)).finally(() => pending--);
  } else if (msg.t === 'emoji') showEmoji(msg.pid, msg.e);
  else if (msg.t === 'team' && TEAM_MSGS[msg.game] && TEAM_MSGS[msg.game][msg.i]) showEmoji(msg.pid, TEAM_MSGS[msg.game][msg.i], true);
  else if (msg.t === 'snap') C.snap = msg.d;
  else if (msg.t === 'handover' && msg.d) { C.snap = msg.d; (async () => { for (let i = 0; i < 12 && !C.isHost; i++) { if (await becomeHost(msg.d, true)) return; await sleep(1500); } })(); }
  else if (msg.t === 'moved') { const c = C.conn; if (c) { setTimeout(() => { try { c.close(); } catch (e) {} if (C.conn === c) onConnLost(c); }, 200); } }
  else if (msg.t === 'fxStop') { if (window.SALON_fxStop) window.SALON_fxStop(); }
  else if (msg.t === 'closed') { clearLast(); goHome('Oda yönetici tarafından kapatıldı.'); }
  else if (msg.t === 'kicked') { clearLast(); goHome('Yönetici seni odadan çıkardı.'); }
  else if (msg.t === 'error') goHome(msg.msg);
}

function goHome(message) {
  C.closing = true;
  try { C.conn && C.conn.close(); } catch (e) {}
  try { C.peer && C.peer.destroy(); } catch (e) {}
  if (C.isHost && H) hostCloseRoom();
  C = { conn: null, peer: null, isHost: false, code: null, name: '', closing: false };
  S = null; lastSeq = -1; queue = Promise.resolve(); pending = 0; curGame = null;
  chatLog.length = 0; $('#chatLog').innerHTML = '';
  $('#gameArea').innerHTML = ''; $('#controls').innerHTML = '';
  ['#lobby', '#endOverlay', '#kingSlam', '#sharePanel'].forEach(s => $(s).classList.add('hidden'));
  $('#emojiPicker').classList.remove('open');
  closeScore();
  showScreen('home');
  $('#homeMsg').textContent = message || '';
  history.replaceState(null, '', location.pathname);
}

function showScreen(id) {
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === id));
  if (id === 'game' && !(history.state && history.state.room)) history.pushState({ room: 1 }, '');
}

/* ---------- API (oyun modüllerine verilen) ---------- */
const api = {
  get S() { return S; },
  act, send,
  name: (id, s = S) => { const p = s && s.players.find(x => x.id === id); return p ? p.name : '?'; },
  color: (id, s = S) => { const i = s ? s.players.findIndex(p => p.id === id) : 0; return U.COLORS[(i < 0 ? 0 : i) % U.COLORS.length]; },
  player: (id, s = S) => s && s.players.find(x => x.id === id),
  avatar(id, s = S, extra = '') {
    const p = api.player(id, s) || { name: '?' };
    const initial = p.bot ? '🤖' : esc((p.name || '?')[0].toUpperCase());
    return `<div class="avatar${p.bot ? ' bot' : ''}" style="background:${api.color(id, s)}">${initial}
      ${s && id === s.hostId ? '<span class="badge left" title="Yönetici">👑</span>' : ''}
      ${p && !p.connected && !p.bot ? '<span class="badge" title="Bağlantı yok">📴</span>' : ''}${extra}</div>`;
  },
  seatEl: pid => $(`.seat[data-pid="${pid}"]`),
  turnLeft: () => Math.max(0, deadlineLocal - Date.now()),
};
window.SALON = api;

/* ---------- DURUM UYGULAMA ---------- */
async function applyState(s) {
  const first = S === null || (S && S.gameId !== s.gameId) || (S && S.round !== s.round && s.phase === 'playing' && S.phase !== 'playing' && false);
  const events = s.events.filter(e => e.seq > lastSeq);
  const animate = !first && pending <= 2 && !document.hidden;
  const g = GAMES[s.gameId];
  const prev = S;
  updateLeaveLabel();
  updatePicker(s);
  if (s.phase !== 'lobby') $('#lobby').classList.add('hidden');
  if (s.phase === 'playing') $('#endOverlay').classList.add('hidden');
  if (g && g.client.animate && animate && s.game) {
    try { await g.client.animate(events, s, prev, api); } catch (e) { console.error(e); }
  }
  events.forEach(e => coreNotify(e, s));
  if (s.events.length) lastSeq = s.events[s.events.length - 1].seq;
  S = s;
  deadlineLocal = Date.now() + (s.turnLeft || 0);
  render();
  if (g && g.client.after && animate) g.client.after(events, s, api);
}

function coreNotify(e, s) {
  if (e.type === 'join' && e.pid !== s.me) toast('👋 ' + api.name(e.pid, s) + ' odaya katıldı');
  if (e.type === 'leave' && e.pid !== s.me) toast('🚪 ' + (e.name || api.name(e.pid, s)) + ' ayrıldı');
}

/* ---------- RENDER ---------- */
function render() {
  const s = S; if (!s) return;
  const g = GAMES[s.gameId];
  const isHost = s.me === s.hostId;
  $('#roomCode').textContent = s.offline ? 'ÇEVRİM DIŞI' : s.code;
  $('#copyLinkBtn').classList.toggle('hidden', !!s.offline);
  $('#gameTitle').textContent = g.meta.icon + ' ' + g.meta.title + (s.round ? ' · El #' + s.round : '');

  // oyun alanı
  if (curGame !== s.gameId) { $('#gameArea').innerHTML = ''; $('#controls').innerHTML = ''; curGame = s.gameId; $('#gameArea').dataset.game = s.gameId; }
  if (s.game) { g.client.render(s, api); highlightTurn(s); }
  else { $('#gameArea').innerHTML = `<div class="idle-table"><div class="felt"></div><div class="idle-text">${g.meta.icon}<br>${esc(g.meta.title)}</div></div>`; $('#controls').innerHTML = ''; }

  // sıra sana gelince telefon bir kez titresin
  const myTurnNow = s.phase === 'playing' && s.turn === s.me && !(s.prefs && s.prefs.autoplay);
  if (myTurnNow && !render._mine) { U.buzz([200]); U.sfx('turn'); flashTurn(); }
  render._mine = myTurnNow;
  renderBottom(s, g);
  renderScore(s, g);
  renderLobby(s, isHost);
  renderEnd(s, g, isHost);
}

// Sıra kimdeyse masa sarı yansın: sıra sendeyse bütün masa, değilse o oyuncunun tarafı
function highlightTurn(s) {
  const felt = $('#gameArea .table .felt'); if (!felt) return;
  const playing = s.phase === 'playing' && s.turn;
  felt.classList.toggle('turn-me', !!playing && s.turn === s.me);
  felt.classList.toggle('turn-other', !!playing && s.turn !== s.me);
  if (playing && s.turn !== s.me) {
    const seat = api.seatEl(s.turn), fr = felt.getBoundingClientRect();
    if (seat && fr.width) {
      const r = seat.getBoundingClientRect();
      felt.style.setProperty('--tx', Math.round((r.left + r.width / 2 - fr.left) / fr.width * 100) + '%');
      felt.style.setProperty('--ty', Math.round((r.top + r.height / 2 - fr.top) / fr.height * 100) + '%');
    }
  }
}

// Sıra sende: titreşim olmayan telefonlarda da fark edilsin diye ekran kısa parlar
function flashTurn() {
  const f = document.createElement('div'); f.className = 'turn-flash';
  f.innerHTML = '<span>🎯 Sıra sende!</span>';
  document.body.appendChild(f); setTimeout(() => f.remove(), 1300);
}
function updateSoundBtn() { const b = $('#soundBtn'); if (b) b.textContent = U.soundOn() ? '🔊' : '🔇'; }
$('#soundBtn').onclick = ev => { ev.stopPropagation(); localStorage.setItem('ms_sound', U.soundOn() ? '0' : '1'); updateSoundBtn(); if (U.soundOn()) U.sfx('card'); };
updateSoundBtn();

function renderBottom(s, g) {
  const me = s.players.find(p => p.id === s.me);
  const inGame = s.order.includes(s.me);
  // otomatik oyna (tüm oyunlar)
  $('#autoplayWrap').classList.toggle('hidden', !(s.phase === 'playing' && inGame));
  $('#autoplayToggle').checked = !!(s.prefs && s.prefs.autoplay);
  // sıra çubuğu
  const myTurn = s.phase === 'playing' && s.turn === s.me && !(s.prefs && s.prefs.autoplay);
  $('#turnBar').classList.toggle('hidden', !myTurn || !s.turnLeft);
  clearInterval(render._t);
  if (myTurn && s.turnLeft) {
    const total = g.meta.turnMs || 30000;
    const tick = () => {
      const left = api.turnLeft();
      $('#turnBar div').style.width = (left / total * 100) + '%';
      $('#turnBar').classList.toggle('urgent', left < 8000);
      if (!left) clearInterval(render._t);
    };
    tick(); render._t = setInterval(tick, 250);
  }
  // durum yazısı
  let st = '';
  if (s.phase === 'lobby') st = 'Oyuncular bekleniyor...';
  else if (s.phase === 'roundEnd') st = 'El bitti';
  else if (s.phase === 'playing') {
    if (!inGame) st = '👀 İzliyorsun – bir sonraki elde katılabilirsin';
    else if (g.client.status) st = g.client.status(s, api);
    else if (s.turn === s.me) st = '<b>Sıra sende!</b>';
    else if (s.turn) st = 'Sıra: <b>' + esc(api.name(s.turn)) + '</b>';
    if (s.prefs && s.prefs.autoplay && inGame) st = '🤖 Otomatik oynanıyor · ' + st;
  }
  $('#status').innerHTML = st;
}

// Eşli oyunda takımlar: koltuk 1-3 = A, 2-4 = B
function teamsOf(s, g) {
  if (!s.teams || !g.meta.teams) return null;
  const gt = s.game && s.game.team;
  const ids = gt ? Object.keys(gt) : (s.seats || []).filter(Boolean);
  if (ids.length !== 4) return null;
  const t = [[], []];
  ids.forEach(id => t[gt ? gt[id] : (s.seats.indexOf(id) % 2)].push(id));
  return t;
}
function scoreRows(s, g, gid) {
  const other = gid && gid !== s.gameId;
  const sc = (s.scores && s.scores[gid || s.gameId]) || {};
  const cols = g.meta.columns, k = cols[0].k, asc = g.meta.lowWins;
  const nameOf = id => { const p = s.players.find(x => x.id === id); return p ? p.name : (sc[id] && sc[id].name) || 'Ayrıldı'; };
  const teams = other ? null : teamsOf(s, g);
  let rows;
  if (teams && teams.every(t => t.every(id => sc[id]))) {
    // iki eş aynı puanı alır: takım puanı = eşlerin ortalaması
    rows = teams.map((t, i) => {
      const v = {}; cols.forEach(c => { if (c.type !== 'marks') v[c.k] = Math.round(t.reduce((a, id) => a + (+sc[id][c.k] || 0), 0) / t.length); });
      if (cols.some(c => c.k === 'pisti')) v.pisti = t.reduce((a, id) => a + (+sc[id].pisti || 0), 0);
      return { team: i, me: t.includes(s.me), label: (i ? '🔴 B takımı' : '🔵 A takımı') + ' <small>(' + t.map(id => esc(nameOf(id))).join(' & ') + ')</small>', v };
    });
  } else {
    const ids = Object.keys(sc).filter(id => s.players.some(p => p.id === id) || sc[id].rounds);
    rows = ids.map(id => { const p = s.players.find(x => x.id === id); return { id, me: id === s.me, label: esc(nameOf(id)) + (p && !p.connected && !p.bot ? ' 📴' : ''), v: sc[id] }; });
  }
  rows.sort((a, b) => asc ? (a.v[k] || 0) - (b.v[k] || 0) : (b.v[k] || 0) - (a.v[k] || 0));
  return { rows, cols, teams: !!(teams && rows.length && rows[0].team !== undefined) };
}

// Bu odada daha önce oynanan diğer oyunların skorları
function otherScoresHTML(s) {
  const ids = GAME_ORDER.filter(id => id !== s.gameId && s.scores && s.scores[id] && Object.values(s.scores[id]).some(v => v.rounds));
  return ids.map(id => {
    const g2 = GAMES[id], { rows, cols } = scoreRows(s, g2, id), k = cols[0];
    return `<div class="other-game"><h4>${g2.meta.icon} ${esc(g2.meta.title)} <small>(önceki oyun)</small></h4><table class="score-table"><tbody>` +
      rows.map((r, i) => `<tr class="${r.me ? 'me' : ''}"><td>${i + 1}</td><td class="nm">${r.label}</td><td><b>${r.v[k.k] ?? 0}</b> <small>${esc(k.label)}</small></td></tr>`).join('') + '</tbody></table></div>';
  }).join('');
}

function renderScore(s, g) {
  const { rows, cols, teams } = scoreRows(s, g);
  $('#scoreTitle').textContent = '🏆 ' + g.meta.title + (teams ? ' · Eşli' : '');
  $('#scoreHead').innerHTML = '<th>#</th><th>' + (teams ? 'Takım' : 'Oyuncu') + '</th>' + cols.map(c => `<th title="${esc(c.title || c.label)}">${esc(c.label)}</th>`).join('');
  $('#scoreBody').innerHTML = rows.length ? rows.map((r, i) => `<tr class="${r.me ? 'me' : ''}"><td>${i + 1}</td><td class="nm">${r.label}</td>` +
      cols.map(c => `<td class="${c.type === 'marks' ? 'marks' : ''}">${c.type === 'marks' ? esc(r.v[c.k] || '') : `<b>${r.v[c.k] ?? 0}</b>`}</td>`).join('') + '</tr>').join('')
    : `<tr><td colspan="${cols.length + 2}" class="empty">Henüz el oynanmadı</td></tr>`;
  $('#scoreNote').textContent = g.meta.scoreNote || '';
  $('#otherScores').innerHTML = otherScoresHTML(s);
}

function renderLobby(s, isHost) {
  const lobby = $('#lobby');
  if (s.phase !== 'lobby') { lobby.classList.add('hidden'); return; }
  lobby.classList.remove('hidden');
  const g = GAMES[s.gameId];
  $('#lobbyCodeRow').classList.toggle('hidden', !!s.offline);
  $('#lobbyCode').textContent = s.code;
  $('#gamePicker').innerHTML = GAME_ORDER.map(id => {
    const m = GAMES[id].meta;
    return `<button class="game-tile${id === s.gameId ? ' sel' : ''}" data-game="${id}" ${isHost ? '' : 'disabled'}>
      <span class="gt-icon">${m.icon}</span><span class="gt-name">${esc(m.title)}</span><span class="gt-sub">${m.min === m.max ? m.max : m.min + '-' + m.max} kişi</span></button>`;
  }).join('');
  $('#gameDesc').textContent = g.meta.desc;
  const list = s.players.filter(p => p.connected || p.bot || p.away);
  const m0 = g.meta;
  $('#seatPicker').classList.toggle('hidden', !m0.seats);
  if (m0.seats) {
    const pos = ['bottom', 'right', 'top', 'left'];
    $('#seatPicker').innerHTML = `<div class="sp-table"><div class="sp-felt">${s.teams ? '<span>Eşli: 1-3 🔵 · 2-4 🔴</span>' : '<span>Koltuğunu seç</span>'}</div>` +
      [0, 1, 2, 3].map(i => {
        const id = s.seats[i], p = id && s.players.find(x => x.id === id);
        const team = s.teams ? `<span class="team-dot t${i % 2}"></span>` : '';
        const inner = p
          ? `${api.avatar(id, s)}<span class="sp-name">${esc(p.name)}${id === s.me ? ' (sen)' : ''}</span>${(isHost || id === s.me) ? `<button class="sp-x" data-stand="${i}">✕</button>` : ''}`
          : `<button class="btn tiny" data-sit="${i}">Otur</button>${isHost ? `<button class="btn tiny" data-sitbot="${i}">🤖</button>` : ''}`;
        return `<div class="sp-seat sp-${pos[i]}">${team}<b class="sp-no">${i + 1}</b>${inner}</div>`;
      }).join('') + '</div>' +
      (m0.teams ? `<label class="toggle team-toggle ${isHost ? '' : 'disabled'}"><input type="checkbox" id="teamsToggle" ${s.teams ? 'checked' : ''} ${isHost ? '' : 'disabled'}><span class="slider"></span><span class="toggle-label">👥 Eşli (takımlı) oyna – karşılıklı oturanlar takım</span></label>` : '');
  }
  if (s.gameId === 'pisti') $('#seatPicker').insertAdjacentHTML('beforeend', `<label class="toggle team-toggle ${isHost ? '' : 'disabled'}"><input type="checkbox" id="musicToggle" ${s.music ? 'checked' : ''} ${isHost ? '' : 'disabled'}><span class="slider"></span><span class="toggle-label">🎵 Pişti olunca müzik çalsın</span></label>`);
  let go = $('#gameOpts');
  if (!go) { $('#seatPicker').insertAdjacentHTML('afterend', '<div id="gameOpts" class="game-opts"></div>'); go = $('#gameOpts'); }
  const ops = (m0.options || []).filter(op => !op.when || op.when(s.opts || {}));
  go.classList.toggle('hidden', !ops.length);
  go.innerHTML = ops.map(op => `<div class="opt-row"><span class="opt-label">${esc(op.label)}</span><div class="opt-choices">` +
    op.choices.map(c => `<button class="opt-btn${(s.opts || {})[op.k] === c[0] ? ' sel' : ''}" data-opt="${op.k}" data-v="${c[0]}" ${isHost ? '' : 'disabled'}>${esc(c[1])}</button>`).join('') + '</div></div>').join('');
  $('#lobbyList').innerHTML = list.map(p => `
    <li>${api.avatar(p.id, s)}<span class="nm">${esc(p.name)}${p.id === s.me ? ' (sen)' : ''}${p.away ? ' 📴 <small>(dönmesi bekleniyor)</small>' : ''}</span>
    ${p.id === s.hostId ? '<span class="role">👑 Yönetici</span>' : p.bot ? '<span class="role">Bot</span>' : ''}
    ${isHost && p.id !== s.me ? `<button class="kick" data-kick="${p.id}" title="Çıkar">✕</button>` : ''}</li>`).join('');
  const n = list.length, m = g.meta;
  let note = '';
  if (s.teams && m.teams && n < 4) note = `Eşli oyun 4 kişilik: eksik ${4 - n} koltuğa bot oturacak.`;
  else if (m.fill && n < m.fill) note = `Eksik ${m.fill - n} koltuğa otomatik bot oturacak.`;
  else if (n < m.min) note = `En az ${m.min} oyuncu gerekli. Bot ekleyebilirsin.`;
  else if (n > m.max) note = `En fazla ${m.max} kişi oynar; fazlası izler.`;
  const canStart = n >= m.min || ((m.fill || (s.teams && m.teams)) && n >= 1);
  $('#lobbyActions').innerHTML = isHost
    ? `<div class="row-btns"><button class="btn small" id="addBotBtn" ${n >= MAX_ROOM ? 'disabled' : ''}>🤖 Bot Ekle</button></div>
       <button class="btn primary big" id="startBtn" ${canStart ? '' : 'disabled'}>▶ ${esc(m.title)} Başlat</button>
       ${note ? `<p class="wait">${note}</p>` : ''}`
    : `<p class="wait">Yöneticinin oyunu başlatması bekleniyor...</p>${note ? `<p class="wait">${note}</p>` : ''}`;
}

function renderEnd(s, g, isHost) {
  const end = $('#endOverlay');
  if (s.phase !== 'roundEnd' || !s.summary) { end.classList.add('hidden'); return; }
  if (renderEnd._hold) return;               // özel animasyon (ör. papaz) bitene kadar bekle
  const wasHidden = end.classList.contains('hidden');
  if (wasHidden) end.dataset.shownAt = Date.now();
  end.classList.remove('hidden');
  const sm = s.summary;
  $('#endTitle').innerHTML = sm.titleFor ? (sm.titleFor[s.me] || sm.title) : sm.title;
  $('#endHero').innerHTML = sm.hero || '';
  {
    const { rows, cols, teams } = scoreRows(s, g);
    const k = cols[0];
    $('#endTotals').innerHTML = rows.length ? `<h4>📊 Genel skor${teams ? ' (eşli)' : ''} · ${s.round} el</h4><table class="score-table"><tbody>` +
      rows.map((r, i) => `<tr class="${r.me ? 'me' : ''}"><td>${i + 1}</td><td class="nm">${r.label}</td><td><b>${r.v[k.k] ?? 0}</b> <small>${esc(k.label)}</small></td>${cols[1] && cols[1].type !== 'marks' ? `<td>${r.v[cols[1].k] ?? 0} ${esc(cols[1].label)}</td>` : ''}</tr>`).join('') + '</tbody></table>' + otherScoresHTML(s) : '';
  }
  $('#endList').innerHTML = (sm.rows || []).map(r => `<li class="${r.cls || ''}${r.pid === s.me ? ' me' : ''}"><span>${r.label}</span><b>${r.value}</b></li>`).join('');
  $('#endActions').innerHTML = isHost
    ? `<button class="btn primary big" id="newRoundBtn">🔄 Yeni El</button>
       <button class="btn small" id="toLobbyBtn" style="margin-top:8px">🎲 Oyun Değiştir / Bot Ekle</button>
       <div class="switch-row"><span>Başka oyuna geç:</span>${GAME_ORDER.filter(id => id !== s.gameId).map(id => `<button class="btn small" data-switch="${id}">${GAMES[id].meta.icon} ${esc(GAMES[id].meta.title)}</button>`).join('')}</div>
       <div class="row-btns" style="margin-top:8px"><button class="btn small" id="endLeaveBtn">🚪 ${s.offline ? 'Oyundan Çık' : 'Masadan Çık'}</button>${s.offline ? '' : '<button class="btn small danger" id="endCloseBtn">✖ Odayı Kapat</button>'}</div>
       <p class="wait" style="margin-top:8px">${s.offline ? '' : 'Masadan çıkarsan yöneticilik sıradakine geçer. Skorlar oda açık kaldıkça saklanır.'}</p>`
    : `<p class="wait">Yöneticinin yeni eli başlatması bekleniyor...</p>
       <button class="btn small danger" id="endLeaveBtn" style="margin-top:8px">🚪 Masadan Çık</button>`;
  if (wasHidden && sm.winners && sm.winners.includes(s.me)) U.confetti({ left: innerWidth / 2 - 50, top: innerHeight / 3, width: 100, height: 10 }, 80);
}
window.SALON_holdEnd = v => { renderEnd._hold = v; if (!v) render(); };

/* ---------- EMOJİ SOHBET ---------- */
const chatLog = [];
function showEmoji(pid, e, team) {
  if (!S) return;
  const name = api.name(pid);
  chatLog.push({ name, e: team ? '👥 ' + esc(e) : e, me: pid === S.me });
  if (chatLog.length > 40) chatLog.shift();
  $('#chatLog').innerHTML = chatLog.map(m => `<div class="chat-line${m.me ? ' me' : ''}"><b>${esc(m.name)}</b><span>${m.e}</span></div>`).join('');
  $('#chatLog').scrollTop = 1e6;
  const overlayOpen = !$('#lobby').classList.contains('hidden') || !$('#endOverlay').classList.contains('hidden');
  const anchor = overlayOpen ? null : api.seatEl(pid);
  const narrow = innerWidth <= 820;
  const b = document.createElement('div');
  b.className = 'emoji-bubble' + (team ? ' team-bubble' : '');
  b.innerHTML = `<span class="eb-emoji">${team ? '👥 ' + esc(e) : e}</span>${anchor ? '' : `<span class="eb-name">${esc(name)}</span>`}`;
  if (anchor) {
    const av = anchor.querySelector('.avatar') || anchor;
    const r = av.getBoundingClientRect();
    b.style.left = Math.min(innerWidth - 44, Math.max(44, r.left + r.width / 2)) + 'px';
    if (r.top < 120) { b.classList.add('below'); b.style.top = (r.bottom + 8) + 'px'; }
    else b.style.top = (r.top - 8) + 'px';
  } else {
    b.classList.add('floating');
    b.style.left = (20 + Math.random() * 60) + '%';
    b.style.top = '70%';
  }
  document.body.appendChild(b);
  setTimeout(() => b.remove(), team ? 3600 : 2600);
  if ((narrow || team) && pid !== S.me) toast((team ? '👥 ' : '') + esc(name) + ': ' + (team ? esc(e) : e));
  if (pid !== S.me && !$('#emojiPicker').classList.contains('open')) {
    $('#emojiBtn').classList.add('ping'); setTimeout(() => $('#emojiBtn').classList.remove('ping'), 700);
  }
}

let pickerKey = '';
function updatePicker(s) {
  const g = s && s.game, list = s && TEAM_MSGS[s.gameId];
  const inTeam = !!(list && g && g.team && g.team[s.me] !== undefined && s.phase === 'playing');
  const key = inTeam ? s.gameId : '';
  if (key === pickerKey && $('#emojiPicker').innerHTML) return;
  pickerKey = key;
  $('#emojiPicker').innerHTML = (inTeam ? `<div class="team-msgs"><div class="tm-title">👥 Takım arkadaşına (yalnız o görür)</div>${list.map((t, i) => `<button class="tm-opt" data-tmsg="${i}">${esc(t)}</button>`).join('')}</div>` : '')
    + `<div class="emoji-grid">${EMOJIS.map(e => `<button class="emoji-opt" data-emoji="${e}">${e}</button>`).join('')}</div>`;
  $('#emojiBtn').classList.toggle('team-on', inTeam);
}
updatePicker(null);
$('#emojiBtn').onclick = ev => { ev.stopPropagation(); $('#emojiPicker').classList.toggle('open'); };
$('#emojiPicker').addEventListener('click', ev => {
  const tm = ev.target.closest('[data-tmsg]');
  if (tm) { ev.stopPropagation(); send({ t: 'team', i: +tm.dataset.tmsg }); $('#emojiPicker').classList.remove('open'); return; }
  const b = ev.target.closest('[data-emoji]'); if (!b) return;
  ev.stopPropagation();
  send({ t: 'emoji', e: b.dataset.emoji });
  if (innerWidth <= 820) $('#emojiPicker').classList.remove('open');
});

/* ---------- SKOR PANELİ (mobilde boşluğa basınca kapanır) ---------- */
function closeScore() { $('#scorePanel').classList.remove('open'); $('#scoreBackdrop').classList.remove('show'); }
$('#scoreToggle').onclick = ev => {
  ev.stopPropagation();
  const open = !$('#scorePanel').classList.contains('open');
  $('#scorePanel').classList.toggle('open', open);
  $('#scoreBackdrop').classList.toggle('show', open);
};
$('#scoreBackdrop').onclick = closeScore;
$('#scoreClose').onclick = closeScore;

document.addEventListener('click', ev => {
  if (!ev.target.closest('#emojiPicker') && !ev.target.closest('#emojiBtn')) $('#emojiPicker').classList.remove('open');
  if (!ev.target.closest('#sharePanel .panel') && !ev.target.closest('.share-trigger')) $('#sharePanel').classList.add('hidden');
});

/* ---------- DAVET / PAYLAŞ ---------- */
function inviteLink() { return location.origin + location.pathname + '?oda=' + (S ? S.code : C.code); }
/* ---------- QR ---------- */
function showQr() {
  const code = S ? S.code : C.code;
  $('#qrBox').innerHTML = window.QR ? QR.svg(inviteLink(), 240) : '';
  $('#qrCode').textContent = code;
  $('#qrPanel').classList.remove('hidden');
}
$('#lobbyQr').onclick = ev => { ev.stopPropagation(); showQr(); };
$('#topQrBtn').onclick = ev => { ev.stopPropagation(); showQr(); };
$('#qrClose').onclick = () => $('#qrPanel').classList.add('hidden');
$('#qrPanel').addEventListener('click', e => { if (e.target.id === 'qrPanel') $('#qrPanel').classList.add('hidden'); });

let scanStream = null, scanOn = false;
function stopScan() {
  scanOn = false;
  if (scanStream) { scanStream.getTracks().forEach(t => t.stop()); scanStream = null; }
  $('#scanPanel').classList.add('hidden');
}
async function startScan() {
  if (!getName()) return;
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices) {
    $('#homeMsg').textContent = 'Bu cihazda uygulama içinden QR okunamıyor. Telefonunun kamerasını QR koda tut, açılan bağlantıyla direkt odaya girersin.';
    return;
  }
  $('#scanPanel').classList.remove('hidden'); $('#scanMsg').textContent = 'Kamerayı odanın QR koduna tut.';
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
  } catch (e) { $('#scanMsg').textContent = 'Kameraya izin verilmedi. Telefonunun kamerasıyla da okutabilirsin.'; return; }
  const v = $('#scanVideo'); v.srcObject = scanStream; await v.play().catch(() => {});
  const det = new BarcodeDetector({ formats: ['qr_code'] });
  scanOn = true;
  while (scanOn) {
    try {
      const codes = await det.detect(v);
      const raw = codes[0] && codes[0].rawValue;
      if (raw) {
        let code = null;
        try { code = new URL(raw).searchParams.get('oda'); } catch (e) { if (/^[A-Z0-9]{4,6}$/i.test(raw)) code = raw; }
        if (code) { stopScan(); $('#codeInput').value = code.toUpperCase(); $('#joinBtn').click(); return; }
        $('#scanMsg').textContent = 'Bu bir oda QR kodu değil.';
      }
    } catch (e) {}
    await sleep(250);
  }
}
$('#scanBtn').onclick = startScan;
$('#scanClose').onclick = stopScan;

async function shareInvite() {
  const link = inviteLink();
  const text = `${APP_NAME}'na gel, birlikte oynayalım! 🃏 Oda kodu: ${S ? S.code : C.code}`;
  if (isApk() && window.AndroidBridge.share) { window.AndroidBridge.share(text + '\n' + link); return; }
  if (navigator.share) {
    try { await navigator.share({ title: APP_NAME, text, url: link }); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  // Yerleşik paylaşım menüsü yoksa kendi menümüz
  const enc = encodeURIComponent(text + ' ' + link);
  $('#shareLinks').innerHTML = `
    <a class="share-opt wa" href="https://wa.me/?text=${enc}" target="_blank" rel="noopener">🟢 WhatsApp</a>
    <a class="share-opt tg" href="https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}" target="_blank" rel="noopener">✈️ Telegram</a>
    <a class="share-opt sms" href="sms:?&body=${enc}">💬 SMS</a>
    <a class="share-opt mail" href="mailto:?subject=${encodeURIComponent(APP_NAME)}&body=${enc}">✉️ E-posta</a>
    <button class="share-opt copy" id="shareCopy">📋 Bağlantıyı kopyala</button>`;
  $('#shareUrl').textContent = link;
  $('#sharePanel').classList.remove('hidden');
  $('#shareCopy').onclick = async () => {
    try { await navigator.clipboard.writeText(link); toast('🔗 Bağlantı kopyalandı'); } catch (e) { prompt('Davet bağlantısı:', link); }
    $('#sharePanel').classList.add('hidden');
  };
}

/* ---------- ARAYÜZ ---------- */
function getName() {
  const n = $('#nameInput').value.trim();
  if (!n) { $('#homeMsg').textContent = 'Lütfen adını yaz.'; $('#nameInput').focus(); return null; }
  localStorage.setItem('ms_name', n);
  return n;
}

function enterGame(code, offline) {
  C.code = code;
  showScreen('game');
  if (!offline) history.replaceState(null, '', location.pathname + '?oda=' + code);
}
function setBusy(b) { ['#createBtn', '#joinBtn', '#offlineBtn'].forEach(s => $(s).disabled = b); }

function startOffline(name, reason) {
  newHost('OFFLINE', null, name, true);
  // Çevrim dışı: hazır olsun diye 2 bot
  hostHandle(CID, { t: 'addBot' }); hostHandle(CID, { t: 'addBot' });
  C.isHost = true; C.name = name; C.closing = false;
  enterGame('OFFLINE', true);
  if (reason) toast(reason);
  afterChange();
}

$('#createBtn').onclick = async () => {
  const name = getName(); if (!name) return;
  if (typeof Peer === 'undefined' || !navigator.onLine) { startOffline(name, 'İnternet yok: çevrim dışı oda açıldı (botlarla)'); return; }
  setBusy(true); $('#homeMsg').textContent = 'Oda kuruluyor...';
  try {
    const code = await hostCreate(name);
    C.isHost = true; C.name = name; C.closing = false;
    $('#homeMsg').textContent = '';
    enterGame(code, false);
    afterChange();
  } catch (e) {
    console.error(e);
    $('#homeMsg').textContent = '';
    startOffline(name, 'Sunucuya bağlanılamadı: çevrim dışı oda açıldı (botlarla)');
  }
  setBusy(false);
};

$('#offlineBtn').onclick = () => { const name = getName(); if (name) startOffline(name); };

$('#joinBtn').onclick = async () => {
  const name = getName(); if (!name) return;
  const code = $('#codeInput').value.trim().toUpperCase();
  if (code.length < 4) { $('#homeMsg').textContent = 'Geçerli bir oda kodu gir.'; return; }
  if (typeof Peer === 'undefined') { $('#homeMsg').textContent = 'Bağlantı kurulamadı. İnternetini kontrol et.'; return; }
  setBusy(true); $('#homeMsg').textContent = 'Odaya bağlanılıyor...';
  C.closing = false; C.name = name; C.code = code; C.isHost = false;
  useCidFor(code);
  try {
    await clientJoin(code, name);
    saveLast();
    $('#homeMsg').textContent = '';
    enterGame(code, false);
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
$('#copyLinkBtn').onclick = ev => { ev.stopPropagation(); shareInvite(); };
$('#lobbyShare').onclick = ev => { ev.stopPropagation(); shareInvite(); };
$('#shareCancel').onclick = () => $('#sharePanel').classList.add('hidden');

function leaveRoom() {
  if (C.isHost && H && H.offline) { send({ t: 'close' }); goHome(''); return; }
  if (C.isHost) {
    const succ = successorId();
    if (succ) {
      if (!confirm(`Masadan çıkarsan yöneticilik ${hp(succ).name} adlı oyuncuya geçer, oyun devam eder. Çıkılsın mı?`)) return;
      handOver(succ);
      return;
    }
    if (!confirm('Odada başka oyuncu yok. Çıkarsan oda kapanır. Kapatılsın mı?')) return;
    send({ t: 'close' });
    goHome('Odayı kapattın.');
  } else {
    if (!confirm('Odadan çıkmak istiyor musun?')) return;
    send({ t: 'bye' }); clearLast();
    setTimeout(() => goHome(''), 150);
  }
}
function handOver(succ) {
  const snap = snapshot(); snap.succ = succ;
  try { H.conns[succ].send({ t: 'handover', d: snap }); } catch (e) {}
  for (const id in H.conns) if (id !== succ) { try { H.conns[id].send({ t: 'moved' }); } catch (e) {} }
  const peer = H.peer;
  stopTimers(); clearTimeout(H.snapTimer); H = null;
  localStorage.removeItem('ms_host');
  killPeer(peer, 500);
  C.isHost = false;
  goHome('Yöneticiliği devrettin, masadan çıktın.');
}
function closeRoomForAll() {
  if (!confirm('Oda herkes için kapanacak. Emin misin?')) return;
  send({ t: 'close' }); localStorage.removeItem('ms_host');
  goHome('Odayı kapattın.');
}
$('#leaveBtn').onclick = leaveRoom;
function updateLeaveLabel() {
  const b = $('#leaveBtn'); if (!b) return;
  b.textContent = C.isHost && H && H.offline ? '🚪 Çık' : '🚪 Masadan Çık';
}
// El sonu penceresi açılır açılmaz gelen (sürükle-bırakın) tıklaması bir düğmeye basmasın
$('#endOverlay').addEventListener('click', e => { if (Date.now() - (+$('#endOverlay').dataset.shownAt || 0) < 700) { e.stopPropagation(); e.preventDefault(); } }, true);
$('#lobbyBack').onclick = leaveRoom;
// Telefonun geri tuşu: odadayken ana sayfaya dönmek yerine çıkışı sor
window.addEventListener('popstate', () => {
  if ($('#game').classList.contains('active')) {
    history.pushState({ room: 1 }, '');
    if (!$('#sharePanel').classList.contains('hidden')) { $('#sharePanel').classList.add('hidden'); return; }
    leaveRoom();
  }
});

document.addEventListener('change', e => {
  if (e.target.id === 'teamsToggle') send({ t: 'teams', on: e.target.checked });
  if (e.target.id === 'musicToggle') send({ t: 'music', on: e.target.checked });
});
$('#autoplayToggle').onchange = e => send({ t: 'pref', k: 'autoplay', v: e.target.checked });

document.addEventListener('click', e => {
  const ob = e.target.closest('[data-opt]');
  if (ob && !ob.disabled) send({ t: 'opt', k: ob.dataset.opt, v: ob.dataset.v });
  const t = e.target;
  if (t.closest('#startBtn')) send({ t: 'start' });
  else if (t.closest('#newRoundBtn')) send({ t: 'start' });
  else if (t.closest('#toLobbyBtn')) send({ t: 'lobby' });
  else if (t.closest('#endLeaveBtn')) leaveRoom();
  else if (t.closest('#endCloseBtn')) closeRoomForAll();
  else if (t.closest('[data-switch]')) send({ t: 'switchGame', game: t.closest('[data-switch]').dataset.switch });
  else if (t.closest('#addBotBtn')) send({ t: 'addBot' });
  else if (t.closest('[data-kick]')) send({ t: 'kick', pid: t.closest('[data-kick]').dataset.kick });
  else if (t.closest('[data-sit]')) send({ t: 'sit', idx: +t.closest('[data-sit]').dataset.sit });
  else if (t.closest('[data-sitbot]')) send({ t: 'sitBot', idx: +t.closest('[data-sitbot]').dataset.sitbot });
  else if (t.closest('[data-stand]')) send({ t: 'stand', idx: +t.closest('[data-stand]').dataset.stand });
  else if (t.closest('#gamePicker .game-tile[data-game]') && !t.closest('.game-tile').disabled) send({ t: 'setGame', game: t.closest('.game-tile').dataset.game });
});

window.addEventListener('resize', () => { if (S) render(); });
window.addEventListener('beforeunload', e => { if (C.isHost && H && !H.offline) { e.preventDefault(); e.returnValue = ''; } });
// Not: sayfa kapanınca oda kapanmaz; 10 dk içinde yönetici döner ya da yöneticilik sıradakine geçer

/* ---------- Android uygulaması / PWA ---------- */
const APK_URL = 'https://github.com/teamofavci-boop/michaelin-salonu/releases/latest/download/michaelin-salonu.apk';
// Kurulu Android uygulaması eskiyse güncelleme öner (oyun kodu zaten her açılışta güncel gelir)
const APK_LATEST = 5;
if (isApk()) {
  let v = 1; try { v = window.AndroidBridge.version ? +window.AndroidBridge.version() : 1; } catch (e) {}
  if (v < APK_LATEST) {
    const b = document.createElement('a');
    b.className = 'update-banner'; b.href = APK_URL; b.target = '_blank';
    b.innerHTML = '⬆️ Uygulamanın yeni sürümü var — <b>dokun, indir ve kur</b>';
    document.body.appendChild(b);
    b.addEventListener('click', () => setTimeout(() => b.remove(), 500));
  }
}
if (isAndroid && !isApk()) {
  $('#apkBtn').classList.remove('hidden');
  $('#apkBtn').href = APK_URL;
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Başlangıç
$('#nameInput').value = localStorage.getItem('ms_name') || localStorage.getItem('pk_name') || '';
const qCode = new URLSearchParams(location.search).get('oda');
const last = getLast();
let hostSave = null;
try { hostSave = JSON.parse(localStorage.getItem('ms_host') || 'null'); } catch (e) {}
if (hostSave && (!hostSave.snap || Date.now() - hostSave.snap.t > ROOM_KEEP_MS)) { hostSave = null; localStorage.removeItem('ms_host'); }
if (hostSave && (!qCode || qCode.toUpperCase() === hostSave.snap.code)) {
  // yöneticiydin: odayı geri al; başkası yönetici olduysa oyuncu olarak dön
  CID = hostSave.cid; sessionStorage.setItem('ms_cid', CID);
  C.name = hostSave.name || $('#nameInput').value || 'Oyuncu'; C.code = hostSave.snap.code; C.isHost = false; C.closing = false;
  $('#homeMsg').classList.add('ok'); $('#homeMsg').textContent = 'Odana geri dönülüyor...';
  C.snap = Object.assign({}, hostSave.snap, { succ: CID });
  (async () => {
    if (await becomeHost(C.snap, false)) { enterGame(C.code, false); return; }
    rejoinLoop('Odana geri dönülüyor...');
  })();
} else if (last && (!qCode || qCode.toUpperCase() === last.code)) {
  // az önce oynadığın masaya otomatik dön (gerekirse 10 dk boyunca dener)
  $('#codeInput').value = last.code;
  if (!$('#nameInput').value) $('#nameInput').value = last.name || '';
  $('#homeMsg').classList.add('ok'); $('#homeMsg').textContent = 'Masana geri dönülüyor...';
  useCidFor(last.code);
  C.name = last.name || $('#nameInput').value; C.code = last.code; C.isHost = false; C.closing = false;
  rejoinLoop('Masana geri dönülüyor...');
} else if (qCode) {
  $('#codeInput').value = qCode.toUpperCase(); $('#homeMsg').classList.add('ok');
  if ($('#nameInput').value.trim()) { $('#homeMsg').textContent = 'Davet edildin! Odaya giriliyor...'; setTimeout(() => $('#joinBtn').click(), 300); }
  else $('#homeMsg').textContent = 'Davet edildin! Adını yazıp "Katıl"a bas.';
}

window.__ms = { get H() { return H; }, get S() { return S; }, get C() { return C; } };
})();
