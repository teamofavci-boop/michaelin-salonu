/* ===================== PİŞTİ ===================== */
(() => {
'use strict';
const { $, $$, esc, shuffle, rankOf, suitOf, cardHTML, cardName } = U;

const cardPts = c => (rankOf(c) === 'A' || rankOf(c) === 'J') ? 1 : c === 'C2' ? 2 : c === 'D10' ? 3 : 0;

/* ---------- HOST ---------- */
function start(ctx, order) {
  const deck = shuffle(U.deck52());
  // Yere 4 kart: 3 kapalı, en üstteki açık. Üstteki Vale olmasın.
  const table = deck.splice(0, 4);
  if (rankOf(table[3]) === 'J') {
    const k = deck.findIndex(c => rankOf(c) !== 'J');
    [table[3], deck[k]] = [deck[k], table[3]];
  }
  const G = { order, deck, table, closed: 3, hands: {}, captured: {}, pisti: {}, pistiN: {}, turn: order[0], lastTaker: null, step: 0, played: [...table.slice(3)], over: false, team: ctx.teams ? ctx.teams(order) : null };
  order.forEach(id => { G.hands[id] = []; G.captured[id] = []; G.pisti[id] = 0; G.pistiN[id] = 0; });
  dealRound(ctx, G);
  return G;
}

function dealRound(ctx, G) {
  for (let k = 0; k < 4; k++) for (const id of G.order) if (G.deck.length) G.hands[id].push(G.deck.shift());
  ctx.ev({ type: 'deal', deck: G.deck.length });
}

function play(ctx, G, pid, card) {
  if (G.over || G.turn !== pid) return false;
  const hand = G.hands[pid];
  const i = hand.indexOf(card);
  if (i < 0) return false;
  hand.splice(i, 1);
  G.played.push(card);
  const top = G.table[G.table.length - 1];
  const r = rankOf(card);
  if (top && (r === rankOf(top) || r === 'J')) {
    let pts = 0;
    if (G.table.length === 1 && r === rankOf(top)) pts = r === 'J' ? 20 : 10;
    const taken = [...G.table, card];
    G.captured[pid].push(...taken);
    if (pts) { G.pisti[pid] += pts; G.pistiN[pid]++; if (ctx.hold) ctx.hold(2800, pid, 9200); }
    G.table = []; G.closed = 0; G.lastTaker = pid;
    ctx.ev({ type: 'play', pid, card, capture: true, pisti: pts, n: taken.length, top });
  } else {
    G.table.push(card);
    ctx.ev({ type: 'play', pid, card, capture: false });
  }
  G.step++;
  const idx = G.order.indexOf(pid);
  G.turn = G.order[(idx + 1) % G.order.length];
  if (G.order.every(id => G.hands[id].length === 0)) {
    if (G.deck.length) dealRound(ctx, G);
    else return finish(ctx, G), true;
  }
  return true;
}

function finish(ctx, G) {
  if (G.table.length && G.lastTaker) {
    G.captured[G.lastTaker].push(...G.table);
    ctx.ev({ type: 'sweep', pid: G.lastTaker, n: G.table.length });
    G.table = [];
  }
  G.over = true; G.turn = null;
  // Birim: eşli oyunda takım, değilse oyuncu
  const unitOf = id => G.team ? 'T' + G.team[id] : id;
  const units = [...new Set(G.order.map(unitOf))];
  const members = u => G.order.filter(id => unitOf(id) === u);
  const cards = u => members(u).reduce((a, id) => a.concat(G.captured[id]), []);
  const counts = units.map(u => cards(u).length);
  const max = Math.max(...counts);
  const majority = counts.filter(c => c === max).length === 1 ? units[counts.indexOf(max)] : null;
  const res = {};
  units.forEach(u => {
    const cp = cards(u).reduce((a, c) => a + cardPts(c), 0);
    const mj = u === majority ? 3 : 0;
    const ps = members(u).reduce((a, id) => a + G.pisti[id], 0);
    res[u] = { cp, mj, ps, total: cp + mj + ps, n: cards(u).length };
  });
  const best = Math.max(...units.map(u => res[u].total));
  const winUnits = units.filter(u => res[u].total === best);
  const winners = G.order.filter(id => winUnits.includes(unitOf(id)));
  const deltas = {};
  G.order.forEach(id => deltas[id] = { points: res[unitOf(id)].total, wins: winners.includes(id) ? 1 : 0, pisti: G.pistiN[id] });
  const uname = u => G.team ? (u === 'T0' ? '🔵 A takımı' : '🔴 B takımı') + ' <small>(' + members(u).map(id => esc(ctx.name(id))).join(' & ') + ')</small>' : esc(ctx.name(u));
  const rows = units.slice().sort((a, b) => res[b].total - res[a].total).map((u, i) => ({
    pid: G.team ? null : u, cls: winUnits.includes(u) ? 'win' : '',
    label: `${winUnits.includes(u) ? '🏆' : (i + 1) + '.'} ${uname(u)} <small>(kart ${res[u].cp}${res[u].mj ? ', çoğunluk 3' : ''}${res[u].ps ? ', pişti ' + res[u].ps : ''} · ${res[u].n} kart)</small>`,
    value: '+' + res[u].total,
  }));
  const titleFor = {}; winners.forEach(w => titleFor[w] = '🏆 Bu eli sen kazandın!');
  ctx.ev({ type: 'pend' });
  ctx.end({ deltas, rows, winners, titleFor, title: winUnits.length === units.length ? '🤝 Berabere!' : `🏆 ${G.team ? winUnits.map(u => u === 'T0' ? 'A takımı' : 'B takımı').join(', ') : winners.map(w => esc(ctx.name(w))).join(', ')} kazandı!`, hero: '<div class="end-emoji">🂡</div>' });
}

function action(ctx, G, pid, a) {
  if (a.type === 'play') return play(ctx, G, pid, String(a.card || ''));
  return false;
}

// Bot: eşleşen kartla al, değerli yığını Vale ile topla, yoksa en zararsız kartı at
function bot(ctx, G, pid) {
  const hand = G.hands[pid]; if (!hand.length) return;
  const top = G.table[G.table.length - 1];
  const tableVal = G.table.reduce((a, c) => a + cardPts(c), 0) + (G.table.length >= 4 ? 2 : 0);
  let choice = null;
  if (top) {
    const match = hand.find(c => rankOf(c) === rankOf(top) && rankOf(c) !== 'J') || (rankOf(top) === 'J' && hand.find(c => rankOf(c) === 'J'));
    if (match) choice = match;
    else if (hand.some(c => rankOf(c) === 'J') && (tableVal >= 1 || G.table.length >= 3)) choice = hand.find(c => rankOf(c) === 'J');
  }
  if (!choice) {
    const seen = {}; G.played.forEach(c => seen[rankOf(c)] = (seen[rankOf(c)] || 0) + 1);
    const score = c => {
      let s = cardPts(c) * 10 + (rankOf(c) === 'J' ? 50 : 0);
      s -= (seen[rankOf(c)] || 0) * 3;                 // çok görülmüş kart rakibe pişti verme riski az
      if (!top) s += 2;                                // boş yere kart açmak riskli
      if (G.table.length === 0 && (seen[rankOf(c)] || 0) >= 2) s -= 4;
      return s + Math.random();
    };
    choice = hand.slice().sort((a, b) => score(a) - score(b))[0];
  }
  play(ctx, G, pid, choice);
}

function view(ctx, G, pid) {
  return {
    hand: G.hands[pid] ? G.hands[pid].slice() : null,
    hands: Object.fromEntries(G.order.map(id => [id, G.hands[id].length])),
    taken: Object.fromEntries(G.order.map(id => [id, G.captured[id].length])),
    pisti: G.pistiN,
    table: G.table.map((c, i) => i < G.closed ? null : c).slice(-6),
    tableCount: G.table.length,
    deck: G.deck.length, team: G.team,
  };
}

/* ---------- İSTEMCİ ---------- */
function skeleton() {
  if ($('#gameArea .ps')) return;
  $('#gameArea').innerHTML = `<div class="ps game-wrap">
    <div class="table"><div class="felt"></div><div id="seats"></div>
      <div class="center ps-center">
        <div class="ps-deck"><div id="psDeck" class="deck-stack"></div><span id="psDeckN" class="mini-label"></span></div>
        <div class="ps-pile-wrap"><div id="psPile" class="ps-pile"></div><span id="psPileN" class="mini-label"></span></div>
      </div>
    </div>
    <div id="handArea" class="hand-area"><div id="psHand" class="hand"></div></div>
  </div>`;
  $('#controls').innerHTML = '';
  // #gameArea kalıcı: dinleyici bir kez eklenir (yoksa ikinci elde dokunuşlar iki kez işlenir)
  if (!window['__ms_click_pisti'] && (window['__ms_click_pisti'] = true)) $('#gameArea').addEventListener('click', e => {
    const s = SALON.S; if (!s || !s.game || s.gameId !== 'pisti') return;
    const c = e.target.closest('#psHand .card.playable');
    if (c && s.turn === s.me) { c.classList.add('played'); SALON.act({ type: 'play', card: c.dataset.cid }); }
  });
}

function pileHTML(g) {
  return g.table.map((c, i) => cardHTML(c, `style="transform:translate(${i * 6}px, ${i * -2}px) rotate(${(i % 3 - 1) * 6}deg)"`)).join('');
}

function render(s, api) {
  skeleton();
  const g = s.game;
  $('#seats').innerHTML = U.seatsHTML(s, api, s.order, {
    cls: id => g.team ? 'team-' + g.team[id] : '',
    info: (id, me) => (g.team ? `<span class="team-tag t${g.team[id]}">${g.team[id] ? 'B' : 'A'}</span>` : '') + `<span class="seat-count">🂠 ${g.taken[id]} kart${g.pisti[id] ? ` · ⭐${g.pisti[id]}` : ''}</span>${me ? '' : U.backsHTML(g.hands[id], 4)}`,
  });
  $('#psDeck').innerHTML = g.deck ? cardHTML(null) + (g.deck > 4 ? cardHTML(null, 'style="position:absolute;left:3px;top:-3px"') : '') : '';
  $('#psDeckN').textContent = g.deck ? g.deck + ' kart' : 'Deste bitti';
  if (!$('#fx').children.length) $('#psPile').innerHTML = pileHTML(g);
  $('#psPileN').textContent = g.tableCount ? g.tableCount + ' kart yerde' : 'Yer boş';
  const hand = $('#psHand');
  if (!g.hand) { hand.innerHTML = '<div class="hand-empty">👀 İzleyicisin</div>'; return; }
  const myTurn = s.phase === 'playing' && s.turn === s.me && !s.prefs.autoplay;
  hand.innerHTML = g.hand.map(c => cardHTML(c, '', 'big-hand' + (myTurn ? ' playable' : ''))).join('') || '<div class="hand-empty">Kart dağıtılıyor...</div>';
}

function status(s, api) {
  const g = s.game;
  if (!g.hand) return '👀 İzliyorsun';
  if (s.turn === s.me) {
    const top = g.table[g.table.length - 1];
    return '<b>Sıra sende!</b> ' + (top ? `Yerde ${cardName(top)} var – aynısı ya da Vale ile al` : 'Yer boş, bir kart aç');
  }
  return 'Sıra: <b>' + esc(api.name(s.turn)) + '</b>';
}

async function animate(events, s, prev, api) {
  for (const e of events) {
    if (e.type === 'play') {
      const mine = e.pid === s.me ? $(`#psHand .card[data-cid="${e.card}"]`) : null;
      const from = U.rect(mine) || U.rect(api.seatEl(e.pid));
      if (mine) mine.style.visibility = 'hidden';
      await U.fly(from, U.rect($('#psPile')), cardHTML(e.card), { duration: 450, rotate: 6, flip: e.pid !== s.me });
      if (e.capture) {
        $('#psPile').insertAdjacentHTML('beforeend', cardHTML(e.card, 'style="transform:translate(10px,-4px)"'));
        if (e.pisti) await pistiSlam(e.top, e.card, e.pisti, api.name(e.pid, s), e.pid === s.me, s.music !== false);
        else await U.sleep(250);
        const pileR = U.rect($('#psPile'));
        $('#psPile').innerHTML = '';
        await U.fly(pileR, U.rect(api.seatEl(e.pid)), cardHTML(null), { duration: 450, scaleTo: 0.5 });
      } else {
        $('#psPile').insertAdjacentHTML('beforeend', cardHTML(e.card, `style="transform:translate(${($('#psPile').children.length) * 6}px,0) rotate(4deg)"`));
      }
    } else if (e.type === 'deal') {
      const from = U.rect($('#psDeck')), jobs = [];
      s.order.forEach((pid, k) => {
        const to = pid === s.me ? U.rect($('#handArea')) : U.rect(api.seatEl(pid));
        for (let j = 0; j < 4; j++) jobs.push(U.sleep((k * 4 + j) * 50).then(() => U.fly(from, to, cardHTML(null), { duration: 380, scaleTo: pid === s.me ? 1 : 0.5 })));
      });
      await Promise.all(jobs);
    } else if (e.type === 'sweep') {
      U.toast('🧹 Yerde kalanlar ' + api.name(e.pid, s) + "'e gitti");
      const r = U.rect($('#psPile')); $('#psPile').innerHTML = '';
      await U.fly(r, U.rect(api.seatEl(e.pid)), cardHTML(null), { duration: 450, scaleTo: 0.5 });
    }
  }
}

// Pişti müziği (8 sn). İlk dokunuşta yüklenir ki telefon çalmaya izin versin.
const pistiAudio = typeof Audio !== 'undefined' ? new Audio('assets/pisti.mp3') : null;
if (pistiAudio) {
  pistiAudio.preload = 'auto';
  const unlock = () => { pistiAudio.load(); document.removeEventListener('pointerdown', unlock); };
  document.addEventListener('pointerdown', unlock);
}
let fxStop = null;
window.SALON_fxStop = () => { if (fxStop) fxStop(); };

// Pişti: iki kart dönerek ekrana çarpar; müzik açıksa 8 sn çalar, yapan "Geç" diyebilir
async function pistiSlam(top, card, pts, who, mine, music) {
  window.SALON_holdEnd(true);
  const box = $('#kingSlam');
  box.classList.add('pisti-slam');
  box.innerHTML = `<div class="ps-slam-cards">
      <div class="slam-card c1">${U.cardHTML(top || card, '', 'slam')}</div>
      <div class="slam-card c2">${U.cardHTML(card, '', 'slam')}</div>
    </div>
    <div class="slam-text">${pts === 20 ? 'VALE PİŞTİ!' : 'PİŞTİ!'} <span class="pts">+${pts}</span></div>
    <div class="slam-who">${mine ? '🎉 Sen yaptın!' : esc(who)}</div>
    ${music ? `<div class="slam-music">🎵${mine ? ' <button class="btn primary" id="fxSkip">⏭ Geç</button>' : ''}</div>` : ''}`;
  box.classList.remove('hidden');
  U.buzz([60, 40, 120]);
  setTimeout(() => document.body.classList.add('shake'), 1000);
  setTimeout(() => document.body.classList.remove('shake'), 1550);
  let playing = false;
  if (music && pistiAudio) {
    try { pistiAudio.currentTime = 0; await pistiAudio.play(); playing = true; } catch (e) { playing = false; }
  }
  await new Promise(res => {
    let done = false;
    const finish = () => { if (done) return; done = true; fxStop = null; if (pistiAudio) { pistiAudio.pause(); } res(); };
    fxStop = finish;
    const sk = $('#fxSkip');
    if (sk) sk.onclick = e => { e.stopPropagation(); SALON.send({ t: 'skipFx' }); finish(); };
    setTimeout(finish, music ? 8600 : 2300);
    if (playing) pistiAudio.onended = finish;
  });
  box.classList.add('hidden'); box.classList.remove('pisti-slam'); box.innerHTML = '';
  window.SALON_holdEnd(false);
}

GAMES.pisti = {
  meta: {
    id: 'pisti', title: 'Pişti', icon: '🂡', min: 2, max: 4, seats: 4, teams: true, turnMs: 25000, botDelay: 1000,
    desc: '52 kart. Yerdeki son kartla aynı değerde kart ya da Vale atarak yığını al. Tek kartı eşlersen Pişti (+10), Vale üstüne Vale (+20). As, Vale 1; ♣2 = 2; ♦10 = 3; en çok kart alan +3.',
    columns: [{ k: 'points', label: 'Puan' }, { k: 'wins', label: '🏆', title: 'Kazanılan el' }, { k: 'pisti', label: '⭐', title: 'Pişti sayısı' }],
    scoreNote: 'Toplam puan. ⭐ = yapılan pişti sayısı.',
  },
  start, turn: G => G.over ? null : G.turn, action, bot, view,
  client: { render, animate, status },
  teamReply: (G, bot, i) => {
    const h = G.hands[bot] || [], top = G.table[G.table.length - 1];
    if (i === 0) return 1;                                     // Keseyim mi? → Kes!
    if (i === 5 || i === 6) return h.some(c => U.rankOf(c) === 'J') ? 3 : (top && h.some(c => U.rankOf(c) === U.rankOf(top)) ? 7 : 4);
    return null;
  },
  _slam: pistiSlam,
};
})();
