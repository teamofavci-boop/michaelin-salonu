/* ===================== OKEY =====================
   106 taş: 4 renk × 1-13 × 2 + 2 sahte okey. Gösterge taşının bir üstü (aynı renk) OKEY'dir (joker).
   Başlayan 15, diğerleri 14 taş alır. Sıra: ortadan ya da soldaki oyuncunun attığı taştan çek, bir taş at.
   14 taşı perlere (aynı renk ardışık seri ya da farklı renk aynı sayı grubu) dizip son taşı atarak bitir; ya da 7 çift.
   Herkes 20 puanla başlar. Biri bitince diğerleri −2 (okey atarak ya da çiftle −4, ikisi birden −8).
   Eşli oyunda karşılıklı oturanlar takımdır; bitirenin takım arkadaşı puan kaybetmez.
*/
(() => {
'use strict';
const { $, $$, esc, shuffle } = U;
const COLORS = ['r', 'y', 'b', 'k'];                    // kırmızı, sarı, mavi, siyah
const COLOR_NAME = { r: 'Kırmızı', y: 'Sarı', b: 'Mavi', k: 'Siyah' };

const tColor = t => t[0];
const tNum = t => t[0] === 'F' ? 0 : parseInt(t.slice(1), 10);
const isFake = t => t[0] === 'F';

function buildTiles() {
  const t = [];
  for (const c of COLORS) for (let n = 1; n <= 13; n++) { t.push(c + n + '_a'); t.push(c + n + '_b'); }
  t.push('F_a', 'F_b');
  return t;
}
const okeyOf = ind => ({ c: tColor(ind), n: tNum(ind) % 13 + 1 });
const isOkeyTile = (t, ok) => !isFake(t) && tColor(t) === ok.c && tNum(t) === ok.n;
// Sahte okey, okey taşının yerine geçer (normal taş gibi)
const eff = (t, ok) => isFake(t) ? { c: ok.c, n: ok.n } : { c: tColor(t), n: tNum(t) };

/* ---------- ÇÖZÜCÜ: per dışında kalan en az taş sayısı ---------- */
function uncovered(tiles, ok) {
  let J = 0; const real = [];
  for (const t of tiles) { if (isOkeyTile(t, ok)) J++; else { const e = eff(t, ok); real.push(e.c + e.n); } }
  real.sort((a, b) => (+a.slice(1)) - (+b.slice(1)) || a.localeCompare(b));
  const memo = new Map();
  const solve = (rest, j, meld) => {
    if (!rest.length) return (j && !meld) ? j : 0;
    const key = rest.join(',') + '|' + j + (meld ? '+' : '');
    if (memo.has(key)) return memo.get(key);
    const c = rest[0], col = c[0], n = +c.slice(1), others = rest.slice(1);
    let best = 1 + solve(others, j, meld);
    if (best === 0) { memo.set(key, 0); return 0; }
    // grup
    const same = []; const seen = new Set([col]);
    others.forEach(x => { if (+x.slice(1) === n && !seen.has(x[0])) { seen.add(x[0]); same.push(x); } });
    const subs = [[]];
    same.forEach(x => subs.slice().forEach(s => subs.push([...s, x])));
    for (const sub of subs) for (const size of [3, 4]) {
      const need = size - 1 - sub.length;
      if (need < 0 || need > j) continue;
      const nr = others.slice(); sub.forEach(x => nr.splice(nr.indexOf(x), 1));
      best = Math.min(best, solve(nr, j - need, true));
    }
    // seri (c serideki ilk gerçek taş; öncesinde okey olabilir). 13'ten sonra 1 gelebilir (12-13-1).
    for (let lead = 0; lead <= j; lead++) {
      const st = n - lead; if (st < 1) continue;
      for (let len = Math.max(3, lead + 1); st + len - 1 <= 14; len++) {
        let jj = j - lead, nr = others.slice(), okk = jj >= 0;
        for (let k = lead + 1; k < len && okk; k++) {
          const want = st + k === 14 ? 1 : st + k;
          const idx = nr.indexOf(col + want);
          if (idx >= 0) nr.splice(idx, 1); else if (jj > 0) jj--; else okk = false;
        }
        if (okk) best = Math.min(best, solve(nr, jj, true));
      }
    }
    if (n === 1) {                      // 1'i serinin sonunda (… 12, 13, 1) kullan
      for (let len = 3; len <= 13; len++) {
        let jj = j, nr = others.slice(), okk = true;
        for (let v = 14 - len + 1; v <= 13 && okk; v++) {
          const idx = nr.indexOf(col + v);
          if (idx >= 0) nr.splice(idx, 1); else if (jj > 0) jj--; else okk = false;
        }
        if (okk) best = Math.min(best, solve(nr, jj, true));
      }
    }
    memo.set(key, best);
    return best;
  };
  return solve(real, J, false);
}

function isPairsWin(tiles, ok) {
  if (tiles.length !== 14) return false;
  let J = 0; const cnt = {};
  for (const t of tiles) { if (isOkeyTile(t, ok)) J++; else { const e = eff(t, ok); const k = e.c + e.n; cnt[k] = (cnt[k] || 0) + 1; } }
  let pairs = 0, singles = 0;
  for (const k in cnt) { pairs += Math.floor(cnt[k] / 2); singles += cnt[k] % 2; }
  const use = Math.min(J, singles);
  return pairs + use + Math.floor((J - use) / 2) >= 7 && singles - use === 0;
}

// Bitiş türü: null | 'normal' | 'pairs'
function winType(tiles, ok) {
  if (tiles.length !== 14) return null;
  if (uncovered(tiles, ok) === 0) return 'normal';
  if (isPairsWin(tiles, ok)) return 'pairs';
  return null;
}

/* ---------- HOST ---------- */
function start(ctx, order) {
  const tiles = shuffle(buildTiles());
  const ii = tiles.findIndex(t => !isFake(t));
  const indicator = tiles.splice(ii, 1)[0];
  const hands = {};
  order.forEach((id, i) => hands[id] = tiles.splice(0, i === 0 ? 15 : 14));
  const G = {
    order, deck: tiles, hands, indicator, okey: okeyOf(indicator), discards: {}, turn: order[0], phase: 'discard',
    step: 0, over: false, team: ctx.teams ? ctx.teams(order) : null, drawn: {},
  };
  order.forEach(id => G.discards[id] = []);
  ctx.ev({ type: 'deal' });
  return G;
}
const prevOf = (G, pid) => G.order[(G.order.indexOf(pid) - 1 + G.order.length) % G.order.length];
const nextOf = (G, pid) => G.order[(G.order.indexOf(pid) + 1) % G.order.length];

function action(ctx, G, pid, a) {
  if (G.over || G.turn !== pid) return false;
  const hand = G.hands[pid];
  if (G.phase === 'draw') {
    let tile, src = a.type;
    if (a.type === 'drawDeck') {
      if (!G.deck.length) { endRound(ctx, G, null, null, false); return true; }
      tile = G.deck.shift();
    } else if (a.type === 'drawLeft') {
      const pile = G.discards[prevOf(G, pid)];
      if (!pile.length) return false;
      tile = pile.pop();
    } else return false;
    hand.push(tile); G.drawn[pid] = tile;
    G.phase = 'discard'; G.step++;
    ctx.ev({ type: 'draw', pid, src, from: src === 'drawLeft' ? prevOf(G, pid) : null, tile: src === 'drawLeft' ? tile : null, secret: tile });
    return true;
  }
  if (G.phase === 'discard' && a.type === 'discard') {
    const i = hand.indexOf(a.tile);
    if (i < 0) return false;
    const rest = hand.filter((_, k) => k !== i);
    let wt = null;
    if (a.finish) { wt = winType(rest, G.okey); if (!wt) return false; }
    hand.splice(i, 1);
    G.step++;
    delete G.drawn[pid];
    if (a.finish) {
      ctx.ev({ type: 'finish', pid, tile: a.tile });
      endRound(ctx, G, pid, wt, isOkeyTile(a.tile, G.okey));
      return true;
    }
    G.discards[pid].push(a.tile);
    ctx.ev({ type: 'discard', pid, tile: a.tile });
    G.turn = nextOf(G, pid); G.phase = 'draw';
    return true;
  }
  return false;
}

function endRound(ctx, G, winner, wt, okeyThrow) {
  G.over = true; G.turn = null; G.winner = winner;
  let pen = 2; if (wt === 'pairs') pen *= 2; if (okeyThrow) pen *= 2;
  const deltas = {};
  G.order.forEach(id => {
    const mate = G.team && winner && G.team[id] === G.team[winner];
    deltas[id] = { points: (!winner || id === winner || mate) ? 0 : -pen, wins: (id === winner || mate) ? 1 : 0 };
  });
  ctx.ev({ type: 'oend', winner, wt, okeyThrow, hands: G.hands });
  const how = !winner ? '' : (wt === 'pairs' ? 'çiftten' : 'perlerle') + (okeyThrow ? ', okey atarak' : '');
  const rows = G.order.map(id => ({
    pid: id, cls: deltas[id].wins ? 'win' : '',
    label: `${id === winner ? '🏆 ' : ''}${esc(ctx.name(id))}${G.team ? ` <small class="team t${G.team[id]}">${G.team[id] ? 'B' : 'A'} takımı</small>` : ''}`,
    value: deltas[id].points ? String(deltas[id].points) : '0',
  }));
  const winners = G.order.filter(id => deltas[id].wins);
  const titleFor = {}; winners.forEach(w => titleFor[w] = w === winner ? `🏆 Bitirdin! (${how})` : '🏆 Takım arkadaşın bitirdi!');
  ctx.end({
    deltas, rows, winners, titleFor,
    title: winner ? `🏆 ${esc(ctx.name(winner))} bitirdi (${how})` : 'Ortada taş kalmadı – el berabere',
    hero: `<div class="end-emoji">🀄</div>`,
  });
}

// Bot: soldan alınan taş eli iyileştiriyorsa al; en işe yaramaz taşı at; bitebiliyorsa bit
function evalDiscard(hand, ok) {
  let best = null;
  for (const t of new Set(hand)) {
    const rest = hand.slice(); rest.splice(rest.indexOf(t), 1);
    const wt = winType(rest, ok);
    const isOk = isOkeyTile(t, ok);
    const unc = wt ? 0 : uncovered(rest, ok);
    let score = unc * 100 + (isOk ? (wt ? -60 : 5000) : 0) + (wt === 'pairs' ? -20 : 0) - isolation(t, rest, ok) * 0;
    score -= isolation(t, rest, ok) === 0 ? 3 : 0;          // yalnız taşı atmayı tercih et
    if (!best || score < best.score) best = { tile: t, unc, wt, score };
  }
  return best;
}
function isolation(t, hand, ok) {
  if (isOkeyTile(t, ok)) return 99;
  const e = eff(t, ok); let s = 0;
  for (const x of hand) {
    if (x === t || isOkeyTile(x, ok)) continue;
    const f = eff(x, ok);
    if (f.c === e.c && Math.abs(f.n - e.n) <= 2 && f.n !== e.n) s++;
    if (f.n === e.n && f.c !== e.c) s++;
  }
  return s;
}

function bot(ctx, G, pid) {
  const hand = G.hands[pid];
  if (G.phase === 'draw') {
    const left = G.discards[prevOf(G, pid)];
    let choice = { type: 'drawDeck' };
    if (left.length) {
      const top = left[left.length - 1];
      const cur = evalDiscard(hand.concat(['__x']).filter(x => x !== '__x').length ? hand : hand, G.okey);
      const curUnc = uncovered(hand, G.okey);
      const withTop = evalDiscard([...hand, top], G.okey);
      if (isOkeyTile(top, G.okey) || withTop.wt || withTop.unc < curUnc) choice = { type: 'drawLeft' };
      void cur;
    }
    action(ctx, G, pid, choice);
    if (G.over) return;
  }
  if (G.phase === 'discard' && G.turn === pid) {
    const b = evalDiscard(G.hands[pid], G.okey);
    action(ctx, G, pid, { type: 'discard', tile: b.tile, finish: !!b.wt });
  }
}

function view(ctx, G, pid) {
  return {
    hand: G.hands[pid] ? G.hands[pid].slice() : null,
    hands: Object.fromEntries(G.order.map(id => [id, G.hands[id].length])),
    discards: Object.fromEntries(G.order.map(id => [id, G.discards[id].slice(-1)[0] || null])),
    discardN: Object.fromEntries(G.order.map(id => [id, G.discards[id].length])),
    indicator: G.indicator, okey: G.okey, deck: G.deck.length, phase: G.phase,
    left: G.hands[pid] ? prevOf(G, pid) : null, team: G.team, drawn: G.drawn[pid] || null,
    reveal: G.over ? G.hands : null, winner: G.winner || null,
  };
}
function filterEvent(e, pid) {
  if (e.type === 'draw' && e.pid !== pid) { const o = { ...e }; delete o.secret; return o; }
  return e;
}

/* ---------- İSTEMCİ ---------- */
function tileHTML(t, ok, extra = '', cls = '') {
  if (!t) return `<div class="tile back ${cls}" ${extra}></div>`;
  if (isFake(t)) return `<div class="tile fake ${cls}" data-tid="${t}" ${extra}><span class="tn">★</span><span class="td">sahte</span></div>`;
  const okc = ok && isOkeyTile(t, ok);
  return `<div class="tile c-${tColor(t)}${okc ? ' okey' : ''} ${cls}" data-tid="${t}" ${extra}><span class="tn">${tNum(t)}</span><span class="td">●</span>${okc ? '<span class="okb">OK</span>' : ''}</div>`;
}

let rack = new Array(30).fill(null), rackHandKey = '', sel = null;
const SLOTS = 30;
const ROW = () => 15;

function syncRack(hand) {
  const set = new Set(hand);
  for (let i = 0; i < SLOTS; i++) if (rack[i] && !set.has(rack[i])) rack[i] = null;
  const placed = new Set(rack.filter(Boolean));
  for (const t of hand) if (!placed.has(t)) {
    let i = rack.findIndex((x, k) => !x && k >= ROW());          // yeni taş alt sıraya
    if (i < 0) i = rack.findIndex(x => !x);
    rack[i] = t;
  }
}

/* En iyi per dizilişi: seri (aynı renk ardışık, 12-13-1 dahil) ve grup (farklı renk aynı sayı)
   birleşimlerinden, per dışında en az taş kalanı seçer. Okeyler joker olarak kullanılır. */
function bestMelds(tiles, ok) {
  let J = 0; const real = [];
  for (const t of tiles) { if (isOkeyTile(t, ok)) J++; else { const e = eff(t, ok); real.push(e.c + e.n); } }
  real.sort((x, y) => (+x.slice(1)) - (+y.slice(1)) || x.localeCompare(y));
  const memo = new Map();
  const better = (a, b) => !b || a.left < b.left || (a.left === b.left && a.jUsed < b.jUsed);
  const solve = (rest, j) => {
    if (!rest.length) return { left: 0, jUsed: 0, melds: [] };
    const key = rest.join(',') + '|' + j;
    if (memo.has(key)) return memo.get(key);
    const c = rest[0], col = c[0], n = +c.slice(1), others = rest.slice(1);
    let r0 = solve(others, j);
    let best = { left: r0.left + 1, jUsed: r0.jUsed, melds: r0.melds, single: c };
    const tryMeld = (meld, nr, jj) => {
      const r = solve(nr, jj);
      const cand = { left: r.left, jUsed: r.jUsed + (j - jj), melds: [meld, ...r.melds] };
      if (better(cand, best)) best = cand;
    };
    // grup
    const same = []; const seen = new Set([col]);
    others.forEach(x => { if (+x.slice(1) === n && !seen.has(x[0])) { seen.add(x[0]); same.push(x); } });
    const subs = [[]]; same.forEach(x => subs.slice().forEach(sb => subs.push([...sb, x])));
    for (const sb of subs) for (const size of [3, 4]) {
      const need = size - 1 - sb.length; if (need < 0 || need > j) continue;
      const nr = others.slice(); sb.forEach(x => nr.splice(nr.indexOf(x), 1));
      tryMeld([c, ...sb, ...Array(need).fill('*')], nr, j - need);
    }
    // seri: c'den önce okey olabilir; 13'ten sonra 1 gelebilir
    for (let lead = 0; lead <= j; lead++) {
      const st = n - lead; if (st < 1) continue;
      for (let len = Math.max(3, lead + 1); st + len - 1 <= 14; len++) {
        let jj = j - lead, nr = others.slice(), okk = true; const meld = Array(lead).fill('*').concat([c]);
        for (let k = lead + 1; k < len && okk; k++) {
          const want = st + k === 14 ? 1 : st + k, idx = nr.indexOf(col + want);
          if (idx >= 0) { nr.splice(idx, 1); meld.push(col + want); } else if (jj > 0) { jj--; meld.push('*'); } else okk = false;
        }
        if (okk) tryMeld(meld, nr, jj);
      }
    }
    if (n === 1) for (let len = 3; len <= 13; len++) {             // ... 12, 13, 1
      let jj = j, nr = others.slice(), okk = true; const meld = [];
      for (let v = 14 - len + 1; v <= 13 && okk; v++) {
        const idx = nr.indexOf(col + v);
        if (idx >= 0) { nr.splice(idx, 1); meld.push(col + v); } else if (jj > 0) { jj--; meld.push('*'); } else okk = false;
      }
      if (okk) { meld.push(c); tryMeld(meld, nr, jj); }
    }
    memo.set(key, best);
    return best;
  };
  const res = solve(real, J);
  // kodları taşlara geri çevir
  const pool = {}, jokers = [];
  for (const t of tiles) { if (isOkeyTile(t, ok)) jokers.push(t); else { const e = eff(t, ok); (pool[e.c + e.n] = pool[e.c + e.n] || []).push(t); } }
  const melds = res.melds.map(m => m.map(code => code === '*' ? jokers.shift() : pool[code].shift()));
  const left = [].concat(...Object.values(pool)).sort((x, y) => COLORS.indexOf(eff(x, ok).c) - COLORS.indexOf(eff(y, ok).c) || eff(x, ok).n - eff(y, ok).n);
  return { melds, left: [...left, ...jokers] };
}

function arrange(hand, ok, mode) {
  rack = new Array(SLOTS).fill(null);
  const R = ROW();
  let groups;
  if (mode === 'pairs') {
    const okeys = hand.filter(t => isOkeyTile(t, ok)), rest = hand.filter(t => !isOkeyTile(t, ok));
    const key = t => { const e = eff(t, ok); return e.c + e.n; };
    const by = {}; rest.forEach(t => (by[key(t)] = by[key(t)] || []).push(t));
    const pairs = [], singles = [];
    Object.values(by).forEach(arr => { while (arr.length >= 2) pairs.push(arr.splice(0, 2)); singles.push(...arr); });
    singles.sort((x, y) => COLORS.indexOf(eff(x, ok).c) - COLORS.indexOf(eff(y, ok).c) || eff(x, ok).n - eff(y, ok).n);
    singles.forEach(t => { if (okeys.length) pairs.push([t, okeys.shift()]); });
    groups = [...pairs, ...singles.filter(t => !pairs.some(p => p.includes(t))).map(t => [t]), ...okeys.map(t => [t])];
  } else {
    const b = bestMelds(hand, ok);
    groups = [...b.melds, ...(b.left.length ? [b.left] : [])];
  }
  // yerleştir: perler arasında bir boşluk; per sıraya sığmıyorsa alt sıraya geçir
  const total = groups.reduce((a, g) => a + g.length, 0);
  let gapsLeft = SLOTS - total;
  let pos = 0;
  for (const g of groups) {
    const room = R - (pos % R);
    if (g.length <= R && g.length > room && pos % R !== 0 && gapsLeft >= room) { gapsLeft -= room; pos += room; }
    for (const t of g) { if (pos >= SLOTS) pos = rack.findIndex(x => !x); rack[pos++] = t; }
    if (pos % R !== 0 && gapsLeft > 0) { pos++; gapsLeft--; }
  }
}

function skeleton() {
  if ($('#gameArea .ok')) return;
  $('#gameArea').innerHTML = `<div class="ok game-wrap">
    <div class="table ok-table"><div class="felt"></div><div id="seats"></div>
      <div id="okCenter" class="center ok-center">
        <div class="ok-slot"><div id="okDeck" class="ok-deck clickable-zone"></div><span class="mini-label" id="okDeckN"></span></div>
        <div class="ok-slot"><div id="okInd"></div><span class="mini-label">Gösterge</span></div>
        <div class="finish-hint">🏁 Bitirmek için buraya bırak</div>
      </div>
      <div id="okDiscards"></div>
    </div>
    <div class="ok-tools">
      <button class="btn tool" data-arr="auto">🧩 Otomatik diz</button>
      <button class="btn tool" data-arr="pairs">👯 Çift diz</button>
      <button id="okDiscardBtn" class="btn tool">⬇ At</button>
      <button id="okFinishBtn" class="btn tool primary">🏁 Bitir</button>
    </div>
    <div class="rack-wrap"><div id="okRack" class="rack"></div></div>
  </div>`;
  $('#controls').innerHTML = '';
  $('#gameArea .ok-tools').addEventListener('click', e => {
    const b = e.target.closest('[data-arr]');
    const s = SALON.S;
    if (b && s && s.game && s.game.hand) { arrange(s.game.hand, s.game.okey, b.dataset.arr); render(s, SALON); }
  });
  $('#okDiscardBtn').onclick = () => doDiscard(sel, false);
  $('#okFinishBtn').onclick = () => {
    if (sel) return doDiscard(sel, true);
    const s = SALON.S, g = s && s.game;                // seçim yoksa bitiren taşı kendisi bulsun
    const t = g && g.hand && g.hand.find(x => winType(g.hand.filter(y => y !== x), g.okey));
    if (t) doDiscard(t, true); else U.toast('❌ Bu taşlarla henüz bitemezsin');
  };
  // #gameArea kalıcı: dinleyici bir kez eklenir (yoksa ikinci elde dokunuşlar iki kez işlenir)
  if (!window['__ms_click_okey'] && (window['__ms_click_okey'] = true)) $('#gameArea').addEventListener('click', e => {
    if (suppressClick) return;
    const s = SALON.S; if (!s || !s.game || s.gameId !== 'okey') return;
    const g = s.game, myTurn = s.turn === s.me && s.phase === 'playing';
    if (e.target.closest('#okDeck') && myTurn && g.phase === 'draw') return SALON.act({ type: 'drawDeck' });
    if (e.target.closest('.ok-discard.can-take') && myTurn && g.phase === 'draw') return SALON.act({ type: 'drawLeft' });
    if (e.target.closest(`.ok-discard[data-dpid="${s.me}"]`) && sel) return doDiscard(sel, false);
    if (e.target.closest('#okCenter') && sel && g.phase === 'discard') return doDiscard(sel, true);
    const slot = e.target.closest('#okRack .slot');
    if (slot && sel && !slot.querySelector('.tile')) { moveTile(sel, +slot.dataset.slot); sel = null; render(s, SALON); }
  });
  setupDrag();
}

// Taşı yuvaya koy: yuva doluysa o sıradaki taşları kaydırarak araya sok
function moveTile(tid, to) {
  const from = rack.indexOf(tid); if (from < 0 || from === to) return;
  rack[from] = null;
  if (!rack[to]) { rack[to] = tid; return; }
  const R = ROW(), rowStart = Math.floor(to / R) * R, rowEnd = rowStart + R - 1;
  let gap = -1;
  for (let i = to + 1; i <= rowEnd; i++) if (!rack[i]) { gap = i; break; }
  if (gap >= 0) { for (let i = gap; i > to; i--) rack[i] = rack[i - 1]; rack[to] = tid; return; }
  for (let i = to - 1; i >= rowStart; i--) if (!rack[i]) { gap = i; break; }
  if (gap >= 0) { for (let i = gap; i < to; i++) rack[i] = rack[i + 1]; rack[to] = tid; return; }
  rack[from] = rack[to]; rack[to] = tid;                     // sıra dolu: yer değiştir
}

function doDiscard(tile, finish) {
  const s = SALON.S; if (!s || !tile) return;
  const g = s.game;
  if (s.turn !== s.me || s.phase !== 'playing') { U.toast('Sıra sende değil'); return; }
  if (g.phase !== 'discard') { U.toast('Önce taş çekmelisin'); return; }
  if (finish) {
    const rest = g.hand.filter(t => t !== tile);
    if (!winType(rest, g.okey)) { U.toast('❌ Bu taşlarla henüz bitemezsin'); return; }
  }
  SALON.act({ type: 'discard', tile, finish });
  sel = null;
}

/* Sürükle-bırak (dokunmatik + fare):
   istakada yer değiştir · sağdaki "At" yerine bırak = at · ortaya bırak = bit
   ortadaki desteden ya da soldakinin attığı taştan sürükleyip istakaya bırak = çek */
let drag = null, suppressClick = false, pendingSlot = null;
function setupDrag() {
  if (setupDrag.done) return; setupDrag.done = true;
  const area = $('#gameArea');
  area.addEventListener('pointerdown', e => {
    const s = SALON.S; if (!s || !s.game || s.gameId !== 'okey' || !s.game.hand) return;
    const tile = e.target.closest('#okRack .tile');
    const src = !tile && e.target.closest('#okDeck, .ok-discard.can-take');
    if (!tile && !src) return;
    e.preventDefault();
    drag = { kind: tile ? 'rack' : 'draw', tid: tile && tile.dataset.tid, src: src && (src.id === 'okDeck' ? 'drawDeck' : 'drawLeft'),
      el: tile || src.querySelector('.tile') || src, x0: e.clientX, y0: e.clientY, moved: false, ghost: null };
  });
  area.addEventListener('pointermove', e => {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 5) return;
    const s = SALON.S, g = s.game, myTurn = s.turn === s.me && s.phase === 'playing';
    if (!drag.moved) {
      if (drag.kind === 'draw' && !(myTurn && g.phase === 'draw')) { drag = null; return; }
      drag.moved = true;
      drag.ghost = drag.el.cloneNode(true); drag.ghost.classList.add('drag-ghost'); drag.ghost.classList.remove('glow', 'selected');
      document.body.appendChild(drag.ghost);
      if (drag.kind === 'rack') drag.el.classList.add('dragging');
      document.body.classList.add(drag.kind === 'rack' ? 'ok-drag-rack' : 'ok-drag-draw');
      $('#okCenter').classList.toggle('finish-target', drag.kind === 'rack' && myTurn && g.phase === 'discard');
    }
    drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = e.clientY + 'px';
    $$('.drop-hover').forEach(x => x.classList.remove('drop-hover'));
    const over = dropTarget(e.clientX, e.clientY, drag.kind); if (over) over.classList.add('drop-hover');
  });
  const cleanup = () => {
    $$('.drop-hover').forEach(x => x.classList.remove('drop-hover'));
    document.body.classList.remove('ok-drag-rack', 'ok-drag-draw');
    const c = $('#okCenter'); if (c) c.classList.remove('finish-target');
  };
  const end = e => {
    if (!drag) return;
    const d = drag; drag = null;
    cleanup();
    if (d.ghost) d.ghost.remove();
    d.el.classList && d.el.classList.remove('dragging');
    const s = SALON.S; if (!s || !s.game) return;
    if (!d.moved) { if (d.kind === 'rack') { sel = sel === d.tid ? null : d.tid; render(s, SALON); } return; }   // dokununca seç
    suppressClick = true; setTimeout(() => suppressClick = false, 0);
    const over = dropTarget(e.clientX, e.clientY, d.kind);
    if (!over) return;
    if (d.kind === 'draw') {
      if (over.classList.contains('slot') && !rack[+over.dataset.slot]) pendingSlot = +over.dataset.slot;
      return SALON.act({ type: d.src });
    }
    if (over.classList.contains('ok-discard')) return doDiscard(d.tid, false);
    if (over.id === 'okCenter') return doDiscard(d.tid, true);
    if (over.classList.contains('slot')) {
      moveTile(d.tid, +over.dataset.slot);
      sel = null;
      render(s, SALON);
    }
  };
  area.addEventListener('pointerup', end);
  area.addEventListener('pointercancel', () => {
    if (!drag) return;
    if (drag.ghost) drag.ghost.remove();
    drag.el.classList && drag.el.classList.remove('dragging');
    cleanup(); drag = null;
  });
}
function dropTarget(x, y, kind) {
  const me = SALON.S && SALON.S.me;
  for (const el of document.elementsFromPoint(x, y)) {
    if (!el.closest || (el.classList && el.classList.contains('drag-ghost'))) continue;
    if (kind === 'draw') {
      const sl = el.closest('#okRack .slot'); if (sl) return sl;
      const r = el.closest('#okRack'); if (r) return r;
      continue;
    }
    const t = el.closest(`#okRack .slot, #okCenter, .ok-discard[data-dpid="${me}"]`);
    if (t) return t;
  }
  return null;
}

// Her oyuncunun attığı taş kendi sağında: soldakinin attığı (alacağın) solunda, seninki sağında
function discardPos(side) {
  return { bottom: { x: 84, y: 80 }, left: { x: 16, y: 80 }, top: { x: 16, y: 20 }, right: { x: 84, y: 20 } }[side] || { x: 50, y: 50 };
}

function render(s, api) {
  skeleton();
  const g = s.game, ok = g.okey;
  const layout = U.seatLayout(s.order, s.me);
  $('#seats').innerHTML = U.seatsHTML(s, api, s.order, {
    cls: id => g.team ? 'team-' + g.team[id] : '',
    info: (id, me) => `<span class="seat-count">${g.hands[id]} taş</span>${g.team ? `<span class="team-tag t${g.team[id]}">${g.team[id] ? 'B' : 'A'}</span>` : ''}
      ${g.reveal && !me ? `<div class="reveal tiles-mini">${g.reveal[id].map(t => tileHTML(t, ok, '', 'mini')).join('')}</div>` : ''}`,
  });
  const myTurn = s.phase === 'playing' && s.turn === s.me && !s.prefs.autoplay;
  const canDiscard = myTurn && g.phase === 'discard';
  $('#okDiscards').innerHTML = layout.map(({ id, side }) => {
    const p = discardPos(side), top = g.discards[id];
    const mine = id === s.me, isLeft = id === g.left;
    const canTake = myTurn && g.phase === 'draw' && isLeft && top;
    const label = mine ? '⬇ At' : isLeft ? '⬆ Al' : '';
    return `<div class="ok-discard${mine ? ' mine' : ''}${isLeft ? ' left-pile' : ''}${canTake ? ' can-take' : ''}${mine && canDiscard ? ' active' : ''}" data-dpid="${id}" style="left:${p.x}%;top:${p.y}%">
      ${top ? tileHTML(top, ok) : '<div class="tile empty"></div>'}${g.discardN[id] > 1 ? `<span class="dn">${g.discardN[id]}</span>` : ''}${label ? `<span class="dl">${label}</span>` : ''}</div>`;
  }).join('');
  $('#okDeck').innerHTML = g.deck ? tileHTML(null, ok, '', myTurn && g.phase === 'draw' ? 'glow' : '') : '<div class="empty-slot">Bitti</div>';
  $('#okDeckN').textContent = g.deck + ' taş';
  $('#okInd').innerHTML = tileHTML(g.indicator, null) + `<div class="okey-is">Okey: <b class="c-${ok.c}">${COLOR_NAME[ok.c]} ${ok.n}</b></div>`;

  const rackEl = $('#okRack');
  if (!g.hand) { rackEl.innerHTML = '<div class="hand-empty">👀 İzleyicisin</div>'; return; }
  const key = s.round + ':' + s.gameId;
  if (rackHandKey !== key) { rackHandKey = key; rack = new Array(SLOTS).fill(null); arrange(g.hand, ok, 'auto'); }
  if (pendingSlot !== null) {                                  // sürükleyip bırakılan yere yerleştir
    const nw = g.hand.find(t => !rack.includes(t));
    if (nw && !rack[pendingSlot]) rack[pendingSlot] = nw;
    if (nw || g.phase !== 'draw') pendingSlot = null;
  }
  syncRack(g.hand);
  if (sel && !g.hand.includes(sel)) sel = null;
  rackEl.innerHTML = rack.map((t, i) => `<div class="slot" data-slot="${i}">${t ? tileHTML(t, ok, '', [t === sel ? 'selected' : '', t === g.drawn ? 'new-tile' : ''].join(' ')) : ''}</div>`).join('');
  $('#okDiscardBtn').disabled = !(canDiscard && sel);
  const canFinish = canDiscard && (sel ? !!winType(g.hand.filter(t => t !== sel), ok) : g.hand.some(t => winType(g.hand.filter(x => x !== t), ok)));
  $('#okFinishBtn').disabled = !canDiscard;
  $('#okFinishBtn').classList.toggle('pulse', !!canFinish);
}

function status(s, api) {
  const g = s.game;
  if (!g.hand) return '👀 İzliyorsun';
  if (s.turn !== s.me) return 'Sıra: <b>' + esc(api.name(s.turn)) + '</b>';
  if (g.phase === 'draw') return '<b>Sıra sende!</b> Ortadan ya da soldaki taştan çek (sürükleyip istakaya bırak)';
  const can = g.hand.some(t => winType(g.hand.filter(x => x !== t), g.okey));
  return can ? '<b>Bitebilirsin!</b> Taşı ortaya sürükle ya da "Bitir"e bas' : '<b>Bir taş at</b> (sağdaki "At" yerine sürükle)';
}

async function animate(events, s, prev, api) {
  const g = s.game;
  for (const e of events) {
    if (e.type === 'draw') {
      const from = e.src === 'drawDeck' ? U.rect($('#okDeck')) : U.rect($(`.ok-discard[data-dpid="${e.from}"]`));
      const to = e.pid === s.me ? U.rect($('#okRack')) : U.rect(api.seatEl(e.pid));
      await U.fly(from, to, tileHTML(e.pid === s.me ? e.secret : e.tile, g.okey), { duration: 380, scaleTo: e.pid === s.me ? 1 : 0.6 });
    } else if (e.type === 'discard') {
      const mine = e.pid === s.me ? $(`#okRack .tile[data-tid="${e.tile}"]`) : null;
      const from = U.rect(mine) || U.rect(api.seatEl(e.pid));
      if (mine) mine.style.visibility = 'hidden';
      const to = U.rect($(`.ok-discard[data-dpid="${e.pid}"]`));
      await U.fly(from, to, tileHTML(e.tile, g.okey), { duration: 380 });
    } else if (e.type === 'finish') {
      const from = e.pid === s.me ? U.rect($('#okRack')) : U.rect(api.seatEl(e.pid));
      await U.fly(from, U.rect($('#okCenter')), tileHTML(e.tile, g.okey), { duration: 450 });
    } else if (e.type === 'oend' && e.winner) {
      U.bigText(e.okeyThrow ? 'OKEY ATTI! 🀄' : e.wt === 'pairs' ? 'ÇİFTTEN BİTTİ!' : 'BİTTİ! 🀄', 'okey');
      await U.sleep(900);
    }
  }
}

GAMES.okey = {
  meta: {
    id: 'okey', title: 'Okey', icon: '🀄', min: 4, max: 4, fill: 4, seats: 4, teams: true, turnMs: 45000, botDelay: 1200,
    desc: '4 kişilik; eksik koltuklara bot oturur. Göstergenin bir üstü okeydir. Taşları seri/grup perlere dizip ya da 7 çift yapıp son taşı atarak bitir. Eşli oyunda karşılıklı oturanlar takımdır.',
    columns: [{ k: 'points', label: 'Puan', init: 20 }, { k: 'wins', label: '🏆', title: 'Kazanılan el' }],
    scoreNote: 'Herkes 20 ile başlar. Biri bitince diğerleri −2 (okey atarak ya da çiftle −4, ikisi birden −8).',
  },
  start, turn: G => G.over ? null : G.turn, action, bot, view, filterEvent,
  client: { render, animate, status },
  winType, uncovered, _best: bestMelds,
  teamReply: (G, bot, i) => i === 0 ? 7 : i === 1 ? (uncovered(G.hands[bot], G.okey) <= 2 ? 2 : 5) : i === 9 ? null : null,
};
})();
