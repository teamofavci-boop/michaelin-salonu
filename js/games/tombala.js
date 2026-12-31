/* ===================== YILBAŞI TOMBALASI ===================== */
(() => {
'use strict';
const { $, $$, esc, shuffle } = U;

// Her kart tek: adı, simgesi, rengi
const CARDS = [
  ['Çam Ağacı', '🎄', '#1f8a4c'], ['Noel Baba', '🎅', '#c62828'], ['Kardan Adam', '⛄', '#3d7fc1'],
  ['Ren Geyiği', '🦌', '#8d5a2b'], ['Hediye', '🎁', '#8e24aa'], ['Yıldız', '⭐', '#d4a017'],
  ['Çan', '🔔', '#e0711b'], ['Kar Tanesi', '❄️', '#2a9db5'], ['Havai Fişek', '🎆', '#b0306e'],
  ['Şeker', '🍬', '#d14b7a'], ['Mum', '🕯️', '#7a6a1f'], ['Çorap', '🧦', '#5c6bc0'],
];
const PRIZES = [
  { name: '1. Çinko', short: 'ÇİNKO!', pts: 10, rows: 1 },
  { name: '2. Çinko', short: '2. ÇİNKO!', pts: 20, rows: 2 },
  { name: 'Tombala', short: 'TOMBALA!', pts: 50, rows: 3 },
];
const PICK_MS = 45000, CLAIM_MS = 1600;

/* ---------- Kart üretimi: 3 satır × 9 sütun, her satırda 5 sayı ---------- */
function genCard() {
  for (;;) {
    const cnt = Array(9).fill(1);
    let extra = 6;
    while (extra) { const j = Math.random() * 9 | 0; if (cnt[j] < 3) { cnt[j]++; extra--; } }
    const rowsLeft = [5, 5, 5], grid = [[], [], []];
    const cols = shuffle([...Array(9).keys()]).sort((a, b) => cnt[b] - cnt[a]);
    let ok = true;
    for (const j of cols) {
      const rs = shuffle([0, 1, 2]).sort((a, b) => rowsLeft[b] - rowsLeft[a]).slice(0, cnt[j]);
      if (rs.some(r => rowsLeft[r] <= 0)) { ok = false; break; }
      rs.forEach(r => { rowsLeft[r]--; grid[r][j] = 1; });
    }
    if (!ok || rowsLeft.some(x => x)) continue;
    const rows = [[], [], []].map(() => Array(9).fill(0));
    for (let j = 0; j < 9; j++) {
      const lo = j === 0 ? 1 : j * 10, hi = j === 8 ? 90 : j * 10 + 9;
      const range = []; for (let n = lo; n <= hi; n++) range.push(n);
      const nums = shuffle(range).slice(0, cnt[j]).sort((a, b) => a - b);
      let k = 0;
      for (let r = 0; r < 3; r++) if (grid[r][j]) rows[r][j] = nums[k++];
    }
    return rows;
  }
}

/* ---------- HOST ---------- */
const isAuto = (ctx, id) => { const p = ctx.players.find(x => x.id === id); return !p || p.bot || !p.connected || ctx.prefs(id).autoplay; };
const nums = card => card.flat().filter(Boolean);

function start(ctx, order) {
  const o = ctx.opts();
  const used = new Set();
  const pool = CARDS.map((c, i) => {
    let rows, key;
    do { rows = genCard(); key = nums(rows).join(','); } while (used.has(key));
    used.add(key);
    return { id: i, rows };
  });
  const G = {
    order, pool, owner: {}, card: {}, marks: {}, drawn: [], bag: shuffle([...Array(90)].map((_, i) => i + 1)),
    mode: o.draw, speed: +o.speed || 6, stage: 0, prizes: [[], [], []], shareable: null,
    phase: o.cards === 'choose' ? 'pick' : 'play', pickUntil: Date.now() + PICK_MS, sub: 'draw', nextMs: 2500, bonus: 0,
    paused: false, step: 0, over: false,
  };
  order.forEach(id => { G.marks[id] = []; });
  if (G.phase === 'play') dealRest(ctx, G);
  return G;
}

// kartı olmayanlara kalan kartlardan rastgele
function dealRest(ctx, G) {
  const free = shuffle(G.pool.map(c => c.id).filter(id => G.owner[id] === undefined));
  G.order.forEach(pid => { if (G.card[pid] === undefined) { const c = free.shift(); G.card[pid] = c; G.owner[c] = pid; } });
  G.phase = 'play'; G.sub = 'draw'; G.nextMs = 2500; G.step++;
  ctx.ev({ type: 'begin', mode: G.mode });
}

const cardOf = (G, pid) => G.pool[G.card[pid]];

function autoMark(ctx, G, n) {
  G.order.forEach(id => {
    if (G.card[id] === undefined || !isAuto(ctx, id)) return;
    if (nums(cardOf(G, id).rows).includes(n) && !G.marks[id].includes(n)) G.marks[id].push(n);
  });
}

function fullRows(G, pid) {
  if (G.card[pid] === undefined) return 0;
  const mk = new Set(G.marks[pid]), dr = new Set(G.drawn);
  return cardOf(G, pid).rows.filter(r => r.every(n => !n || (mk.has(n) && (G.mode === 'manual' || dr.has(n))))).length;
}

function claim(ctx, G, pid, silent) {
  if (G.over || G.phase !== 'play') return false;
  const rows = fullRows(G, pid);
  const sh = G.shareable;
  // aynı sayıda tutturan başkası da ödülü paylaşır
  if (sh && sh.at === G.drawn.length && rows >= PRIZES[sh.stage].rows && !G.prizes[sh.stage].includes(pid)) {
    G.prizes[sh.stage].push(pid);
    ctx.ev({ type: 'prize', stage: sh.stage, pid, shared: true });
    if (sh.stage === 2) finish(ctx, G);
    return true;
  }
  if (G.stage < 3 && rows >= PRIZES[G.stage].rows) {
    const st = G.stage;
    G.prizes[st].push(pid); G.shareable = { stage: st, at: G.drawn.length }; G.stage++;
    G.bonus += 2600;                                     // kutlama için çekiliş biraz beklesin
    ctx.ev({ type: 'prize', stage: st, pid });
    if (st === 2) finish(ctx, G);
    return true;
  }
  if (!silent) ctx.ev({ type: 'bad', pid, stage: G.stage });
  return false;
}

function botClaims(ctx, G) {
  for (const id of G.order) {
    if (G.over) return;
    if (!isAuto(ctx, id)) continue;
    let guard = 3;
    while (guard-- && !G.over && claim(ctx, G, id, true)) {}
  }
}

function drawNumber(ctx, G, n) {
  if (G.drawn.includes(n)) return false;
  G.drawn.push(n);
  G.bag = G.bag.filter(x => x !== n);
  autoMark(ctx, G, n);
  G.sub = 'claim'; G.nextMs = CLAIM_MS; G.step++;
  ctx.ev({ type: 'draw', n, k: G.drawn.length });
  return true;
}

function finish(ctx, G) {
  G.over = true;
  const deltas = {}, pts = {};
  G.order.forEach(id => { pts[id] = 0; deltas[id] = { points: 0, wins: 0, cinko: 0 }; });
  G.prizes.forEach((list, st) => list.forEach(id => {
    pts[id] += PRIZES[st].pts; deltas[id].points += PRIZES[st].pts;
    if (st === 2) deltas[id].wins++; else deltas[id].cinko++;
  }));
  const winners = G.prizes[2].slice();
  const rows = G.order.slice().sort((a, b) => pts[b] - pts[a]).map((id, i) => ({
    pid: id, cls: winners.includes(id) ? 'win' : '',
    label: `${winners.includes(id) ? '🏆' : (i + 1) + '.'} ${esc(ctx.name(id))} <small>${CARDS[G.card[id]] ? CARDS[G.card[id]][1] + ' ' + CARDS[G.card[id]][0] : ''}${G.prizes.map((l, st) => l.includes(id) ? ' · ' + PRIZES[st].name : '').join('')}</small>`,
    value: '+' + pts[id],
  }));
  const titleFor = {}; winners.forEach(w => titleFor[w] = '🎉 TOMBALA! Yeni yılın şanslısı sensin!');
  ctx.end({
    deltas, rows, winners, titleFor,
    title: winners.length ? `🎄 Tombala: ${winners.map(w => esc(ctx.name(w))).join(', ')}!` : '🎄 Torba boşaldı, tombala çıkmadı',
    hero: `<div class="end-emoji">🎄🎉</div><div class="tb-end-sub">Mutlu yıllar! ${G.drawn.length} sayı çekildi</div>`,
  });
}

function action(ctx, G, pid, a) {
  const isHost = pid === ctx.hostId;
  if (a.type === 'pick') {
    if (G.phase !== 'pick' || !G.order.includes(pid)) return false;
    const c = a.card | 0;
    if (!G.pool[c] || (G.owner[c] !== undefined && G.owner[c] !== pid)) return false;
    if (G.card[pid] !== undefined) delete G.owner[G.card[pid]];
    G.card[pid] = c; G.owner[c] = pid;
    // bütün insanlar seçtiyse kısa süre sonra başla
    const humans = G.order.filter(id => !ctx.isBot(id));
    if (humans.every(id => G.card[id] !== undefined)) { G.pickUntil = Math.min(G.pickUntil, Date.now() + 2500); G.step++; }
    return true;
  }
  if (a.type === 'random' && G.phase === 'pick') {
    const free = G.pool.filter(c => G.owner[c.id] === undefined);
    if (!free.length) return false;
    return action(ctx, G, pid, { type: 'pick', card: free[Math.random() * free.length | 0].id });
  }
  if (a.type === 'go' && isHost && G.phase === 'pick') { G.pickUntil = Date.now(); G.step++; return true; }
  if (G.phase !== 'play' || G.over) return false;
  if (a.type === 'mark') {
    const n = a.n | 0;
    if (G.card[pid] === undefined || !nums(cardOf(G, pid).rows).includes(n)) return false;
    const m = G.marks[pid], i = m.indexOf(n);
    if (i >= 0) { m.splice(i, 1); return true; }
    if (G.mode === 'auto' && !G.drawn.includes(n)) return false;
    m.push(n); return true;
  }
  if (a.type === 'claim') return claim(ctx, G, pid), true;
  if (a.type === 'pause' && isHost && G.mode === 'auto') { G.paused = !G.paused; G.step++; ctx.ev({ type: 'pause', on: G.paused }); return true; }
  if (a.type === 'call' && isHost && G.mode === 'manual') return drawNumber(ctx, G, a.n | 0);
  if (a.type === 'undo' && isHost && G.mode === 'manual' && G.drawn.length) {
    const n = G.drawn.pop(); G.bag.push(n);
    G.order.forEach(id => { if (isAuto(ctx, id)) G.marks[id] = G.marks[id].filter(x => x !== n); });
    G.step++; ctx.ev({ type: 'undo', n }); return true;
  }
  if (a.type === 'finish' && isHost) { finish(ctx, G); return true; }
  return false;
}

// "__tick": kart seçimi süresi, çekiliş ve botların çinko demesi
function bot(ctx, G) {
  if (G.over) return;
  if (G.phase === 'pick') return dealRest(ctx, G);
  if (G.sub === 'claim') {
    botClaims(ctx, G);
    if (G.over) return;
    G.sub = 'draw'; G.nextMs = Math.max(800, G.speed * 1000 - CLAIM_MS) + G.bonus; G.bonus = 0; G.step++;
    if (G.mode === 'auto' && !G.bag.length) finish(ctx, G);
    return;
  }
  if (G.mode === 'auto' && !G.paused && G.bag.length) drawNumber(ctx, G, G.bag[0]);
}

function turn(G) {
  if (G.over) return null;
  if (G.phase === 'pick' || G.sub === 'claim') return '__tick';
  if (G.mode === 'manual' || G.paused) return null;
  return '__tick';
}
function tickMs(G) {
  if (G.phase === 'pick') return Math.max(0, G.pickUntil - Date.now());
  return G.nextMs;
}

function onPref(ctx, G, pid, k, v) {
  if (k !== 'autoplay' || !v || G.card[pid] === undefined) return;
  const own = nums(cardOf(G, pid).rows);
  G.drawn.forEach(n => { if (own.includes(n) && !G.marks[pid].includes(n)) G.marks[pid].push(n); });
}

function view(ctx, G, pid) {
  const left = {};
  G.order.forEach(id => {
    if (G.card[id] === undefined) return;
    const own = nums(cardOf(G, id).rows);
    left[id] = G.mode === 'auto' ? own.filter(n => !G.drawn.includes(n)).length : own.filter(n => !G.marks[id].includes(n)).length;
  });
  return {
    phase: G.phase, mode: G.mode, speed: G.speed, paused: G.paused, stage: G.stage, prizes: G.prizes,
    drawn: G.drawn, pickLeft: G.phase === 'pick' ? Math.max(0, G.pickUntil - Date.now()) : 0,
    pool: G.phase === 'pick' ? G.pool.map(c => ({ id: c.id, rows: c.rows, owner: G.owner[c.id] ?? null })) : null,
    myCard: G.card[pid] !== undefined ? { id: G.card[pid], rows: cardOf(G, pid).rows } : null,
    marks: G.marks[pid] || [], cardOf: G.card, left, inGame: G.order.includes(pid),
  };
}

/* ---------- İSTEMCİ ---------- */
const ONES = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
const TENS = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
const say = n => (TENS[n / 10 | 0] + ' ' + ONES[n % 10]).trim();
const speak = text => U.say(text);
const voiceBtn = () => `<button class="btn small tb-voice${U.voiceOn() ? ' on' : ''}" data-voice="1">${U.voiceOn() ? '🗣️ Sesli okuma: Açık' : '🔇 Sesli okuma: Kapalı'}</button>`;

function cardGrid(rows, opts = {}) {
  const mk = new Set(opts.marks || []), dr = new Set(opts.drawn || []);
  return `<div class="tb-grid">${rows.map(r => `<div class="tb-row">${r.map(n => {
    if (!n) return '<div class="tb-cell empty"></div>';
    const cls = ['tb-cell'];
    if (mk.has(n)) cls.push('marked');
    else if (opts.hint && dr.has(n)) cls.push('hint');
    return `<div class="${cls.join(' ')}" data-n="${n}"><span>${n}</span></div>`;
  }).join('')}</div>`).join('')}</div>`;
}
const cardHead = id => { const c = CARDS[id]; return `<div class="tb-card-head" style="--cc:${c[2]}"><span>${c[1]}</span> ${esc(c[0])}</div>`; };

function skeleton() {
  if ($('#gameArea .tb')) return;
  $('#gameArea').innerHTML = `<div class="tb newyear">
    <div class="snow" aria-hidden="true">${Array.from({ length: 26 }, (_, i) => `<i style="left:${(i * 37) % 100}%;animation-delay:-${(i * 1.7) % 9}s;animation-duration:${7 + (i % 5)}s;font-size:${10 + (i % 4) * 4}px">❄</i>`).join('')}</div>
    <div class="tb-banner">🎄 Yılbaşı Tombalası <b>2027</b> 🎆</div>
    <div id="tbBody"></div>
  </div>`;
  $('#controls').innerHTML = '';
  if (skeleton.bound) return;                    // #gameArea kalıcı: dinleyici bir kez eklenir
  skeleton.bound = true;
  $('#gameArea').addEventListener('click', e => {
    const s = SALON.S; if (!s || !s.game || s.gameId !== 'tombala') return;
    const g = s.game;
    if (e.target.closest('[data-voice]')) {
      localStorage.setItem('ms_voice', U.voiceOn() ? '0' : '1');
      e.target.closest('[data-voice]').outerHTML = voiceBtn();
      if (U.voiceOn()) { const l = g.drawn[g.drawn.length - 1]; U.say(l ? say(l) : 'Sesli okuma açık'); }
      return;
    }
    const t = e.target.closest('[data-tb]');
    if (t) {
      const k = t.dataset.tb;
      if (k === 'pick') SALON.act({ type: 'pick', card: +t.dataset.card });
      else if (k === 'call') { if (!g.drawn.includes(+t.dataset.n)) SALON.act({ type: 'call', n: +t.dataset.n }); }
      else SALON.act({ type: k });
      return;
    }
    const cell = e.target.closest('#tbMine .tb-cell[data-n]');
    if (cell && g.phase === 'play') {
      const n = +cell.dataset.n;
      if (g.mode === 'auto' && !g.drawn.includes(n) && !g.marks.includes(n)) { cell.classList.remove('nope'); void cell.offsetWidth; cell.classList.add('nope'); return; }
      cell.classList.toggle('marked'); U.sfx('card');
      SALON.act({ type: 'mark', n });
    }
  });
}

function playersHTML(s, api, g) {
  return `<div class="tb-players">${s.order.map(id => {
    const p = api.player(id, s); if (!p) return '';
    const cid = g.cardOf[id], c = cid !== undefined ? CARDS[cid] : null;
    const won = g.prizes.map((l, st) => l.includes(id) ? (st === 2 ? '🏆' : '🎯') : '').join('');
    const left = g.left[id];
    return `<div class="seat tb-chip${id === s.me ? ' me' : ''}${left !== undefined && left <= 3 ? ' close' : ''}${!p.connected && !p.bot ? ' offline' : ''}" data-pid="${id}" ${c ? `style="--cc:${c[2]}"` : ''}>
      ${api.avatar(id, s)}<div class="tb-chip-txt"><b>${esc(p.name)}${id === s.me ? ' (sen)' : ''}</b>
      <small>${c ? c[1] + ' ' : ''}${left !== undefined ? (left ? left + ' kaldı' : 'tamam!') : (g.phase === 'pick' ? 'seçiyor...' : '')} ${won}</small></div></div>`;
  }).join('')}</div>`;
}

function prizesHTML(s, api, g) {
  return `<div class="tb-prizes">${PRIZES.map((p, st) => {
    const l = g.prizes[st], cur = st === g.stage;
    return `<div class="tb-prize${l.length ? ' done' : ''}${cur ? ' cur' : ''}"><b>${p.name}</b><small>${l.length ? l.map(id => esc(api.name(id, s))).join(', ') : '+' + p.pts + ' puan'}</small></div>`;
  }).join('')}</div>`;
}

function boardHTML(g, hostManual) {
  const dr = new Set(g.drawn), last = g.drawn[g.drawn.length - 1];
  let h = '';
  for (let n = 1; n <= 90; n++) h += `<${hostManual ? 'button' : 'div'} class="tb-num${dr.has(n) ? ' on' : ''}${n === last ? ' last' : ''}" ${hostManual ? `data-tb="call" data-n="${n}"` : ''}>${n}</${hostManual ? 'button' : 'div'}>`;
  return `<div class="tb-board${hostManual ? ' input' : ''}">${h}</div>`;
}

function render(s, api) {
  skeleton();
  const g = s.game, body = $('#tbBody');
  const isHost = s.me === s.hostId;
  if (g.phase === 'pick') {
    const mine = g.cardOf[s.me];
    body.innerHTML = `<div class="tb-pick-head">🎁 <b>Kartını seç!</b> Her kart tek – kim önce alırsa onun.
        <span class="tb-count" id="tbCount"></span></div>
      <div class="tb-pick-actions">${g.inGame ? '<button class="btn small" data-tb="random">🎲 Rastgele seç</button>' : ''}${isHost ? '<button class="btn primary small" data-tb="go">▶ Hemen başlat</button>' : ''}</div>
      <div class="tb-pool">${g.pool.map(c => {
        const own = c.owner, mineC = own === s.me;
        return `<div class="tb-card pick${mineC ? ' mine' : own ? ' taken' : ''}" style="--cc:${CARDS[c.id][2]}" ${!own || mineC ? `data-tb="pick" data-card="${c.id}"` : ''}>
          ${cardHead(c.id)}${cardGrid(c.rows)}
          <div class="tb-owner">${mineC ? '✅ Senin kartın' : own ? '🔒 ' + esc(api.name(own, s)) : 'Boş – dokun, seç'}</div></div>`;
      }).join('')}</div>
      ${playersHTML(s, api, g)}
      <p class="tb-note">${mine !== undefined ? 'Başka boş karta dokunarak değiştirebilirsin.' : ''} Süre bitince seçmeyenlere kalan kartlardan verilir.</p>`;
    const t0 = Date.now(), left = g.pickLeft;
    clearInterval(render._c);
    const tick = () => { const el = $('#tbCount'); if (!el) return clearInterval(render._c); el.textContent = '⏳ ' + Math.ceil(Math.max(0, left - (Date.now() - t0)) / 1000) + ' sn'; };
    tick(); render._c = setInterval(tick, 500);
    return;
  }
  clearInterval(render._c);
  const last = g.drawn[g.drawn.length - 1];
  const recent = g.drawn.slice(-6, -1).reverse();
  const hostManual = isHost && g.mode === 'manual';
  const stageName = g.stage < 3 ? PRIZES[g.stage].short : '';
  body.innerHTML = `
    <div class="tb-top">
      <div class="tb-ball-wrap">${g.mode === 'auto' || g.drawn.length ? `<div class="tb-ball" id="tbBall">${last || '?'}</div>` : '<div class="tb-ball bag">🧺</div>'}
        <div class="tb-recent">${recent.map(n => `<span>${n}</span>`).join('')}</div></div>
      <div class="tb-info">
        <div class="tb-voice-row">${voiceBtn()}</div>
        <div class="tb-progress">${g.mode === 'auto' ? `🎱 ${g.drawn.length}/90 çekildi${g.paused ? ' · ⏸ duraklatıldı' : ''}` : g.drawn.length ? `🧺 Torbadan ${g.drawn.length} sayı` : '🧺 Torbadan çekilen sayıları kartında işaretle'}</div>
        ${prizesHTML(s, api, g)}
      </div>
    </div>
    ${g.myCard ? `<div class="tb-card mine-card" id="tbMine" style="--cc:${CARDS[g.myCard.id][2]}">${cardHead(g.myCard.id)}${cardGrid(g.myCard.rows, { marks: g.marks, drawn: g.drawn, hint: false })}</div>
      <div class="tb-claim-row"><button class="btn primary big tb-claim" data-tb="claim" ${g.stage > 2 ? 'disabled' : ''}>📣 ${stageName}</button></div>
      <p class="tb-note">${g.mode === 'auto' ? 'Çekilen sayı kartındaysa üstüne dokun. Satırı dolunca hemen bas!' : 'Torbadan çıkan sayı kartındaysa dokunup işaretle. Satır dolunca bas!'}</p>`
      : '<div class="hand-empty">👀 İzleyicisin</div>'}
    ${isHost ? `<div class="tb-host">${g.mode === 'auto' ? `<button class="btn small" data-tb="pause">${g.paused ? '▶ Devam' : '⏸ Duraklat'}</button>` : `<button class="btn small" data-tb="undo" ${g.drawn.length ? '' : 'disabled'}>↩ Son sayıyı geri al</button>`}<button class="btn small danger" data-tb="finish">🏁 Oyunu bitir</button></div>` : ''}
    ${playersHTML(s, api, g)}
    <div class="tb-board-title">${hostManual ? '👑 Torbadan çıkan sayıya dokun (herkese duyurulur, botlar da işaretler):' : 'Çekilen sayılar'}</div>
    ${boardHTML(g, hostManual)}`;
}

function status(s, api) {
  const g = s.game;
  if (g.phase === 'pick') return '🎁 Kartını seç';
  const last = g.drawn[g.drawn.length - 1];
  if (!g.myCard) return '👀 İzliyorsun';
  if (g.mode === 'manual') return last ? 'Son sayı: <b>' + last + '</b>' : '🧺 Torbadan çekip işaretleyin';
  return last ? 'Son çekilen: <b>' + last + '</b> · ' + g.drawn.length + '/90' : 'Çekiliş başlıyor...';
}

function bigBanner(text, sub, mine) {
  const box = document.createElement('div');
  box.className = 'tb-slam' + (mine ? ' mine' : '');
  box.innerHTML = `<div class="tb-slam-text">${text}</div><div class="tb-slam-sub">${sub}</div>`;
  document.body.appendChild(box);
  U.confetti({ left: innerWidth / 2 - 60, top: innerHeight / 3, width: 120, height: 10 }, mine ? 90 : 40);
  setTimeout(() => box.remove(), 2400);
}

async function animate(events, s, prev, api) {
  for (const e of events) {
    if (e.type === 'draw') {
      U.sfx('deal'); speak(say(e.n));
      const g = s.game;
      if (g.myCard && g.myCard.rows.flat().includes(e.n) && !(s.prefs && s.prefs.autoplay)) U.buzz([40]);
    } else if (e.type === 'prize') {
      const p = PRIZES[e.stage], mine = e.pid === s.me;
      bigBanner(p.short, (mine ? '🎉 Sen! ' : esc(api.name(e.pid, s))) + (e.shared ? ' (paylaştı)' : '') + ' +' + p.pts, mine);
      speak(p.short.replace('!', '') + ', ' + api.name(e.pid, s).replace('🤖', ''));
      U.buzz(mine ? [80, 50, 160] : [60]);
      await U.sleep(400);
    } else if (e.type === 'bad' && e.pid === s.me) {
      U.toast('❌ Henüz ' + PRIZES[e.stage].name + ' yok! Kartını kontrol et.');
    } else if (e.type === 'bad') {
      U.toast('😅 ' + api.name(e.pid, s) + ' boşuna çinko dedi');
    } else if (e.type === 'begin') {
      U.toast(e.mode === 'auto' ? '🎄 Çekiliş başlıyor! İyi şanslar' : '🧺 Torbayı açın, çekilen sayıları işaretleyin');
    } else if (e.type === 'pause') {
      U.toast(e.on ? '⏸ Çekiliş duraklatıldı' : '▶ Çekiliş devam ediyor');
    } else if (e.type === 'undo') {
      U.toast('↩ ' + e.n + ' geri alındı');
    }
  }
}

function after(events, s) {
  if (events.some(e => e.type === 'draw')) {
    const b = $('#tbBall'); if (b) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
  }
}

GAMES.tombala = {
  meta: {
    id: 'tombala', title: 'Tombala', icon: '🎄', min: 1, max: 8, turnMs: 60000,
    desc: 'Yılbaşı tombalası! 1-90 arası sayılar çekilir; kartındakileri işaretle. Bir satır dolunca 1. Çinko (+10), iki satır 2. Çinko (+20), üç satır TOMBALA (+50). Her kart tek: seç ya da sistem dağıtsın. Sayıları oyun çekebilir ya da kendi torbanızdan çekip işaretleyebilirsiniz.',
    columns: [{ k: 'points', label: 'Puan' }, { k: 'wins', label: '🏆', title: 'Tombala' }, { k: 'cinko', label: '🎯', title: 'Çinko' }],
    scoreNote: '🏆 = tombala, 🎯 = çinko sayısı.',
    options: [
      { k: 'draw', label: '🎱 Sayıları kim çeksin?', def: 'auto', choices: [['auto', '📱 Oyun çeksin'], ['manual', '🧺 Torbadan biz çekelim']] },
      { k: 'cards', label: '🎟️ Kartlar', def: 'choose', choices: [['choose', '✋ Herkes kendi seçsin'], ['random', '🎲 Sistem dağıtsın']] },
      { k: 'speed', label: '⏱️ Çekiliş hızı', def: '6', when: o => o.draw === 'auto', choices: [['4', 'Hızlı (4 sn)'], ['6', 'Normal (6 sn)'], ['9', 'Yavaş (9 sn)']] },
    ],
  },
  start, turn, action, bot, view, tickMs, onPref,
  client: { render, animate, status, after },
};
})();
