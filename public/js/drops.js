// Upcoming Drops page: a brain wired into an old computer in a run-down alley lab.
// The monitor lists every upcoming drop with a live countdown. Background effects:
// flickering tube light, sweeping alarm light, rain, sparks from a broken cable, dust,
// dripping pipes with puddle ripples, drifting fog, swaying cables, electric arcs on the brain.
import { countdown } from './logic.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const TYPE = { merch: 'MERCH', beat: 'BEAT', song: 'SONG', other: 'DROP' };
const when = at => new Date(at).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).toUpperCase();
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function sceneHtml() {
  // pipes along the top with drip points, swaying cables, graffiti, a shelf of glowing jars
  const drips = [[14, 118, 0], [31, 92, 1.1], [63, 126, 2.0], [86, 104, 0.6]];
  return `
  <div class="layer beam"></div>
  <div class="layer lightwash"></div>
  <div class="layer tube" aria-hidden="true"></div>
  <div class="layer alarm" aria-hidden="true"></div>
  <svg class="layer wallart" aria-hidden="true" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
    <g fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d="M0 520 L 230 520 L 230 900 M0 560 h230 M0 600 h230 M0 640 h230 M0 680 h230 M0 720 h230 M0 760 h230 M0 800 h230 M0 840 h230 M40 520 v380 M80 520 v380 M120 520 v380 M160 520 v380 M200 520 v380" stroke="#2c1c1c" stroke-width="2" opacity="0.8"></path>
      <path d="M0 540 l 230 300 M0 700 l 150 200 M230 560 l -230 300" stroke="#2c1c1c" stroke-width="2" opacity="0.6"></path>
      <path d="M0 520 C 60 506, 150 530, 230 516" stroke="#5a4a40" stroke-width="5"></path>
    </g>
    <text x="70" y="300" font-size="130" fill="none" stroke="#5a1218" stroke-width="3" transform="rotate(-8 70 300)" class="hide-sm">DROPS</text>
    <path d="M80 320 C 200 300, 360 330, 470 306" stroke="#5a1218" stroke-width="5" fill="none" class="hide-sm"></path>
    <path d="M150 316 c 2 24 4 36 0 52 M320 322 c 2 18 3 28 0 40" stroke="#5a1218" stroke-width="5" fill="none" stroke-linecap="round" class="hide-sm"></path>
    <text x="1060" y="560" font-size="46" fill="#e9e1d6" opacity="0.13" transform="rotate(7 1060 560)" style="font-family: 'Rock Salt', cursive" class="hide-sm">soon...</text>
    <text x="300" y="470" font-size="54" fill="#e0242f" opacity="0.2" transform="rotate(-12 300 470)" class="hide-sm">x_x</text>
    <text x="1060" y="840" font-size="34" fill="#e9e1d6" opacity="0.12" style="font-family: 'Rock Salt', cursive" class="hide-sm">dont touch the brain</text>
    <g stroke="#e9e1d6" stroke-opacity="0.16" stroke-width="3" fill="none" class="hide-sm"><path d="M520 180 l 30 30 M550 180 l -30 30 M600 175 v 50 M590 200 h 20"></path></g>
    <rect x="1110" y="120" width="190" height="120" fill="#0d0506" stroke="#3a2a28" stroke-width="6" class="hide-sm"></rect>
    <path d="M1110 150 h190 M1110 180 h190 M1110 210 h190" stroke="#3a2a28" stroke-width="4" class="hide-sm"></path>
    <rect x="1114" y="124" width="182" height="112" fill="#e0242f" opacity="0.08" class="jarglow hide-sm"></rect>
  </svg>
  <svg class="layer pipes" aria-hidden="true" viewBox="0 0 100 22" preserveAspectRatio="none">
    <path d="M0 4 H100" stroke="#3b2f2b" stroke-width="3.2" vector-effect="non-scaling-stroke" style="stroke-width: 22px"></path>
    <path d="M0 4 H100" stroke="#55453d" stroke-width="2" vector-effect="non-scaling-stroke" style="stroke-width: 6px" transform="translate(0 -1.4)"></path>
    <path d="M0 11 H40 Q 46 11 46 15 V22 M60 11 H100" stroke="#2a201d" vector-effect="non-scaling-stroke" style="stroke-width: 14px" fill="none"></path>
    ${drips.map(([x]) => `<rect x="${x - 0.7}" y="2" width="1.4" height="6" fill="#2a201d"></rect>`).join('')}
  </svg>
  ${drips.map(([x, , delay]) => `<span class="layer drip" style="left: ${x}%; top: 46px; --fall: 780px; animation-delay: ${delay}s"></span><span class="layer ripple" style="left: ${x}%; animation-delay: ${delay}s"></span>`).join('')}
  <div class="layer puddle" style="left: 8%; width: 30%"></div>
  <div class="layer puddle" style="left: 58%; width: 36%"></div>
  <svg class="layer cables" aria-hidden="true" viewBox="0 0 1440 900" preserveAspectRatio="none">
    <g fill="none" stroke-linecap="round">
      <path d="M180 30 C 200 260, 420 200, 470 480" stroke="#120c0b" stroke-width="7"></path>
      <path d="M1280 30 C 1240 300, 1030 220, 960 470" stroke="#1a0f0e" stroke-width="6"></path>
      <path d="M760 30 C 780 120, 700 140, 720 200" stroke="#120c0b" stroke-width="5"></path>
      <path d="M1360 30 C 1380 240, 1320 360, 1350 420" stroke="#120c0b" stroke-width="6"></path>
    </g>
  </svg>
  <svg class="layer shelf" aria-hidden="true" viewBox="0 0 260 300" style="top: 300px">
    <path d="M0 120 H260 M0 260 H260" stroke="#3a2a28" stroke-width="8"></path>
    <g class="jarglow"><rect x="20" y="56" width="44" height="60" rx="8" fill="#2a5a3a" opacity="0.5"></rect><rect x="90" y="40" width="54" height="76" rx="8" fill="#e0242f" opacity="0.35"></rect><rect x="170" y="70" width="40" height="46" rx="6" fill="#3a7fbf" opacity="0.35"></rect></g>
    <g fill="none" stroke="#c9bdb0" stroke-opacity="0.35" stroke-width="2"><rect x="20" y="56" width="44" height="60" rx="8"></rect><rect x="90" y="40" width="54" height="76" rx="8"></rect><rect x="170" y="70" width="40" height="46" rx="6"></rect><rect x="40" y="196" width="60" height="60" rx="10"></rect><rect x="150" y="210" width="34" height="46" rx="6"></rect></g>
    <path d="M58 226 c 10 -16 26 -6 20 6 c -6 14 -20 2 -10 -6" stroke="#e0242f" stroke-opacity="0.5" fill="none" stroke-width="2"></path>
  </svg>
  <div class="layer fog a"></div><div class="layer fog b"></div>
  <canvas class="fx" aria-hidden="true"></canvas>`;
}

function rigHtml() {
  return `
  <div class="rig">
    <div class="brainjar" aria-hidden="true">
      <svg viewBox="0 0 210 200">
        <ellipse cx="105" cy="186" rx="92" ry="12" fill="#15110f"></ellipse>
        <rect x="22" y="170" width="166" height="20" rx="6" fill="#3b2f2b" stroke="#15110f" stroke-width="3"></rect>
        <path d="M30 172 V 70 C 30 20, 180 20, 180 70 V 172" fill="rgba(120, 200, 190, 0.10)" stroke="rgba(220, 240, 240, 0.45)" stroke-width="3"></path>
        <path d="M30 120 H180 V172 H30 Z" fill="rgba(224, 36, 47, 0.10)"></path>
        <path d="M44 70 C 46 46, 60 36, 72 34" stroke="rgba(255,255,255,0.5)" stroke-width="4" fill="none" stroke-linecap="round"></path>
        <g class="brain">
          <path d="M60 128 C 44 124, 42 100, 56 92 C 52 72, 74 60, 88 68 C 94 52, 122 52, 128 66 C 144 58, 164 74, 158 92 C 172 100, 168 126, 150 130 C 146 146, 122 150, 114 140 C 106 152, 82 150, 78 138 C 66 142, 56 138, 60 128 Z" fill="#c4566a" stroke="#6b1520" stroke-width="3"></path>
          <path d="M105 64 C 100 90, 112 110, 104 142 M70 92 c 10 -6 20 4 14 12 c -6 8 6 16 16 10 M126 84 c 12 -8 26 2 18 12 c -6 8 4 18 14 12 M64 118 c 12 4 18 -6 28 0 M118 122 c 10 6 20 -4 30 2 M84 76 c 4 8 14 6 16 0 M138 104 c -8 6 -4 16 6 16" fill="none" stroke="#7a1d2c" stroke-width="2.5" stroke-linecap="round"></path>
        </g>
        <circle class="bubble" cx="60" cy="165" r="3" fill="rgba(255,255,255,0.4)"></circle>
        <circle class="bubble" cx="150" cy="168" r="2.5" fill="rgba(255,255,255,0.4)" style="animation-delay: 1.4s"></circle>
        <circle class="bubble" cx="96" cy="170" r="2" fill="rgba(255,255,255,0.4)" style="animation-delay: 2.3s"></circle>
        <path d="M52 186 C 40 220, 20 214, 10 240 M158 186 C 170 214, 196 210, 204 240 M105 190 V 240" stroke="#120c0b" stroke-width="6" fill="none"></path>
        <circle cx="36" cy="100" r="5" fill="#9fd8ff"></circle><circle cx="174" cy="100" r="5" fill="#9fd8ff"></circle>
        <polyline class="arc" points="" fill="none" stroke="#dff4ff" stroke-width="2"></polyline>
        <polyline class="arc" points="" fill="none" stroke="#dff4ff" stroke-width="1.5"></polyline>
      </svg>
    </div>
    <div class="crt">
      <div class="screen" id="dropScreen">
        <div class="boot">BURROW·OS &nbsp;// neural link: <span id="linkState">online</span> &nbsp;// signal ▓▓▓▒░</div>
        <h1 class="glitch" data-text="COMING SOON">COMING SOON</h1>
        <ul class="drops-list" id="dropsList" aria-live="polite"><li><span class="t">scanning the brain for drops<span class="cursor"></span></span></li></ul>
        <svg class="tear" aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 100 100"><rect class="tearbar" x="0" y="-10" width="100" height="3" fill="rgba(255,255,255,0.08)"></rect></svg>
      </div>
      <span class="knob" style="right: 70px"></span><span class="knob" style="right: 100px"></span><span class="led"></span>
      <div class="scuff"></div>
    </div>
    <div class="stand"></div>
    <div class="desk"></div>
  </div>`;
}

// rain + sparks + dust on one canvas
function startFx(canvas, lab) {
  const ctx = canvas.getContext('2d');
  let w, h, raf, dpr = Math.min(2, devicePixelRatio || 1);
  const rain = [], dust = [], sparks = [];
  const size = () => { w = lab.clientWidth; h = lab.clientHeight; canvas.width = w * dpr; canvas.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size();
  const ro = new ResizeObserver(size); ro.observe(lab);
  for (let i = 0; i < 160; i++) rain.push({ x: Math.random() * 1.2, y: Math.random(), v: 0.9 + Math.random() * 0.8, l: 10 + Math.random() * 18 });
  for (let i = 0; i < 50; i++) dust.push({ x: Math.random(), y: Math.random(), vx: (Math.random() - 0.5) * 0.0003, vy: -0.0002 - Math.random() * 0.0003, r: 0.6 + Math.random() * 1.6 });
  // the broken cable end that sparks (matches the cable ending near 470,480 in the 1440x900 cables layer)
  const spark = () => {
    const sx = w * (470 / 1440), sy = h * (480 / 900);
    const n = 14 + Math.random() * 20;
    for (let i = 0; i < n; i++) sparks.push({ x: sx, y: sy, vx: (Math.random() - 0.3) * 6, vy: -Math.random() * 6, life: 1 });
  };
  let nextSpark = performance.now() + 1500, last = performance.now();
  const tick = t => {
    const dt = Math.min(50, t - last) / 16.7; last = t;
    ctx.clearRect(0, 0, w, h);
    // rain: thin slanted streaks
    ctx.strokeStyle = 'rgba(190, 200, 215, 0.22)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const r of rain) {
      r.y += 0.012 * r.v * dt; r.x -= 0.0025 * r.v * dt;
      if (r.y > 1) { r.y = -0.05; r.x = Math.random() * 1.2; }
      const x = r.x * w, y = r.y * h;
      ctx.moveTo(x, y); ctx.lineTo(x - r.l * 0.25, y + r.l);
    }
    ctx.stroke();
    // dust in the light
    for (const d of dust) {
      d.x += d.vx * dt; d.y += d.vy * dt;
      if (d.y < 0) { d.y = 1; d.x = Math.random(); }
      ctx.fillStyle = 'rgba(255, 225, 210, 0.35)';
      ctx.beginPath(); ctx.arc(d.x * w, d.y * h, d.r, 0, 7); ctx.fill();
    }
    // sparks
    if (t > nextSpark) { spark(); nextSpark = t + 1200 + Math.random() * 3800; }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.vy += 0.25 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.life -= 0.025 * dt;
      if (s.life <= 0) { sparks.splice(i, 1); continue; }
      ctx.strokeStyle = `rgba(255, ${180 + Math.random() * 60 | 0}, 120, ${s.life})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 1.5, s.y - s.vy * 1.5); ctx.stroke();
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => { cancelAnimationFrame(raf); ro.disconnect(); };
}

// jagged electric arcs between the jar's electrodes, through the brain
function startArcs(root) {
  const arcs = root.querySelectorAll('.arc');
  const bolt = (x1, y1, x2, y2) => {
    const pts = [[x1, y1]], n = 9;
    for (let i = 1; i < n; i++) pts.push([x1 + (x2 - x1) * i / n + (Math.random() - 0.5) * 6, y1 + (y2 - y1) * i / n + (Math.random() - 0.5) * 26]);
    pts.push([x2, y2]);
    return pts.map(p => p.join(',')).join(' ');
  };
  const id = setInterval(() => {
    const on = Math.random() < 0.45;
    arcs.forEach((a, i) => { a.setAttribute('points', on ? bolt(36, 100, 174, 100 + (i ? 6 : -4)) : ''); });
    root.querySelector('#linkState').textContent = on ? 'SURGE' : 'online';
  }, 110);
  return () => clearInterval(id);
}

// a bright bar that tears across the screen now and then
function startTear(root) {
  const bar = root.querySelector('.tearbar'), screen = root.querySelector('#dropScreen');
  const id = setInterval(() => {
    if (Math.random() < 0.25) {
      bar.setAttribute('y', String(Math.random() * 100));
      screen.style.transform = `translateX(${(Math.random() - 0.5) * 8}px)`;
      setTimeout(() => { screen.style.transform = ''; bar.setAttribute('y', '-10'); }, 90);
    }
  }, 600);
  return () => clearInterval(id);
}

export function renderDrops(view, api) {
  view.innerHTML = `<section class="lab" aria-labelledby="dropsTitle"><h2 id="dropsTitle" class="sr">Upcoming drops</h2>${sceneHtml()}${rigHtml()}</section>`;
  const lab = view.querySelector('.lab');
  const list = view.querySelector('#dropsList');
  const stops = [];
  if (!reduced()) {
    stops.push(startFx(lab.querySelector('canvas.fx'), lab), startArcs(lab), startTear(lab));
  }
  let drops = [];
  const paint = () => {
    const now = Date.now();
    const soon = drops.filter(d => d.dropAt > now - 864e5).sort((a, b) => a.dropAt - b.dropAt);
    if (!soon.length) { list.innerHTML = `<li><span class="t">no drops loaded yet. the brain is thinking<span class="cursor"></span></span><span class="sub">check back soon.</span></li>`; return; }
    list.innerHTML = soon.map(d => {
      const cd = countdown(d.dropAt, now);
      return `<li><span class="t">${esc(d.title)}</span><span class="cd">${cd ? esc(cd) : 'OUT NOW'}</span><span class="sub">[${TYPE[d.type] || 'DROP'}] ${esc(when(d.dropAt))}${d.note ? ' — ' + esc(d.note) : ''}</span></li>`;
    }).join('');
  };
  api.drops().then(d => { drops = d; paint(); }).catch(() => { list.innerHTML = `<li><span class="t">signal lost. refresh to reconnect<span class="cursor"></span></span></li>`; });
  const clock = setInterval(paint, 1000);
  stops.push(() => clearInterval(clock));
  return () => stops.forEach(s => s());
}
