// Upcoming Drops: "The Dig".
// The surface has a big carved countdown to the next drop. Scroll down and you dig through five layers
// of earth (a depth meter counts the feet); every upcoming drop is a crate buried at its own depth that
// bursts open when you reach it. Click the dirt to dig a hole: dirt flies and sometimes there's loot.
import { countdown } from './logic.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const TYPE = { merch: 'MERCH', beat: 'BEAT', song: 'SONG', other: 'DROP' };
const when = at => new Date(at).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const MAX_FT = 66;
const LAYERS = [
  { name: 'TOPSOIL', ft: 6 },
  { name: 'ROOTS & WORMS', ft: 18 },
  { name: 'THE BONEYARD', ft: 33 },
  { name: 'CRYSTAL CAVES', ft: 48 },
  { name: 'THE VAULT', ft: 64 },
];
const LOOT = [
  ['coin', 'found a coin'], ['bill', 'cash!'], ['skull', 'a skull…'], ['rose', 'a dead rose'],
  ['star', 'lucky star'], ['cassette', 'lost tape'], ['dagger-heart', 'heartbreak'], ['safety-pin', 'a safety pin'], ['eye-small', 'it’s watching'],
];

function parts(at, now) {
  let s = Math.max(0, Math.floor((at - now) / 1000));
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  return [d, h, m, s];
}

function surfaceHtml() {
  const stars = Array.from({ length: 40 }, (_, i) => `<i style="left: ${(i * 37) % 100}%; top: ${(i * 53) % 45}%; animation-delay: ${-(i % 7) * 0.4}s"></i>`).join('');
  const tufts = Array.from({ length: 60 }, (_, i) => { const x = i * 24 + (i % 3) * 5, h = 8 + (i * 7) % 12; return `M${x} 120 l -3 -${h} M${x + 4} 120 l 2 -${h + 4} M${x + 8} 120 l 4 -${h - 2}`; }).join(' ');
  return `
  <section class="surface" aria-labelledby="digTitle">
    <div class="layer stars" aria-hidden="true">${stars}</div>
    <div class="layer moon" aria-hidden="true"></div>
    <div class="kicker">✕ UPCOMING DROPS ✕</div>
    <h1 id="digTitle" class="rough">something’s getting dug up</h1>
    <p class="next" id="nextName">checking the dirt…</p>
    <div class="bigclock" id="bigclock" aria-live="off">
      ${['DAYS', 'HRS', 'MIN', 'SEC'].map((l, i) => `<div class="cell" style="--r: ${[-3, 2, -1.5, 3][i]}deg"><span class="num" data-i="${i}">--</span><span class="lab">${l}</span></div>`).join('')}
    </div>
    <button type="button" class="btn red digbtn" id="digBtn"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M14 4l6 6M17 7L8 16M6 14l4 4-3 3-4-4z"></path></svg>Start digging</button>
    <svg class="layer ground" aria-hidden="true" viewBox="0 0 1440 150" preserveAspectRatio="xMidYMax slice">
      <path d="M0 120 C 240 108, 480 128, 720 116 S 1200 110, 1440 120 V150 H0 Z" fill="#3a1f14"></path>
      <g fill="#241d20" stroke="#140c0c" stroke-width="3">
        <path d="M200 120 V 82 C 200 62, 238 62, 238 82 V 120 Z"></path>
        <path d="M330 120 V 70 h -12 v -10 h 12 v -12 h 10 v 12 h 12 v 10 h -12 V 120 Z"></path>
        <path d="M1120 120 V 86 C 1120 70, 1150 70, 1150 86 V 120 Z" transform="rotate(5 1135 120)"></path>
        <path d="M1260 120 V 74 h -10 v -9 h 10 v -10 h 9 v 10 h 10 v 9 h -10 V 120 Z" transform="rotate(-7 1265 120)"></path>
      </g>
      <ellipse cx="720" cy="122" rx="56" ry="13" fill="#050202"></ellipse>
      <g class="peek">
        <path d="M706 116 C 700 92, 700 76, 707 74 C 714 72, 716 92, 714 114" stroke="#e9e1d6" stroke-width="3.5" fill="none"></path>
        <path d="M728 114 C 731 92, 737 76, 743 78 C 749 80, 742 98, 736 116" stroke="#e9e1d6" stroke-width="3.5" fill="none"></path>
        <path d="M708 112 l 6 6 M714 112 l -6 6 M726 112 l 6 6 M732 112 l -6 6" stroke="#e0242f" stroke-width="3"></path>
        <animateTransform attributeName="transform" type="translate" values="0 30;0 30;0 0;0 0;0 30" keyTimes="0;0.55;0.65;0.9;1" dur="7s" repeatCount="indefinite"></animateTransform>
      </g>
      <path class="grass" d="${tufts}" stroke="#2a2216" stroke-width="2" stroke-linecap="round" fill="none"></path>
    </svg>
    <div class="hint" aria-hidden="true">scroll to dig ↓</div>
  </section>`;
}

function decorFor(i) {
  // a little set dressing per layer (static SVG, cheap)
  const d = [
    `<svg class="layer decor" aria-hidden="true" viewBox="0 0 1440 800" preserveAspectRatio="xMidYMid slice"><g class="roots" fill="none" stroke="#5a3422" stroke-width="5" stroke-linecap="round"><path d="M120 0 C 130 80, 100 140, 118 230"></path><path d="M420 0 C 410 60, 440 110, 424 190"></path><path d="M1020 0 C 1030 90, 1000 150, 1016 260"></path><path d="M1300 0 C 1310 70, 1290 120, 1302 200"></path></g><g fill="#2a1912"><ellipse cx="260" cy="560" rx="40" ry="22"></ellipse><ellipse cx="1180" cy="420" rx="30" ry="18"></ellipse></g></svg>`,
    `<svg class="layer decor" aria-hidden="true" viewBox="0 0 1440 800" preserveAspectRatio="xMidYMid slice"><g class="roots" fill="none" stroke="#4a2a1a" stroke-width="7" stroke-linecap="round"><path d="M60 0 C 80 160, 20 280, 70 460 M70 300 c -30 30, -40 60, -60 80"></path><path d="M1380 0 C 1360 200, 1420 320, 1370 520"></path></g><g class="wormy"><path d="M200 640 c 8 -10 18 6 26 -2 s 18 -8 26 2 s 18 6 26 -4" stroke="#c4566a" stroke-width="7" stroke-linecap="round" fill="none"></path></g></svg>`,
    `<svg class="layer decor" aria-hidden="true" viewBox="0 0 1440 800" preserveAspectRatio="xMidYMid slice"><g stroke="#bfb2a0" stroke-opacity="0.45" stroke-width="7" stroke-linecap="round" fill="none"><path d="M140 200 l 80 22"></path><circle cx="134" cy="196" r="7"></circle><circle cx="226" cy="226" r="7"></circle><path d="M1240 600 l 70 -30"></path><circle cx="1234" cy="604" r="7"></circle><circle cx="1316" cy="566" r="7"></circle><path d="M1180 160 c 20 -10 60 -10 80 6 c -10 30 -70 30 -80 -6 z M1200 170 l 40 0 M1196 182 l 46 0"></path></g><g transform="translate(220 560)" stroke="#bfb2a0" stroke-opacity="0.5" stroke-width="4" fill="none"><path d="M0 0 C -2 -26, 40 -26, 38 0 C 38 14, 30 20, 19 20 C 8 20, 0 14, 0 0 Z"></path><path d="M9 -4 l 6 6 M15 -4 l -6 6 M23 -4 l 6 6 M29 -4 l -6 6" stroke="#e0242f" stroke-opacity="0.8"></path></g></svg>`,
    `<svg class="layer decor" aria-hidden="true" viewBox="0 0 1440 800" preserveAspectRatio="xMidYMid slice"><g class="crystal" fill="#6fe3ff" fill-opacity="0.25" stroke="#9feeff" stroke-opacity="0.8" stroke-width="2"><path d="M120 620 l 20 -80 l 20 80 z"></path><path d="M150 630 l 14 -56 l 14 56 z"></path><path d="M96 634 l 12 -40 l 12 40 z"></path></g><g class="crystal" style="animation-delay: -1.3s" fill="#e0242f" fill-opacity="0.25" stroke="#ff6b74" stroke-opacity="0.8" stroke-width="2"><path d="M1260 220 l 22 -90 l 22 90 z"></path><path d="M1300 230 l 14 -60 l 14 60 z"></path></g><g class="crystal" style="animation-delay: -0.6s" fill="#b48cff" fill-opacity="0.22" stroke="#cdb4ff" stroke-opacity="0.7" stroke-width="2"><path d="M1180 690 l 16 -64 l 16 64 z"></path><path d="M300 180 l 16 -60 l 16 60 z"></path></g></svg><div class="layer water" aria-hidden="true"><i style="left: 20%"></i><i style="left: 64%; animation-delay: -1.2s"></i><i style="left: 82%; animation-delay: -2.1s"></i></div>`,
    `<svg class="layer decor" aria-hidden="true" viewBox="0 0 1440 800" preserveAspectRatio="xMidYMid slice"><g fill="#b59a52" stroke="#6b5520" stroke-width="3"><ellipse cx="200" cy="700" rx="26" ry="9"></ellipse><ellipse cx="214" cy="690" rx="26" ry="9"></ellipse><ellipse cx="206" cy="680" rx="26" ry="9"></ellipse><ellipse cx="1260" cy="690" rx="26" ry="9"></ellipse><ellipse cx="1244" cy="680" rx="26" ry="9"></ellipse></g><g stroke="#6a4a2a" stroke-width="4" fill="none"><path d="M300 0 C 296 120, 304 180, 300 260"></path><path d="M1140 0 C 1144 100, 1136 160, 1140 230"></path></g><g fill="#ffb347"><path d="M300 290 c -10 -10 -6 -22 0 -32 c 6 10 10 22 0 32 z"><animateTransform attributeName="transform" type="scale" values="1 1;0.9 1.1;1 1" dur="0.4s" repeatCount="indefinite" additive="sum"></animateTransform></path><path d="M1140 260 c -10 -10 -6 -22 0 -32 c 6 10 10 22 0 32 z"></path></g><rect x="290" y="260" width="20" height="36" fill="none" stroke="#2a1a12" stroke-width="3"></rect><rect x="1130" y="230" width="20" height="36" fill="none" stroke="#2a1a12" stroke-width="3"></rect></svg>`,
  ];
  return d[i];
}

function crateHtml(d, depth, now) {
  const cd = countdown(d.dropAt, now);
  return `<article class="crate${cd ? '' : ' out'}" data-id="${esc(d.id)}">
    <span class="depth">${depth} FT DOWN</span>
    <div class="rays" aria-hidden="true"></div>
    <div class="box" aria-hidden="true"><span class="lid"></span><span class="stencil">${TYPE[d.type] || 'DROP'} · KEEP BURIED</span></div>
    <div class="dirtcover" aria-hidden="true"></div>
    <div class="paper">
      <div class="type">${TYPE[d.type] || 'DROP'}</div>
      <h3>${esc(d.title)}</h3>
      <div class="when">${esc(when(d.dropAt))}</div>
      <div class="cd" data-at="${d.dropAt}">${cd ? cd.split(' ').map(p => `<span>${esc(p)}</span>`).join('') : '<span>OUT NOW</span>'}</div>
      ${d.note ? `<div class="tnote">${esc(d.note)}</div>` : ''}
    </div>
  </article>`;
}

// dirt particles (bursts when you dig or a crate opens) + a few crumbs falling all the time
function startFx(canvas) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, devicePixelRatio || 1);
  let w, h, raf = 0, last = performance.now(), nextCrumb = 0;
  const bits = [];
  const size = () => { w = innerWidth; h = innerHeight; canvas.width = w * dpr; canvas.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size(); addEventListener('resize', size);
  const COLORS = ['#5a3a28', '#3a241a', '#7a4e34', '#2a1912'];
  const tick = t => {
    const dt = Math.min(50, t - last) / 16.7; last = t;
    ctx.clearRect(0, 0, w, h);
    if (t > nextCrumb && bits.length < 300) { bits.push({ x: Math.random() * w, y: -4, vx: 0, vy: 0.5 + Math.random(), r: 1 + Math.random() * 2, c: COLORS[0], life: 4 }); nextCrumb = t + 260 + Math.random() * 400; }
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits[i];
      b.vy += (b.g ?? 0.08) * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.life -= 0.01 * dt;
      if (b.y > h + 10 || b.life <= 0) { bits.splice(i, 1); continue; }
      ctx.globalAlpha = Math.min(1, b.life);
      ctx.fillStyle = b.c;
      if (b.glint) { ctx.fillStyle = '#ffd98a'; }
      ctx.fillRect(b.x, b.y, b.r, b.r);
    }
    ctx.globalAlpha = 1;
    raf = document.hidden ? 0 : requestAnimationFrame(tick);
  };
  const wake = () => { if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(tick); } };
  document.addEventListener('visibilitychange', wake);
  wake();
  return {
    burst(x, y, n = 40, { up = 6, glint = false } = {}) {
      for (let i = 0; i < n; i++) bits.push({ x, y, vx: (Math.random() - 0.5) * 7, vy: -Math.random() * up - 1, g: 0.32, r: 2 + Math.random() * 4, c: COLORS[i % COLORS.length], life: 1.4, glint: glint && i % 5 === 0 });
      wake();
    },
    stop() { cancelAnimationFrame(raf); raf = 0; removeEventListener('resize', size); document.removeEventListener('visibilitychange', wake); },
  };
}

export function renderDrops(view, api) {
  view.innerHTML = `<div class="dig">
    ${surfaceHtml()}
    ${LAYERS.map((L, i) => `<section class="stratum s${i + 1}" data-layer="${i}" aria-label="${L.name}"><span class="name">${L.name} · ${L.ft} FT</span>${decorFor(i)}<div class="slot" style="display: contents"></div></section>`).join('')}
    <section class="bedrock"><h2 class="rough">you hit bedrock</h2><p>nothing deeper than this. go spend what you dug up.</p><a class="btn red" href="#/merch">Shop the drop</a></section>
    <div class="meter" aria-hidden="true"><div class="track"><div class="pin" id="pin"><div class="ft" id="ft">0 FT</div><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#e9e1d6" stroke-width="2" stroke-linecap="round"><path d="M14 4l6 6M17 7L8 16M6 14l4 4-3 3-4-4z"></path></svg></div></div><div class="found" id="found">0 finds</div></div>
    <canvas class="fx" aria-hidden="true"></canvas>
  </div>`;
  const root = view.querySelector('.dig');
  const stops = [];
  const fx = reduced() ? { burst() {}, stop() {} } : startFx(root.querySelector('canvas.fx'));
  stops.push(() => fx.stop());

  // depth meter follows the scroll
  const meter = root.querySelector('.meter'), pin = root.querySelector('#pin'), ftEl = root.querySelector('#ft');
  let rafScroll = 0;
  const onScroll = () => {
    if (rafScroll) return;
    rafScroll = requestAnimationFrame(() => {
      rafScroll = 0;
      const surface = root.querySelector('.surface').offsetHeight;
      const top = root.getBoundingClientRect().top + scrollY;
      const span = Math.max(1, root.offsetHeight - surface - innerHeight);
      const p = Math.min(1, Math.max(0, (scrollY + innerHeight * 0.5 - top - surface) / span));
      meter.classList.toggle('on', scrollY + innerHeight * 0.6 > top + surface);
      pin.style.top = (p * 100) + '%';
      ftEl.textContent = Math.round(p * MAX_FT) + ' FT';
    });
  };
  addEventListener('scroll', onScroll, { passive: true });
  stops.push(() => removeEventListener('scroll', onScroll));
  onScroll();
  root.querySelector('#digBtn').onclick = () => root.querySelector('.stratum').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth' });

  // click the dirt to dig
  let finds = 0, holes = 0;
  root.addEventListener('click', e => {
    const layer = e.target.closest('.stratum');
    if (!layer || e.target.closest('.crate, a, button')) return;
    const r = layer.getBoundingClientRect();
    const hole = document.createElement('span');
    hole.className = 'hole';
    hole.style.left = (e.clientX - r.left) + 'px'; hole.style.top = (e.clientY - r.top) + 'px';
    layer.appendChild(hole);
    if (layer.querySelectorAll('.hole').length > 14) layer.querySelector('.hole').remove();
    holes++;
    const lucky = Math.random() < 0.28;
    fx.burst(e.clientX, e.clientY, lucky ? 60 : 36, { glint: lucky });
    if (lucky) {
      const [img, label] = LOOT[Math.floor(Math.random() * LOOT.length)];
      const loot = document.createElement('div');
      loot.className = 'loot';
      loot.innerHTML = `<img src="art/${img}.png" alt="">${label}`;
      loot.style.left = (e.clientX - r.left) + 'px'; loot.style.top = (e.clientY - r.top - 20) + 'px';
      layer.appendChild(loot);
      setTimeout(() => loot.remove(), 1700);
      finds++;
      root.querySelector('#found').textContent = `${finds} find${finds === 1 ? '' : 's'}`;
    }
    if (holes % 8 === 0) layer.querySelectorAll('.crate:not(.open)').forEach(c => { c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); });
  });

  // crates burst open as you reach them
  const io = new IntersectionObserver(es => es.forEach(en => {
    if (!en.isIntersecting) return;
    const c = en.target;
    io.unobserve(c);
    c.classList.add('shake');
    setTimeout(() => {
      c.classList.add('open');
      const b = c.querySelector('.box').getBoundingClientRect();
      fx.burst(b.left + b.width / 2, b.top, 90, { up: 9, glint: true });
    }, reduced() ? 0 : 450);
  }), { threshold: 0.55 });
  stops.push(() => io.disconnect());

  // the drops
  const clock = root.querySelector('#bigclock'), nextName = root.querySelector('#nextName');
  let drops = [], shown = '';
  const paint = () => {
    const now = Date.now();
    const soon = drops.filter(d => d.dropAt > now - 864e5).sort((a, b) => a.dropAt - b.dropAt);
    const next = soon.find(d => d.dropAt > now);
    // big clock
    if (next) {
      nextName.innerHTML = `next up: <b style="color: var(--ink)">${esc(next.title)}</b> · ${esc(when(next.dropAt))}`;
      parts(next.dropAt, now).forEach((v, i) => {
        const el = clock.querySelector(`.num[data-i="${i}"]`), txt = String(v).padStart(2, '0');
        if (el.textContent !== txt) { el.textContent = txt; el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick'); }
      });
    } else {
      nextName.textContent = soon.length ? 'it’s out now. dig in below.' : 'nothing on the clock yet. dig anyway.';
      clock.querySelectorAll('.num').forEach(el => { el.textContent = '00'; });
    }
    // crates: built once per set of drops; afterwards only the countdowns tick
    const key = soon.map(d => d.id + (countdown(d.dropAt, now) ? '' : '!')).join(',');
    if (key !== shown) {
      shown = key;
      const slots = [...root.querySelectorAll('.stratum .slot')];
      slots.forEach(s => { s.innerHTML = ''; });
      if (!soon.length) slots[4].innerHTML = '<p class="emptycrate">nothing buried down here yet. check back soon.</p>';
      soon.forEach((d, i) => {
        const layer = soon.length >= 5 ? Math.min(4, Math.floor(i * 5 / soon.length)) : [0, 1, 2, 3, 4].filter((_, k) => k % Math.max(1, Math.floor(5 / soon.length)) === 0)[i] ?? 4;
        slots[layer].insertAdjacentHTML('beforeend', crateHtml(d, LAYERS[layer].ft + i, now));
      });
      root.querySelectorAll('.crate').forEach(c => (reduced() ? c.classList.add('open') : io.observe(c)));
      return;
    }
    root.querySelectorAll('.crate .cd[data-at]').forEach(el => {
      const cd = countdown(Number(el.dataset.at), now);
      el.innerHTML = cd ? cd.split(' ').map(p => `<span>${esc(p)}</span>`).join('') : '<span>OUT NOW</span>';
    });
  };
  api.drops().then(d => { drops = d; paint(); }).catch(() => { nextName.textContent = 'the tunnel caved in. refresh to dig again.'; });
  const t = setInterval(paint, 1000);
  stops.push(() => clearInterval(t));
  return () => stops.forEach(s => s());
}
