/* ===================== PAPAZ KAÇTI ===================== */
(() => {
'use strict';
const { $, $$, esc, shuffle, rankOf, suitOf, rankIdx, SUITS, cardHTML, cardName } = U;
const PAIR_COLORS = ['#4cd28a', '#54a0ff', '#ff9f43', '#ee5df0', '#00d2d3', '#feca57', '#ff6b6b', '#c8d6e5'];

/* ---------- HOST ---------- */
function buildDeck() {
  const deck = U.deck52();
  const kings = shuffle(deck.filter(c => rankOf(c) === 'K'));
  return shuffle(deck.filter(c => rankOf(c) !== 'K' || c === kings[0]));
}

function start(ctx, order) {
  const deck = buildDeck();
  const hands = {};
  order.forEach(id => hands[id] = []);
  deck.forEach((c, i) => hands[order[i % order.length]].push(c));
  const G = { order, hands, finished: [], loser: null, turn: order[0], discard: [], step: 0, kingCard: deck.find(c => rankOf(c) === 'K') };
  ctx.ev({ type: 'deal', counts: Object.fromEntries(order.map(id => [id, hands[id].length])) });
  for (const id of order) if (autoOn(ctx, id)) discardPairs(ctx, G, id);
  afterChange(ctx, G);
  return G;
}

const autoOn = (ctx, id) => ctx.isBot(id) || ctx.prefs(id).auto || ctx.prefs(id).autoplay;

function discardPairs(ctx, G, pid) {
  const byRank = {};
  G.hands[pid].forEach(c => (byRank[rankOf(c)] = byRank[rankOf(c)] || []).push(c));
  let any = false;
  for (const r in byRank) {
    const cs = byRank[r];
    while (cs.length >= 2) { removeCards(ctx, G, pid, [cs.shift(), cs.shift()]); any = true; }
  }
  return any;
}

function removeCards(ctx, G, pid, cards) {
  const hand = G.hands[pid];
  for (const c of cards) { const i = hand.indexOf(c); if (i >= 0) hand.splice(i, 1); }
  G.discard.push(...cards);
  ctx.ev({ type: 'discard', pid, cards });
}

function nextActive(G, from) {
  const o = G.order, i = o.indexOf(from);
  for (let k = 1; k <= o.length; k++) { const p = o[(i + k) % o.length]; if (p !== from && G.hands[p].length) return p; }
  return null;
}
// Kart, sırası gelen oyuncunun bir önceki oyuncusundan çekilir
function prevActive(G, from) {
  const o = G.order, i = o.indexOf(from);
  for (let k = 1; k <= o.length; k++) { const p = o[(i - k + o.length * 2) % o.length]; if (p !== from && G.hands[p].length) return p; }
  return null;
}

function markFinished(ctx, G, pid) {
  if (G.hands[pid].length === 0 && !G.finished.includes(pid)) {
    G.finished.push(pid);
    ctx.ev({ type: 'finish', pid, rank: G.finished.length });
  }
}

function afterChange(ctx, G) {
  if (G.loser !== null || G.over) return;
  G.order.forEach(p => markFinished(ctx, G, p));
  const actives = G.order.filter(p => G.hands[p].length > 0);
  if (actives.length <= 1) return endRound(ctx, G, actives[0] || null);
  if (G.hands[G.turn].length === 0) { G.turn = nextActive(G, G.turn); G.step++; }
}

function endRound(ctx, G, loser) {
  G.over = true; G.loser = loser; G.turn = null;
  const n = G.order.length;
  const deltas = {};
  G.finished.forEach((pid, i) => { deltas[pid] = { points: n - 1 - i, wins: i === 0 ? 1 : 0, papaz: 0 }; });
  if (loser) deltas[loser] = { points: 0, wins: 0, papaz: 1 };
  ctx.ev({ type: 'pzend', loser, king: G.kingCard });
  const rows = G.finished.map((id, i) => ({ pid: id, label: `${['🥇', '🥈', '🥉'][i] || (i + 1) + '.'} ${esc(ctx.name(id))}`, value: '+' + deltas[id].points }));
  if (loser) rows.push({ pid: loser, cls: 'loser', label: '👑 ' + esc(ctx.name(loser)), value: '+0' });
  const titleFor = {}; if (loser) titleFor[loser] = '😭 Papaz sende kaldı!';
  ctx.end({
    deltas, rows, titleFor, winners: G.finished.slice(0, 1),
    title: loser ? `👑 Papaz <span class="hl">${esc(ctx.name(loser))}</span>'de kaldı!` : 'El bitti',
    hero: `<div class="end-king">${cardHTML(G.kingCard)}</div>`,
  });
}

function doDraw(ctx, G, pid, idx) {
  if (G.over || G.turn !== pid) return false;
  const target = prevActive(G, pid);
  if (!target) return false;
  const th = G.hands[target];
  if (!(idx >= 0 && idx < th.length)) idx = Math.floor(Math.random() * th.length);
  const card = th.splice(idx, 1)[0];
  G.hands[pid].push(card);
  shuffle(G.hands[pid]); shuffle(th);
  ctx.ev({ type: 'draw', from: target, to: pid, idx, card });
  if (autoOn(ctx, pid)) discardPairs(ctx, G, pid);
  markFinished(ctx, G, target); markFinished(ctx, G, pid);
  G.turn = nextActive(G, pid) || G.turn;
  G.step++;
  afterChange(ctx, G);
  return true;
}

function action(ctx, G, pid, a) {
  if (G.over || !G.hands[pid]) return false;
  if (a.type === 'draw') return doDraw(ctx, G, pid, a.idx | 0);
  if (a.type === 'discard') {
    const hand = G.hands[pid];
    if (!hand.includes(a.card)) return false;
    const mate = hand.find(c => c !== a.card && rankOf(c) === rankOf(a.card));
    if (!mate) return false;
    removeCards(ctx, G, pid, [a.card, mate]);
    afterChange(ctx, G);
    return true;
  }
  if (a.type === 'discardAll') { if (discardPairs(ctx, G, pid)) { afterChange(ctx, G); return true; } }
  return false;
}

function onPref(ctx, G, pid, k, v) {
  if ((k === 'auto' || k === 'autoplay') && v && G.hands[pid] && !G.over) { if (discardPairs(ctx, G, pid)) afterChange(ctx, G); }
}

function bot(ctx, G, pid) {
  if (G.over || G.turn !== pid) return;
  if (discardPairs(ctx, G, pid)) afterChange(ctx, G);
  if (!G.over && G.turn === pid) doDraw(ctx, G, pid, -1);
}

function view(ctx, G, pid) {
  return {
    hands: Object.fromEntries(G.order.map(id => [id, G.hands[id].length])),
    hand: G.hands[pid] ? G.hands[pid].slice() : null,
    finished: G.finished, loser: G.loser,
    target: !G.over && G.turn ? prevActive(G, G.turn) : null,
    pile: G.discard.slice(-2), pileCount: G.discard.length,
    king: G.over ? G.kingCard : null,
  };
}

function filterEvent(e, pid) {
  return (e.type === 'draw' && e.from !== pid && e.to !== pid) ? { ...e, card: null } : e;
}

/* ---------- İSTEMCİ ---------- */
let lastDrawn = null, dealing = false;

function skeleton() {
  if ($('#gameArea .pz')) return;
  $('#gameArea').innerHTML = `<div class="pz game-wrap">
    <div class="table"><div class="felt"></div><div id="seats"></div>
      <div class="center"><div id="pile" class="pile"></div><div id="centerText" class="center-text"></div></div></div>
    <div id="drawZone" class="draw-zone hidden"><div class="draw-title" id="drawTitle"></div><div id="drawCards" class="draw-cards"></div></div>
    <div id="handArea" class="hand-area"><div id="hand" class="hand"></div></div>
  </div>`;
  $('#controls').innerHTML = `<label class="toggle"><input type="checkbox" id="pzAuto"><span class="slider"></span><span class="toggle-label">Otomatik at</span></label>
    <button id="pzDiscardAll" class="btn small">Çiftleri At</button>`;
  $('#pzAuto').onchange = e => SALON.send({ t: 'pref', k: 'auto', v: e.target.checked });
  $('#pzDiscardAll').onclick = () => SALON.act({ type: 'discardAll' });
  $('#gameArea').addEventListener('click', onClick);
}

let drawLock = false;
function onClick(e) {
  const s = SALON.S; if (!s || !s.game) return;
  const dc = e.target.closest('#drawCards .card');
  if (dc && s.turn === s.me && !drawLock) {
    drawLock = true; setTimeout(() => drawLock = false, 800);
    dc.style.transform = 'translateY(-26px) scale(1.08)';
    SALON.act({ type: 'draw', idx: +dc.dataset.idx });
    return;
  }
  const hc = e.target.closest('#hand .card.paired.clickable');
  if (hc) SALON.act({ type: 'discard', card: hc.dataset.cid });
}

const hasPairs = hand => { const seen = {}; for (const c of hand) { const r = rankOf(c); if (seen[r]) return true; seen[r] = 1; } return false; };

function render(s, api) {
  skeleton();
  const g = s.game;
  $('#pzAuto').checked = !!s.prefs.auto;
  const inGame = !!g.hand;
  $('#pzAuto').closest('.toggle').classList.toggle('hidden', !inGame);
  $('#pzDiscardAll').classList.toggle('hidden', !inGame || s.prefs.auto || s.phase !== 'playing');
  $('#pzDiscardAll').disabled = !(g.hand && hasPairs(g.hand));

  // koltuklar
  $('#seats').innerHTML = U.seatsHTML(s, api, s.order, {
    cls: id => [(g.target === id && s.turn === s.me) ? 'target' : '', g.finished.includes(id) ? 'done' : ''].join(' '),
    info: (id, me) => {
      const n = dealing ? 0 : g.hands[id];
      const rk = g.finished.indexOf(id);
      let tag = '';
      if (rk >= 0) tag = `<span class="seat-tag">${['🥇', '🥈', '🥉'][rk] || ''} ${rk + 1}.</span>`;
      else if (g.loser === id) tag = '<span class="seat-tag red">👑 Papaz</span>';
      else tag = `<span class="seat-count">${n} kart</span>`;
      return tag + (me ? '' : U.backsHTML(n));
    },
  });

  if (!$('#fx').children.length) $('#pile').innerHTML = g.pile.map((c, k) => cardHTML(c, `style="transform:rotate(${k ? 12 : -10}deg)"`)).join('');
  $('#centerText').innerHTML = s.phase === 'playing' && s.turn ? `<b>${esc(api.name(s.turn))}</b> ➜ <b>${esc(api.name(g.target))}</b>'den çekiyor` : '';

  renderHand(s);
  renderDrawZone(s, api);
}

function renderHand(s) {
  const g = s.game, el = $('#hand');
  if (dealing) { el.innerHTML = ''; return; }
  if (!g.hand) { el.innerHTML = '<div class="hand-empty">👀 İzleyicisin</div>'; return; }
  if (!g.hand.length) { el.innerHTML = `<div class="hand-empty">${g.finished.includes(s.me) ? '🎉 Kartların bitti! Oyunu izliyorsun.' : ''}</div>`; return; }
  const hand = g.hand.slice().sort((a, b) => rankIdx(a) - rankIdx(b) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)));
  const counts = {}; hand.forEach(c => counts[rankOf(c)] = (counts[rankOf(c)] || 0) + 1);
  const pairRanks = Object.keys(counts).filter(r => counts[r] >= 2);
  const w = U.cardW(), gap = U.fitGap(hand.length, $('#handArea').clientWidth - 24, w);
  const clickable = s.phase === 'playing';
  el.innerHTML = hand.map((c, i) => {
    const pi = pairRanks.indexOf(rankOf(c));
    const style = `margin-left:${i ? gap : 0}px;${pi >= 0 ? `--pc:${PAIR_COLORS[pi % PAIR_COLORS.length]}` : ''}`;
    const cls = (pi >= 0 ? 'paired' + (clickable ? ' clickable' : '') : '') + (c === lastDrawn ? ' new-card' : '');
    return cardHTML(c, `style="${style}"`, cls);
  }).join('');
  lastDrawn = null;
}

function renderDrawZone(s, api) {
  const g = s.game, dz = $('#drawZone');
  const myTurn = s.phase === 'playing' && s.turn === s.me && g.target && !dealing && !s.prefs.autoplay;
  if (!myTurn) { dz.classList.add('hidden'); return; }
  dz.classList.remove('hidden');
  $('#drawTitle').textContent = `🎯 ${api.name(g.target)} oyuncusunun elinden bir kart seç`;
  const n = g.hands[g.target] || 0;
  const w = U.cardW(), gap = U.fitGap(n, dz.clientWidth - 30, w, 8, 12);
  $('#drawCards').innerHTML = Array.from({ length: n }, (_, i) => `<div class="card back" data-idx="${i}" style="margin-left:${i ? gap : 0}px"></div>`).join('');
}

function status(s, api) {
  const g = s.game;
  if (!g.hand) return '👀 İzliyorsun';
  if (g.finished.includes(s.me)) return `🎉 Elini bitirdin (${g.finished.indexOf(s.me) + 1}.) – izliyorsun`;
  let st = s.turn === s.me ? `<b>Sıra sende!</b> ${esc(api.name(g.target))}'in elinden bir kart çek` : `Sıra: <b>${esc(api.name(s.turn))}</b>`;
  if (!s.prefs.auto && hasPairs(g.hand)) st += ' · Çift kartlarına dokunup atabilirsin';
  return st;
}

async function animate(events, s, prev, api) {
  const me = s.me;
  let i = 0;
  while (i < events.length) {
    const e = events[i];
    if (e.type === 'deal') {
      dealing = true; SALON_render(s, api);
      const from = U.rect($('#pile')), jobs = [];
      const n = Math.min(Object.values(e.counts).reduce((a, b) => a + b, 0), 42);
      for (let k = 0; k < n; k++) {
        const pid = s.order[k % s.order.length];
        const to = pid === me ? U.rect($('#handArea')) : U.rect(api.seatEl(pid));
        jobs.push(U.sleep(k * 28).then(() => U.fly(from, to, cardHTML(null), { duration: 420, rotate: Math.random() * 40 - 20, scaleTo: pid === me ? 1 : 0.45 })));
      }
      await Promise.all(jobs);
      dealing = false; i++;
    } else if (e.type === 'discard') {
      const batch = [];
      while (i < events.length && events[i].type === 'discard') batch.push(events[i++]);
      await Promise.all(batch.map((ev, k) => U.sleep(k * 110).then(() => animDiscard(ev, s, api))));
    } else if (e.type === 'draw') {
      await animDraw(e, s, api); i++;
    } else if (e.type === 'finish') {
      const mine = e.pid === me;
      U.toast(mine ? '🎉 Elini bitirdin! ' + e.rank + '. oldun' : '🎉 ' + api.name(e.pid, s) + ' elini bitirdi (' + e.rank + '.)');
      const el = mine ? $('#handArea') : api.seatEl(e.pid);
      if (el) U.confetti(el.getBoundingClientRect(), mine ? 60 : 25);
      i++;
    } else if (e.type === 'pzend') {
      if (e.loser === me) await kingSlam(e.king);
      else if (e.loser) U.toast('👑 Papaz ' + api.name(e.loser, s) + "'de kaldı!");
      i++;
    } else i++;
  }
}
// render'ı geçici durumla çağırmak için
function SALON_render(s, api) { render(s, api); }

async function animDiscard(e, s, api) {
  const pileR = U.rect($('#pile'));
  await Promise.all(e.cards.map((c, k) => {
    const mine = e.pid === s.me ? $(`#hand .card[data-cid="${c}"]`) : null;
    const from = U.rect(mine) || U.rect(api.seatEl(e.pid));
    if (mine) mine.style.visibility = 'hidden';
    return U.sleep(k * 90).then(() => U.fly(from, pileR, cardHTML(c), { duration: 480, rotate: k ? 12 : -10 }));
  }));
  $('#pile').innerHTML = e.cards.map((c, k) => cardHTML(c, `style="transform:rotate(${k ? 12 : -10}deg)"`)).join('');
}

async function animDraw(e, s, api) {
  const me = s.me;
  let from, to, html, flip = false;
  if (e.to === me) {
    const dz = $$('#drawCards .card')[e.idx];
    from = U.rect(dz) || U.rect(api.seatEl(e.from));
    if (dz) dz.style.visibility = 'hidden';
    to = U.rect($('#handArea')); html = cardHTML(e.card); flip = true;
  } else if (e.from === me) {
    const el = $(`#hand .card[data-cid="${e.card}"]`);
    from = U.rect(el) || U.rect($('#handArea'));
    if (el) el.style.visibility = 'hidden';
    to = U.rect(api.seatEl(e.to)); html = cardHTML(e.card);
    U.toast('😬 ' + api.name(e.to, s) + ' senden ' + cardName(e.card) + ' çekti');
  } else { from = U.rect(api.seatEl(e.from)); to = U.rect(api.seatEl(e.to)); html = cardHTML(null); }
  $('#drawZone').classList.add('hidden');
  await U.fly(from, to, html, { duration: 600, flip, rotate: e.to === me ? 0 : 8 });
  if (e.to === me) {
    lastDrawn = e.card;
    U.toast(rankOf(e.card) === 'K' ? '😱 Papazı çektin!' : '🃏 ' + cardName(e.card) + ' çektin');
  }
}

// Kaybedenin ekranı: o eldeki papaz kartı dönerek ekrana çarpar
async function kingSlam(king) {
  window.SALON_holdEnd(true);
  const box = $('#kingSlam');
  box.innerHTML = `<div class="slam-card">${cardHTML(king, '', 'slam')}</div><div class="slam-text">PAPAZ SENDE KALDI!</div>`;
  box.classList.remove('hidden');
  if (navigator.vibrate) { try { navigator.vibrate([80, 60, 200]); } catch (e) {} }
  setTimeout(() => document.body.classList.add('shake'), 1150);
  setTimeout(() => document.body.classList.remove('shake'), 1750);
  await U.sleep(2900);
  box.classList.add('hidden'); box.innerHTML = '';
  window.SALON_holdEnd(false);
}

GAMES.papaz = {
  meta: {
    id: 'papaz', title: 'Papaz Kaçtı', icon: '👑', min: 2, max: 8, turnMs: 30000, botDelay: 900,
    desc: '3 papaz çıkarılır, çiftler atılır, sırayla önceki oyuncudan kapalı kart çekilir. Papaz en son kimde kalırsa kaybeder.',
    columns: [{ k: 'points', label: 'Puan' }, { k: 'wins', label: '🥇', title: 'Birincilik' }, { k: 'papaz', label: '👑', title: 'Papazda kalma' }],
    scoreNote: 'İlk bitiren en çok puanı alır. 👑 = papazda kalma sayısı.',
  },
  start, turn: G => G.over ? null : G.turn, action, bot, onPref, view, filterEvent,
  client: { render, animate, status },
  _kingSlam: kingSlam,
};
})();
