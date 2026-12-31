/* Ortak yardımcılar: DOM, kartlar, animasyon */
(() => {
'use strict';
const U = {};
U.$ = (s, r = document) => r.querySelector(s);
U.$$ = (s, r = document) => [...r.querySelectorAll(s)];
U.sleep = ms => new Promise(r => setTimeout(r, ms));
U.esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
U.shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
U.rid = (n = 10) => { const c = 'abcdefghijklmnopqrstuvwxyz0123456789'; let s = ''; for (let i = 0; i < n; i++) s += c[Math.floor(Math.random() * c.length)]; return s; };
U.makeCode = () => { const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 5; i++) s += c[Math.floor(Math.random() * c.length)]; return s; };
U.pick = a => a[Math.floor(Math.random() * a.length)];
U.COLORS = ['#e74c3c', '#3498db', '#9b59b6', '#e67e22', '#1abc9c', '#e84393', '#f1c40f', '#2ecc71'];

/* ---------- İskambil ---------- */
U.SUITS = ['S', 'H', 'D', 'C'];
U.SUIT_SYM = { S: '♠', H: '♥', D: '♦', C: '♣' };
U.RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
U.rankOf = id => id.slice(1);
U.suitOf = id => id[0];
U.rankIdx = id => U.RANKS.indexOf(id.slice(1));       // A=0 ... K=12
U.isRed = id => id[0] === 'H' || id[0] === 'D';
U.deck52 = () => { const d = []; for (const s of U.SUITS) for (const r of U.RANKS) d.push(s + r); return d; };
U.cardName = c => U.rankOf(c) + U.SUIT_SYM[U.suitOf(c)];
U.sortCards = cards => cards.slice().sort((a, b) => U.rankIdx(a) - U.rankIdx(b) || U.SUITS.indexOf(a[0]) - U.SUITS.indexOf(b[0]));

U.cardHTML = (c, extra = '', cls = '') => {
  if (!c) return `<div class="card back ${cls}" ${extra}></div>`;
  const r = U.rankOf(c), su = U.suitOf(c), red = U.isRed(c), isK = r === 'K', isJ = r === 'J', isQ = r === 'Q';
  const center = isK ? '♚' : isQ ? '♛' : isJ ? '♝' : U.SUIT_SYM[su];
  const face = (isK || isQ || isJ) ? ' face-card' : '';
  return `<div class="card face${red ? ' red' : ''}${isK ? ' king-card' : ''}${face} ${cls}" data-cid="${c}" ${extra}>
    <span class="c-rank">${r}<small>${U.SUIT_SYM[su]}</small></span>
    <span class="c-suit">${center}</span>
    <span class="c-rank bottom">${r}<small>${U.SUIT_SYM[su]}</small></span>
  </div>`;
};

/* ---------- Koltuk yerleşimi (yüzde) ---------- */
// ids: sıralı oyuncu listesi; me altta, diğerleri saat yönünde
U.seatLayout = (ids, me, { rx = 45, ry = 41, cy = 50 } = {}) => {
  const myIdx = ids.indexOf(me);
  const others = myIdx >= 0 ? [...ids.slice(myIdx + 1), ...ids.slice(0, myIdx)] : ids.slice();
  const total = others.length + 1;
  const out = [];
  if (myIdx >= 0) out.push({ id: me, x: 50, y: cy + ry + 1, me: true, side: 'bottom' });
  others.forEach((id, i) => {
    const ang = Math.PI / 2 - (i + 1) * (2 * Math.PI / total);   // saat yönünün tersi: sıradaki sağda, önceki solda
    const x = 50 + rx * Math.cos(ang), y = cy + ry * Math.sin(ang);
    const side = Math.abs(x - 50) < 12 ? (y < cy ? 'top' : 'bottom') : (x < 50 ? 'left' : 'right');
    out.push({ id, x, y, side });
  });
  return out;
};

/* ---------- Bildirim / efekt ---------- */
U.toast = (text) => {
  const box = U.$('#toasts'); if (!box) return;
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = text;
  box.appendChild(t);
  setTimeout(() => t.remove(), 3100);
  while (box.children.length > 4) box.firstChild.remove();
};

U.confetti = (r, n = 40) => {
  const colors = ['#4cd28a', '#54a0ff', '#ff9f43', '#ee5df0', '#00d2d3', '#feca57', '#ff6b6b'];
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  for (let i = 0; i < n; i++) {
    const d = document.createElement('div');
    d.className = 'confetti';
    d.style.left = cx + 'px'; d.style.top = cy + 'px';
    d.style.background = colors[i % colors.length];
    const ang = Math.random() * Math.PI * 2, dist = 60 + Math.random() * 160;
    d.style.setProperty('--dx', Math.cos(ang) * dist + 'px');
    d.style.setProperty('--dy', (Math.sin(ang) * dist + 80) + 'px');
    d.style.setProperty('--rot', (Math.random() * 720 - 360) + 'deg');
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 1700);
  }
};

U.rect = el => el ? el.getBoundingClientRect() : null;

// Bir öğeyi (html) bir dikdörtgenden diğerine uçurur
/* ---------- Ses (WebAudio ile üretilir, dosya gerekmez) ---------- */
let actx = null, lastSfx = 0;
U.soundOn = () => localStorage.getItem('ms_sound') !== '0';
function ac() {
  if (!actx) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; actx = new A(); }
  if (actx.state === 'suspended') actx.resume().catch(() => {});
  return actx;
}
document.addEventListener('pointerdown', () => { ac(); }, { capture: true });
/* ---------- Sesli okuma (Tombala sayıları) ---------- */
U.voiceOn = () => localStorage.getItem('ms_voice') !== '0';
let voiceUnlocked = false;
function trVoice() { try { return speechSynthesis.getVoices().find(v => /^tr/i.test(v.lang)); } catch (e) { return null; } }
if (window.speechSynthesis) { try { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => trVoice(); } catch (e) {} }
// iPhone/Chrome: konuşma ilk dokunuşta açılır (sessiz bir cümle ile)
document.addEventListener('pointerdown', () => {
  if (voiceUnlocked || !window.speechSynthesis || window.AndroidBridge) return;
  voiceUnlocked = true;
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; u.lang = 'tr-TR'; speechSynthesis.speak(u); } catch (e) {}
}, { capture: true });
U.say = text => {
  if (!U.voiceOn() || document.hidden) return;
  try { if (window.AndroidBridge && window.AndroidBridge.speak && window.AndroidBridge.speak(String(text))) return; } catch (e) {}
  try {
    if (!window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(String(text));
    u.lang = 'tr-TR'; u.rate = 0.95; u.volume = 1;
    const v = trVoice(); if (v) u.voice = v;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch (e) {}
};
U.canSay = () => !!((window.AndroidBridge && window.AndroidBridge.speak) || window.speechSynthesis);
// kind: 'card' (kart atma), 'deal' (dağıtma, daha hafif), 'turn' (sıra sende)
U.sfx = kind => {
  if (!U.soundOn() || document.hidden) return;
  const c = ac(); if (!c || c.state !== 'running') return;
  const now = c.currentTime;
  if (kind !== 'turn') {
    if (performance.now() - lastSfx < 35) return;          // dağıtırken üst üste binmesin
    lastSfx = performance.now();
    const len = kind === 'deal' ? 0.07 : 0.11;
    const buf = c.createBuffer(1, Math.floor(c.sampleRate * len), c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) { const t = i / d.length; d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.2) * (t < 0.08 ? t / 0.08 : 1); }
    const src = c.createBufferSource(); src.buffer = buf;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = kind === 'deal' ? 2600 : 1800 + Math.random() * 500; bp.Q.value = 0.9;
    const g = c.createGain(); g.gain.value = kind === 'deal' ? 0.22 : 0.38;
    src.connect(bp); bp.connect(g); g.connect(c.destination); src.start(now);
  } else {
    [880, 1318].forEach((f, i) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, now + i * 0.12); g.gain.exponentialRampToValueAtTime(0.18, now + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.35);
      o.connect(g); g.connect(c.destination); o.start(now + i * 0.12); o.stop(now + i * 0.12 + 0.4);
    });
  }
};
// Titreşim: Android uygulamasında telefonun kendi titreşimi, tarayıcıda Vibration API
U.buzz = pattern => {
  try {
    if (window.AndroidBridge && window.AndroidBridge.vibrate) { window.AndroidBridge.vibrate(Array.isArray(pattern) ? pattern.reduce((a, b) => a + b, 0) : pattern); return true; }
    if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) return navigator.vibrate(pattern);
  } catch (e) {}
  return false;
};

U.fly = (from, to, html, { duration = 520, flip = false, rotate = 0, scaleTo = 1, sound } = {}) => new Promise(res => {
  if (sound !== false) U.sfx(sound || (duration < 420 ? 'deal' : 'card'));
  if (!from || !to) return res();
  const d = document.createElement('div');
  d.className = 'fly' + (flip ? ' inner-flip' : '');
  d.innerHTML = html;
  (U.$('#fx') || document.body).appendChild(d);
  const fc = d.firstElementChild;
  const w = fc ? fc.offsetWidth : 0, h = fc ? fc.offsetHeight : 0;
  const a = { x: from.left + from.width / 2, y: from.top + from.height / 2 };
  const b = { x: to.left + to.width / 2, y: to.top + to.height / 2 };
  d.style.left = (a.x - w / 2) + 'px';
  d.style.top = (a.y - h / 2) + 'px';
  d.style.transitionDuration = duration + 'ms';
  requestAnimationFrame(() => requestAnimationFrame(() => {
    d.style.transform = `translate(${b.x - a.x}px, ${b.y - a.y}px) rotate(${rotate}deg) scale(${scaleTo})`;
  }));
  setTimeout(() => { d.remove(); res(); }, duration + 30);
});

// Büyük ekran yazısı (ör. "PİŞTİ!")
U.bigText = (text, cls = '') => {
  const d = document.createElement('div');
  d.className = 'big-text ' + cls; d.textContent = text;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 1600);
};

// Kartları bir genişliğe sığdırmak için aradaki boşluk (negatif = üst üste)
U.fitGap = (n, avail, w, max = 6, minVisible = 14) => {
  if (n <= 1) return 0;
  let g = Math.min(max, (avail - w) / (n - 1) - w);
  return Math.max(g, -w + minVisible);
};
U.cardW = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--card-w')) || 64;

window.U = U;
window.GAMES = window.GAMES || {};
})();

/* ---------- Ortak koltuk çizimi ---------- */
(() => {
  const U = window.U;
  // ids: oyuncular; info(id) -> koltuk altı html; cls(id) -> ek sınıflar
  U.seatsHTML = (s, api, ids, opts = {}) => {
    const pos = U.seatLayout(ids, s.me, opts.layout || {});
    return pos.map(({ id, x, y, me, side }) => {
      const p = api.player(id, s); if (!p) return '';
      const cls = ['seat', 'side-' + side];
      if (s.turn === id) cls.push('turn');
      if (!p.connected && !p.bot) cls.push('offline');
      if (opts.cls) cls.push(opts.cls(id) || '');
      return `<div class="${cls.join(' ')}" data-pid="${id}" style="left:${x}%;top:${y}%">
        ${api.avatar(id, s)}
        <div class="seat-name">${U.esc(p.name)}${me ? ' (sen)' : ''}</div>
        ${opts.info ? opts.info(id, me) : ''}
      </div>`;
    }).join('');
  };
  U.backsHTML = (n, max = 10) => `<div class="seat-backs">${Array.from({ length: Math.min(n, max) }, () => '<div class="card-back-mini"></div>').join('')}</div>`;
})();
