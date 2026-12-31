/* ===================== BLOOM =====================
   7 kart dağıtılır, yere 1 kart açılır. Açılan kartın RENGİNDEKİ (kırmızı/siyah) Aslar jokerdir.
   Sırası gelen desteden ya da atılan son karttan çeker, bir kart atar.
   Elindeki 7 kart 3'lü/4'lü gruplar ve sıralı perlerle tamamlanınca biter.
   Bitene −10 (çizik "/"), jokeri atarak bitene −20 ("✕"). Diğerlerine per olmayan kartların toplamı yazılır.
   En az puan kazanır. A, K, Q, J = 10; diğerleri kendi sayısı.
*/
(() => {
'use strict';
const { $, $$, esc, shuffle, rankOf, suitOf, rankIdx, cardHTML, cardName, SUITS } = U;

const value = c => { const r = rankOf(c); return (r === 'A' || r === 'K' || r === 'Q' || r === 'J') ? 10 : +r; };
const jokersFor = ind => (U.isRed(ind) ? ['HA', 'DA'] : ['SA', 'CA']);

/* ---------- PER ÇÖZÜCÜ ----------
   cards: kart listesi, jokers: joker kart id'leri
   döner: per dışında kalan kartların en küçük toplam değeri */
function deadwood(cards, jokers) {
  const J = cards.filter(c => jokers.includes(c)).length;
  const real = cards.filter(c => !jokers.includes(c)).sort((a, b) => rankIdx(a) - rankIdx(b) || a.localeCompare(b));
  const memo = new Map();
  const solve = (rest, j, meld) => {
    if (!rest.length) return (j && !meld) ? j * 10 : 0;     // artan joker bir pere eklenebilir
    const key = rest.join(',') + '|' + j + '|' + (meld ? 1 : 0);
    if (memo.has(key)) return memo.get(key);
    const c = rest[0], r = rankIdx(c), su = suitOf(c);
    let best = value(c) + solve(rest.slice(1), j, meld);
    const others = rest.slice(1);
    // grup: aynı değer, farklı renk (3 ya da 4)
    const same = []; const seenS = new Set([su]);
    others.forEach(x => { if (rankIdx(x) === r && !seenS.has(suitOf(x))) { seenS.add(suitOf(x)); same.push(x); } });
    const subsets = [[]];
    same.forEach(x => subsets.slice().forEach(sub => subsets.push([...sub, x])));
    for (const sub of subsets) for (const size of [3, 4]) {
      const need = size - 1 - sub.length;
      if (need < 0 || need > j) continue;
      const nr = others.filter(x => !sub.includes(x));
      best = Math.min(best, solve(nr, j - need, true));
    }
    // seri: aynı renk ardışık; c serideki ilk gerçek kart, öncesinde joker olabilir. As 1 ya da 14.
    const tryRun = (startRank, len, cPos) => {
      let jj = j, nr = others.slice();
      for (let k = 0; k < len; k++) {
        if (k === cPos) continue;
        const rr = startRank + k;
        if (k < cPos) { if (jj <= 0) return; jj--; continue; }
        const want = rr === 13 ? 0 : rr;                      // 13 = yüksek As
        const idx = nr.findIndex(x => suitOf(x) === su && rankIdx(x) === want);
        if (idx >= 0) nr.splice(idx, 1);
        else { if (jj <= 0) return; jj--; }
      }
      best = Math.min(best, solve(nr, jj, true));
    };
    for (let lead = 0; lead <= j; lead++) {
      const start = r - lead;
      if (start < 0) continue;
      for (let len = Math.max(3, lead + 1); start + len - 1 <= 13; len++) tryRun(start, len, lead);
    }
    if (r === 0) {                                            // As yüksek: ... Q K A
      for (let len = 3; len <= 13; len++) {
        const start = 14 - len;                               // son pozisyon 13 (As)
        let jj = j, nr = others.slice(), ok = true;
        for (let rr = start; rr < 13; rr++) {
          const idx = nr.findIndex(x => suitOf(x) === su && rankIdx(x) === rr);
          if (idx >= 0) nr.splice(idx, 1); else if (jj > 0) jj--; else { ok = false; break; }
        }
        if (ok) best = Math.min(best, solve(nr, jj, true));
      }
    }
    memo.set(key, best);
    return best;
  };
  return solve(real, J, false);
}

/* ---------- HOST ---------- */
function start(ctx, order) {
  const deck = shuffle(U.deck52());
  const hands = {};
  order.forEach(id => hands[id] = deck.splice(0, 7));
  const indicator = deck.shift();
  const G = {
    order, deck, hands, indicator, indTaken: false, jokers: jokersFor(indicator), pile: [],
    turn: order[0], phase: 'draw', firstTurn: true, step: 0, over: false, drawn: {},
  };
  ctx.ev({ type: 'deal' });
  return G;
}

function refillDeck(G) {
  if (G.deck.length || G.pile.length <= 1) return;
  const top = G.pile.pop();
  G.deck = shuffle(G.pile); G.pile = [top];
}

function action(ctx, G, pid, a) {
  if (G.over || G.turn !== pid) return false;
  const hand = G.hands[pid];
  if (G.phase === 'draw') {
    let card = null, src = a.type;
    if (a.type === 'drawDeck') { refillDeck(G); if (!G.deck.length) return endRound(ctx, G, null, false), true; card = G.deck.shift(); }
    else if (a.type === 'takePile') { if (!G.pile.length) return false; card = G.pile.pop(); }
    else if (a.type === 'takeIndicator') { if (!G.firstTurn || G.indTaken || pid !== G.order[0]) return false; card = G.indicator; G.indTaken = true; }
    else return false;
    hand.push(card); G.drawn[pid] = card;
    G.phase = 'discard'; G.firstTurn = false; G.step++;
    ctx.ev({ type: 'draw', pid, src, card: src === 'drawDeck' ? null : card, secret: card });
    return true;
  }
  if (G.phase === 'discard' && a.type === 'discard') {
    const i = hand.indexOf(a.card);
    if (i < 0) return false;
    const rest = hand.filter((_, k) => k !== i);
    if (a.finish && deadwood(rest, G.jokers) !== 0) return false;
    hand.splice(i, 1);
    G.pile.push(a.card);
    ctx.ev({ type: 'discard', pid, card: a.card });
    G.step++;
    if (a.finish) return endRound(ctx, G, pid, G.jokers.includes(a.card)), true;
    G.turn = G.order[(G.order.indexOf(pid) + 1) % G.order.length];
    G.phase = 'draw'; delete G.drawn[pid];
    return true;
  }
  return false;
}

function endRound(ctx, G, finisher, withJoker) {
  G.over = true; G.turn = null; G.finisher = finisher;
  const deltas = {}, res = {};
  G.order.forEach(id => {
    if (id === finisher) { res[id] = withJoker ? -20 : -10; deltas[id] = { points: res[id], marks: withJoker ? '✕' : '/', wins: 1 }; }
    else { res[id] = deadwood(G.hands[id], G.jokers); deltas[id] = { points: res[id], wins: 0 }; }
  });
  ctx.ev({ type: 'bend', finisher, joker: withJoker, hands: G.hands });
  const rows = G.order.slice().sort((a, b) => res[a] - res[b]).map(id => ({
    pid: id, cls: id === finisher ? 'win' : '',
    label: `${id === finisher ? (withJoker ? '✕' : '/') + ' ' : ''}${esc(ctx.name(id))} <span class="mini-hand">${U.sortCards(G.hands[id]).map(c => `<i class="${U.isRed(c) ? 'r' : ''}">${cardName(c)}</i>`).join(' ')}</span>`,
    value: (res[id] > 0 ? '+' : '') + res[id],
  }));
  const titleFor = {}; if (finisher) titleFor[finisher] = withJoker ? '🌸 Jokerle bittin! −20' : '🌸 Bittin! −10';
  ctx.end({
    deltas, rows, titleFor, winners: finisher ? [finisher] : [],
    title: finisher ? `🌸 ${esc(ctx.name(finisher))} bitti${withJoker ? ' (jokerle!)' : ''}` : 'Deste bitti – el berabere',
    hero: '<div class="end-emoji">🌸</div>',
  });
}

function bestDiscard(hand, jokers) {
  let best = null;
  for (const c of hand) {
    const rest = hand.filter(x => x !== c);
    const d = deadwood(rest, jokers);
    const isJ = jokers.includes(c);
    // önce bitiş, jokerle bitiş daha iyi; jokeri bitmeden atma
    const score = d * 100 + (isJ ? (d === 0 ? -50 : 5000) : 0) - value(c);
    if (!best || score < best.score) best = { card: c, dead: d, score };
  }
  return best;
}

function bot(ctx, G, pid) {
  const hand = G.hands[pid];
  if (G.phase === 'draw') {
    const now = bestDiscard([...hand, '__'].filter(x => x !== '__'), G.jokers);   // mevcut el
    const cur = deadwood(hand, G.jokers);
    const evalWith = c => bestDiscard([...hand, c], G.jokers).dead;
    let choice = { type: 'drawDeck' };
    if (G.firstTurn && pid === G.order[0] && !G.indTaken) {
      if (G.jokers.includes(G.indicator) || evalWith(G.indicator) < cur - 4) choice = { type: 'takeIndicator' };
    }
    if (choice.type === 'drawDeck' && G.pile.length) {
      const top = G.pile[G.pile.length - 1];
      const after = evalWith(top);
      if (G.jokers.includes(top) || after === 0 || after < cur - 4) choice = { type: 'takePile' };
    }
    void now;
    action(ctx, G, pid, choice);
    if (G.over) return;
  }
  if (G.phase === 'discard' && G.turn === pid) {
    const b = bestDiscard(G.hands[pid], G.jokers);
    action(ctx, G, pid, { type: 'discard', card: b.card, finish: b.dead === 0 });
  }
}

function view(ctx, G, pid) {
  return {
    hand: G.hands[pid] ? G.hands[pid].slice() : null,
    hands: Object.fromEntries(G.order.map(id => [id, G.hands[id].length])),
    indicator: G.indicator, indTaken: G.indTaken, jokers: G.jokers,
    pileTop: G.pile[G.pile.length - 1] || null, pileCount: G.pile.length, deck: G.deck.length,
    phase: G.phase, canTakeInd: G.firstTurn && !G.indTaken && G.turn === G.order[0],
    drawn: G.drawn[pid] || null,
    reveal: G.over ? G.hands : null,
  };
}

function filterEvent(e, pid) {
  if (e.type === 'draw') { const o = { ...e }; if (e.pid !== pid) delete o.secret; return o; }
  return e;
}

/* ---------- İSTEMCİ ---------- */
let sel = null, order = [], orderKey = '', gapsAt = new Set();

// Eli perlere ayır (otomatik diz için): en az per dışı değeri veren per seti
function meldLayout(cards, jokers) {
  const js = cards.filter(c => jokers.includes(c)), real = cards.filter(c => !jokers.includes(c));
  const cands = [];
  // gruplar
  const byRank = {};
  real.forEach(c => (byRank[rankIdx(c)] = byRank[rankIdx(c)] || []).push(c));
  for (const r in byRank) {
    const uniq = []; const seen = new Set();
    byRank[r].forEach(c => { if (!seen.has(suitOf(c))) { seen.add(suitOf(c)); uniq.push(c); } });
    const subs = [[]]; uniq.forEach(x => subs.slice().forEach(sb => subs.push([...sb, x])));
    for (const sb of subs) if (sb.length) for (const size of [3, 4]) {
      const need = size - sb.length; if (need < 0 || need > js.length) continue;
      cands.push({ real: sb, need, seq: [...sb, ...Array(need).fill('*')] });
    }
  }
  // seriler (13 = yüksek As)
  for (const su of SUITS) {
    const have = {}; real.filter(c => suitOf(c) === su).forEach(c => { have[rankIdx(c)] = c; if (rankIdx(c) === 0) have[13] = c; });
    for (let st = 0; st <= 11; st++) for (let len = 3; st + len - 1 <= 13; len++) {
      const seq = [], rr = []; let need = 0;
      for (let k = st; k < st + len; k++) { const c = have[k]; if (c && !rr.includes(c)) { seq.push(c); rr.push(c); } else { seq.push('*'); need++; } }
      if (!rr.length || need > js.length) continue;
      cands.push({ real: rr, need, seq });
    }
  }
  let best = null;
  const go = (i, used, jUsed, chosen) => {
    const left = real.filter(c => !used.has(c));
    const jl = js.length - jUsed;
    const val = left.reduce((a, c) => a + value(c), 0) + (chosen.length ? 0 : jl * 10);
    if (!best || val < best.val || (val === best.val && chosen.length > best.melds.length)) best = { val, melds: chosen.slice() };
    for (let k = i; k < cands.length; k++) {
      const m = cands[k];
      if (m.need > jl || m.real.some(c => used.has(c))) continue;
      m.real.forEach(c => used.add(c)); chosen.push(m);
      go(k + 1, used, jUsed + m.need, chosen);
      chosen.pop(); m.real.forEach(c => used.delete(c));
    }
  };
  go(0, new Set(), 0, []);
  const jq = js.slice(), out = [], gaps = new Set();
  for (const m of best.melds) { gaps.add(out.length); m.seq.forEach(x => out.push(x === '*' ? jq.shift() : x)); }
  const used = new Set(out);
  const rest = U.sortCards(real.filter(c => !used.has(c)));
  if (rest.length || jq.length) gaps.add(out.length);
  out.push(...rest, ...jq);
  return { order: out, gaps };
}

function syncOrder(hand, key, jokers) {
  if (orderKey !== key) { orderKey = key; order = U.sortCards(hand); gapsAt = new Set(); }
  const set = new Set(hand);
  const before = order.length;
  order = order.filter(c => set.has(c));
  if (order.length !== before) gapsAt = new Set();
  hand.forEach(c => { if (!order.includes(c)) order.push(c); });
}

function skeleton() {
  if ($('#gameArea .bl')) return;
  $('#gameArea').innerHTML = `<div class="bl game-wrap">
    <div class="table"><div class="felt"></div><div id="seats"></div>
      <div class="center bl-center">
        <div class="bl-slot"><div id="blInd" class="ind-slot"></div><span class="mini-label" id="blIndLbl">Gösterge</span></div>
        <div class="bl-slot"><div id="blDeck" class="deck-stack clickable-zone"></div><span class="mini-label" id="blDeckN"></span></div>
        <div class="bl-slot"><div id="blPile" class="clickable-zone pile-slot"></div><span class="mini-label" id="blPileN">Atılan</span></div>
      </div>
      <div id="blJoker" class="joker-legend"></div>
    </div>
    <div id="handArea" class="hand-area"><div id="blHand" class="hand"></div></div>
  </div>`;
  $('#controls').innerHTML = `<button id="blAuto" class="btn small">🧩 Otomatik diz</button>
    <button id="blSort" class="btn small">↕ Sırala</button>
    <button id="blDiscard" class="btn small">⬆ At</button>
    <button id="blFinish" class="btn small primary">🌸 At ve Bit</button>`;
  let sortMode = 'rank';
  $('#blSort').onclick = () => {
    const s = SALON.S; if (!s || !s.game || !s.game.hand) return;
    sortMode = sortMode === 'rank' ? 'suit' : 'rank';
    const js = s.game.jokers, h = s.game.hand, rest = h.filter(c => !js.includes(c));
    order = [...(sortMode === 'rank' ? U.sortCards(rest) : rest.slice().sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || rankIdx(a) - rankIdx(b))), ...h.filter(c => js.includes(c))];
    gapsAt = new Set(); render(s, SALON);
  };
  $('#blAuto').onclick = () => {
    const s = SALON.S; if (!s || !s.game || !s.game.hand) return;
    const l = meldLayout(s.game.hand, s.game.jokers); order = l.order; gapsAt = l.gaps; render(s, SALON);
  };
  $('#blDiscard').onclick = () => tryDiscard(sel, false);
  $('#blFinish').onclick = () => tryDiscard(sel, true);
  // #gameArea kalıcı: dinleyici bir kez eklenir (yoksa ikinci elde dokunuşlar iki kez işlenir)
  if (!window['__ms_click_bloom'] && (window['__ms_click_bloom'] = true)) $('#gameArea').addEventListener('click', e => {
    if (suppressClick) return;
    const s = SALON.S; if (!s || !s.game || s.gameId !== 'bloom') return;
    const g = s.game, myTurn = s.turn === s.me && s.phase === 'playing';
    if (e.target.closest('#blDeck') && myTurn && g.phase === 'draw') return SALON.act({ type: 'drawDeck' });
    if (e.target.closest('#blPile') && myTurn && g.phase === 'draw' && g.pileTop) return SALON.act({ type: 'takePile' });
    if (e.target.closest('#blInd') && myTurn && g.canTakeInd) return SALON.act({ type: 'takeIndicator' });
    const c = e.target.closest('#blHand .card');
    if (c) {
      if (sel === c.dataset.cid && myTurn && g.phase === 'discard') { tryDiscard(sel, false); return; }
      sel = sel === c.dataset.cid ? null : c.dataset.cid; render(s, SALON);
    }
  });
  setupDrag();
}

function tryDiscard(card, finish) {
  const s = SALON.S; if (!s || !card) return;
  const g = s.game;
  if (s.turn !== s.me || s.phase !== 'playing') { U.toast('Sıra sende değil'); return; }
  if (g.phase !== 'discard') { U.toast('Önce bir kart çekmelisin'); return; }
  if (finish && deadwood(g.hand.filter(c => c !== card), g.jokers) !== 0) { U.toast('❌ Bitemezsin – elin henüz per olmadı'); return; }
  SALON.act({ type: 'discard', card, finish: !!finish });
  sel = null;
}

/* Sürükle-bırak: elde sırala, ortaya at, kapalı desteye bırakıp bit, desteden/atılandan çekip ele bırak */
let drag = null, suppressClick = false;
function setupDrag() {
  if (setupDrag.done) return; setupDrag.done = true;
  const area = $('#gameArea');
  area.addEventListener('pointerdown', e => {
    const s = SALON.S; if (!s || !s.game || s.gameId !== 'bloom' || !s.game.hand) return;
    const card = e.target.closest('#blHand .card');
    const src = !card && e.target.closest('#blDeck, #blPile, #blInd');
    if (!card && !src) return;
    drag = { kind: card ? 'hand' : 'draw', cid: card && card.dataset.cid, src: src && src.id, el: card || src.querySelector('.card') || src, x0: e.clientX, y0: e.clientY, moved: false };
    if (card) e.preventDefault();
  });
  area.addEventListener('pointermove', e => {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 8) return;
    const s = SALON.S, g = s.game, myTurn = s.turn === s.me && s.phase === 'playing';
    if (!drag.moved) {
      if (drag.kind === 'draw') {
        const ok = myTurn && g.phase === 'draw' && (drag.src === 'blDeck' ? g.deck > 0 : drag.src === 'blPile' ? !!g.pileTop : g.canTakeInd);
        if (!ok) { drag = null; return; }
      }
      drag.moved = true;
      drag.ghost = drag.el.cloneNode(true);
      drag.ghost.classList.add('drag-ghost'); drag.ghost.classList.remove('selected', 'glow');
      drag.ghost.style.margin = '0';
      document.body.appendChild(drag.ghost);
      if (drag.kind === 'hand') drag.el.classList.add('dragging');
      document.body.classList.add('bl-dragging', drag.kind === 'hand' ? 'drag-hand' : 'drag-draw');
      $('#blDeck').classList.toggle('finish-target', drag.kind === 'hand' && myTurn && g.phase === 'discard');
    }
    drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = e.clientY + 'px';
    $$('.drop-hover').forEach(x => x.classList.remove('drop-hover'));
    const t = dropTarget(e.clientX, e.clientY); if (t && t.zone) t.zone.classList.add('drop-hover');
  });
  const finish = e => {
    if (!drag) return;
    const d = drag; drag = null;
    $$('.drop-hover').forEach(x => x.classList.remove('drop-hover'));
    document.body.classList.remove('bl-dragging', 'drag-hand', 'drag-draw');
    $('#blDeck') && $('#blDeck').classList.remove('finish-target');
    if (!d.moved) return;
    if (d.ghost) d.ghost.remove();
    d.el.classList.remove('dragging');
    suppressClick = true; setTimeout(() => suppressClick = false, 0);
    const s = SALON.S; if (!s || !s.game) return;
    const t = dropTarget(e.clientX, e.clientY);
    if (d.kind === 'draw') {
      if (t && t.kind === 'hand') SALON.act({ type: d.src === 'blDeck' ? 'drawDeck' : d.src === 'blPile' ? 'takePile' : 'takeIndicator' });
      return;
    }
    if (!t) return;
    if (t.kind === 'deck') return tryDiscard(d.cid, true);          // kapalı kartlara bırak = bit
    if (t.kind === 'pile') return tryDiscard(d.cid, false);
    if (t.kind === 'hand') {                                        // elde yer değiştir
      const cards = [...$$('#blHand .card')].filter(c => c.dataset.cid !== d.cid);
      let idx = cards.findIndex(c => { const r = c.getBoundingClientRect(); return e.clientX < r.left + r.width / 2; });
      if (idx < 0) idx = cards.length;
      const rest = order.filter(c => c !== d.cid);
      const before = idx < cards.length ? cards[idx].dataset.cid : null;
      const at = before ? rest.indexOf(before) : rest.length;
      rest.splice(at, 0, d.cid);
      order = rest; gapsAt = new Set();
      render(s, SALON);
    }
  };
  area.addEventListener('pointerup', finish);
  area.addEventListener('pointercancel', () => {
    if (!drag) return;
    if (drag.ghost) drag.ghost.remove();
    drag.el.classList && drag.el.classList.remove('dragging');
    document.body.classList.remove('bl-dragging', 'drag-hand', 'drag-draw');
    drag = null;
  });
}
function dropTarget(x, y) {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el.classList && el.classList.contains('drag-ghost')) continue;
    if (!el.closest) continue;
    let z;
    if ((z = el.closest('#blDeck'))) return { kind: 'deck', zone: z };
    if ((z = el.closest('#blPile'))) return { kind: 'pile', zone: z };
    if ((z = el.closest('#handArea'))) return { kind: 'hand', zone: z };
  }
  return null;
}

function render(s, api) {
  skeleton();
  const g = s.game;
  $('#seats').innerHTML = U.seatsHTML(s, api, s.order, {
    info: (id, me) => `${me ? '' : U.backsHTML(g.reveal ? 0 : g.hands[id], 8)}${g.reveal && !me ? `<div class="reveal">${U.sortCards(g.reveal[id]).map(c => `<i class="${U.isRed(c) ? 'r' : ''}">${cardName(c)}</i>`).join(' ')}</div>` : ''}`,
  });
  const myTurn = s.phase === 'playing' && s.turn === s.me && !s.prefs.autoplay;
  $('#blInd').innerHTML = cardHTML(g.indicator, '', g.indTaken ? 'taken' : (myTurn && g.canTakeInd ? 'glow' : '')) + (g.indTaken ? '<div class="strike"></div>' : '');
  $('#blIndLbl').textContent = g.indTaken ? 'Gösterge (alındı)' : (g.canTakeInd ? 'Gösterge · alınabilir' : 'Gösterge');
  $('#blJoker').innerHTML = `🃏 Joker: ${g.jokers.map(c => `<b class="${U.isRed(c) ? 'r' : ''}">${cardName(c)}</b>`).join(' ')}`;
  $('#blDeck').innerHTML = (g.deck ? cardHTML(null, '', myTurn && g.phase === 'draw' ? 'glow' : '') : '<div class="empty-slot">Boş</div>') + '<div class="finish-hint">🌸 Bitirmek için bırak</div>';
  $('#blDeckN').textContent = g.deck + ' kart';
  $('#blPile').innerHTML = g.pileTop ? cardHTML(g.pileTop, '', myTurn && g.phase === 'draw' ? 'glow' : '') : '<div class="empty-slot">Boş</div>';
  $('#blPileN').textContent = g.pileCount ? 'Atılan (' + g.pileCount + ')' : 'Atılan';

  const el = $('#blHand');
  if (!g.hand) { el.innerHTML = '<div class="hand-empty">👀 İzleyicisin</div>'; $('#controls').classList.add('hidden-ctl'); return; }
  $('#controls').classList.remove('hidden-ctl');
  if (sel && !g.hand.includes(sel)) sel = null;
  syncOrder(g.hand, s.round + ':' + (s.code || ''), g.jokers);
  const hand = order;
  const w = U.cardW(), extra = gapsAt.size ? 10 : 0;
  const gap = U.fitGap(hand.length, $('#handArea').clientWidth - 24 - extra * gapsAt.size, w, 6, 22);
  el.innerHTML = hand.map((c, i) => cardHTML(c, `style="margin-left:${i ? gap + (gapsAt.has(i) ? extra : 0) : 0}px"`,
    [g.jokers.includes(c) ? 'joker' : '', c === sel ? 'selected' : '', c === g.drawn ? 'new-card' : ''].join(' '))).join('');
  const canDiscard = myTurn && g.phase === 'discard' && !!sel;
  $('#blDiscard').disabled = !canDiscard;
  const canFinish = canDiscard && deadwood(g.hand.filter(c => c !== sel), g.jokers) === 0;
  $('#blFinish').disabled = !canFinish;
  $('#blFinish').classList.toggle('pulse', canFinish);
}

function status(s, api) {
  const g = s.game;
  if (!g.hand) return '👀 İzliyorsun';
  if (s.turn !== s.me) return 'Sıra: <b>' + esc(api.name(s.turn)) + '</b>';
  if (g.phase === 'draw') return '<b>Sıra sende!</b> Desteden ya da atılan karttan çek' + (g.canTakeInd ? ' (göstergeyi de alabilirsin)' : '');
  const dead = deadwood(g.hand, g.jokers);
  const anyFinish = g.hand.some(c => deadwood(g.hand.filter(x => x !== c), g.jokers) === 0);
  return anyFinish ? '<b>Bitebilirsin!</b> Atılacak kartı kapalı destenin üstüne sürükle ya da seç → "At ve Bit"' : `<b>Bir kart seç ve at</b> · Per dışı: ${dead}`;
}

async function animate(events, s, prev, api) {
  for (const e of events) {
    if (e.type === 'draw') {
      const srcEl = e.src === 'drawDeck' ? $('#blDeck') : e.src === 'takePile' ? $('#blPile') : $('#blInd');
      const to = e.pid === s.me ? U.rect($('#handArea')) : U.rect(api.seatEl(e.pid));
      const html = cardHTML(e.pid === s.me ? e.secret : e.card);
      await U.fly(U.rect(srcEl), to, html, { duration: 420, scaleTo: e.pid === s.me ? 1 : 0.5 });
      if (e.src === 'takeIndicator') U.toast('🃏 ' + api.name(e.pid, s) + ' göstergeyi aldı');
    } else if (e.type === 'discard') {
      const mine = e.pid === s.me ? $(`#blHand .card[data-cid="${e.card}"]`) : null;
      const from = U.rect(mine) || U.rect(api.seatEl(e.pid));
      if (mine) mine.style.visibility = 'hidden';
      await U.fly(from, U.rect($('#blPile')), cardHTML(e.card), { duration: 420 });
      $('#blPile').innerHTML = cardHTML(e.card);
    } else if (e.type === 'bend' && e.finisher) {
      U.bigText(e.joker ? 'JOKERLE BİTTİ! ✕' : 'BİTTİ! /', 'bloom');
      await U.sleep(900);
    }
  }
}

GAMES.bloom = {
  meta: {
    id: 'bloom', title: 'Bloom', icon: '🌸', min: 2, max: 6, turnMs: 40000, botDelay: 1100, lowWins: true,
    desc: '7 kart. Açılan kartın rengindeki Aslar joker. 3/4\'lü ve sıralı perlerle ya da 7 kartın hepsi tek sıra olunca bitir. Bitene −10 (/), jokerle bitene −20 (✕); diğerlerine per dışı kartların toplamı. En az puan kazanır.',
    columns: [{ k: 'points', label: 'Puan' }, { k: 'marks', label: 'Çizik', type: 'marks', title: '/ = −10, ✕ = −20' }, { k: 'wins', label: '🌸', title: 'Bitirme sayısı' }],
    scoreNote: 'En az puan kazanır. / = bitti (−10), ✕ = jokerle bitti (−20).',
  },
  start, turn: G => G.over ? null : G.turn, action, bot, view, filterEvent,
  client: { render, animate, status },
  deadwood, _meldLayout: meldLayout,
};
})();
