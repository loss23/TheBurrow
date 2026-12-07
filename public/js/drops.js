// Upcoming Drops page: a graveyard at night up top, rabbit tunnels underneath, and a lantern-lit
// chamber where every upcoming drop is nailed to the dirt wall with a live countdown.
// Everything moves: moon, clouds, bats, rain, fog, grass, tombstones, tree, roots, lantern, sign,
// tags, dripping water, falling dirt, drifting spores, blinking eyes, running rabbits, a worm,
// and the chamber shakes now and then when something digs nearby.
import { countdown } from './logic.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const TYPE = { merch: 'MERCH', beat: 'BEAT', song: 'SONG', other: 'DROP' };
const when = at => new Date(at).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const PATHS = {
  tm: 'M860 300 C 900 360, 980 380, 960 430 S 780 450, 760 500',
  tl: 'M-40 560 C 120 520, 200 600, 300 560 S 420 540, 470 620',
  tr: 'M1480 820 C 1360 860, 1300 780, 1200 820 S 1060 900, 1010 860',
  low: 'M-40 1120 C 200 1090, 300 1170, 520 1120',
};
const TUNNELS = Object.values(PATHS);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// a rabbit silhouette, used running through the tunnels
const RABBIT = `<g fill="#0a0403" stroke="#e0242f" stroke-opacity="0.55" stroke-width="1.2">
  <path d="M-20 4 C -22 -8, -8 -14, 6 -10 C 14 -16, 22 -12, 22 -4 C 26 -2, 26 6, 20 8 L -16 10 C -22 10, -22 6, -20 4 Z"></path>
  <path d="M12 -12 C 10 -28, 16 -32, 18 -16 M16 -12 C 18 -30, 26 -30, 21 -14"></path>
  <circle cx="17" cy="-4" r="1.6" fill="#ff3b47" stroke="none"></circle><circle cx="-21" cy="2" r="4" fill="#d9c8ac" stroke="none"></circle></g>`;

function surface() {
  const tufts = odd => Array.from({ length: 64 }, (_, i) => i).filter(i => i % 2 === odd).map(i => {
    const x = i * 23 + (i % 3) * 5, h = 8 + (i * 7) % 12;
    return `M${x} 150 l -3 -${h} M${x + 4} 150 l 2 -${h + 4} M${x + 8} 150 l 4 -${h - 2}`;
  }).join(' ').replace(/^/, '<path d="').replace(/$/, '"></path>');
  return `
  <div class="layer sky"></div>
  <div class="layer moonglow"></div>
  <div class="layer moon"></div>
  <div class="layer cloud" style="top: 70px; width: 220px; animation-duration: 48s; animation-delay: -10s"></div>
  <div class="layer cloud" style="top: 120px; width: 160px; animation-duration: 62s; animation-delay: -40s; opacity: 0.8"></div>
  <div class="layer cloud" style="top: 40px; width: 280px; animation-duration: 75s; animation-delay: -22s; opacity: 0.7"></div>
  ${[[60, 14, 0], [110, 19, -7], [30, 23, -15]].map(([top, dur, delay]) => `<div class="layer bat" style="top: ${top}px; animation-duration: ${dur}s; animation-delay: ${delay}s"><svg width="34" height="16" viewBox="0 0 34 16" aria-hidden="true"><path d="M17 8 C 13 2, 6 0, 0 4 C 5 5, 7 9, 9 12 C 11 9, 14 9, 17 12 C 20 9, 23 9, 25 12 C 27 9, 29 5, 34 4 C 28 0, 21 2, 17 8 Z" fill="#0a0406"></path></svg></div>`).join('')}
  <svg class="layer graveyard" aria-hidden="true" viewBox="0 0 1440 170" preserveAspectRatio="xMidYMax slice">
    <path d="M0 150 C 200 138, 380 156, 600 146 S 1000 140, 1200 150 S 1380 146, 1440 148 V170 H0 Z" fill="#1a0c0a"></path>
    <g class="tree"><path d="M150 150 C 156 110, 146 80, 160 40 M156 96 C 130 80, 110 84, 96 66 M158 70 C 180 54, 196 58, 214 40 M160 40 C 152 26, 158 16, 150 6 M106 72 l -14 -12 M204 48 l 10 -16" stroke="#0a0406" stroke-width="7" fill="none" stroke-linecap="round"></path>
      <path d="M200 52 v 26" stroke="#3a2a28" stroke-width="1.5"></path><path d="M192 78 h16 l -2 10 h-12 Z" fill="#2a1a14"></path></g>
    <g class="stone"><path d="M330 150 V 104 C 330 82, 372 82, 372 104 V 150 Z" fill="#2c2427" stroke="#140c0c" stroke-width="3"></path><text x="351" y="126" text-anchor="middle" font-size="14" fill="#6a5a5c" style="font-family: 'Permanent Marker', cursive">RIP</text></g>
    <g class="stone"><path d="M470 150 V 92 h -14 v -12 h 14 v -14 h 12 v 14 h 14 v 12 h -14 V 150 Z" fill="#241d20" stroke="#140c0c" stroke-width="3"></path></g>
    <g class="stone"><path d="M600 150 V 112 C 600 96, 636 96, 636 112 V 150 Z" fill="#2a2225" stroke="#140c0c" stroke-width="3" transform="rotate(-6 618 150)"></path></g>
    <g class="stone hide-sm"><path d="M1010 150 V 100 C 1010 76, 1060 76, 1060 100 V 150 Z" fill="#2c2427" stroke="#140c0c" stroke-width="3"></path>
      <path d="M1026 96 c -2 -10, 2 -14, 4 -4 M1040 96 c 2 -10, 6 -10, 3 0 M1028 112 l 4 4 M1032 112 l -4 4 M1038 112 l 4 4 M1042 112 l -4 4" stroke="#e0242f" stroke-opacity="0.6" stroke-width="2" fill="none"></path></g>
    <g class="stone hide-sm"><path d="M1150 150 V 118 h 34 V 150 Z" fill="#221b1e" stroke="#140c0c" stroke-width="3" transform="rotate(5 1167 150)"></path></g>
    <g class="stone hide-sm"><path d="M1290 150 V 96 h -12 v -10 h 12 v -12 h 10 v 12 h 12 v 10 h -12 V 150 Z" fill="#241d20" stroke="#140c0c" stroke-width="3" transform="rotate(-8 1295 150)"></path></g>
    <ellipse cx="860" cy="152" rx="46" ry="11" fill="#050202"></ellipse>
    <path d="M812 150 c 10 -8, 30 -10, 48 -10 s 38 2, 48 10" stroke="#3a1f14" stroke-width="4" fill="none"></path>
  </svg>
  <svg class="layer graveyard grass a" aria-hidden="true" viewBox="0 0 1440 170" preserveAspectRatio="xMidYMax slice"><g stroke="#1f1a12" stroke-width="2" stroke-linecap="round" fill="none">${tufts(0)}</g></svg>
  <svg class="layer graveyard grass b" aria-hidden="true" viewBox="0 0 1440 170" preserveAspectRatio="xMidYMax slice"><g stroke="#2a2216" stroke-width="2" stroke-linecap="round" fill="none">${tufts(1)}</g></svg>
  <img class="layer art statue" src="art/angel-weeping.png" alt="" decoding="async">
  <img class="layer art graverose" src="art/rose.png" alt="" decoding="async">
  <img class="layer art skyeye" src="art/all-seeing-eye.png" alt="" decoding="async">
  <div class="layer fogsurf a"></div><div class="layer fogsurf b"></div>`;
}

function underground() {
  return `
  <div class="layer dirt"></div>
  <svg class="layer strata" aria-hidden="true" viewBox="0 0 1440 1020" preserveAspectRatio="xMidYMin slice">
    <g fill="#2a1912" stroke="#120807" stroke-width="2">
      <ellipse class="rock" cx="120" cy="120" rx="34" ry="20"></ellipse><ellipse class="rock" cx="1330" cy="210" rx="44" ry="24"></ellipse>
      <ellipse class="rock" cx="260" cy="620" rx="26" ry="16"></ellipse><ellipse class="rock" cx="1210" cy="720" rx="30" ry="18"></ellipse>
      <ellipse class="rock" cx="70" cy="900" rx="40" ry="22"></ellipse><ellipse class="rock" cx="1390" cy="940" rx="36" ry="20"></ellipse>
    </g>
    <g fill="#3a241a">${Array.from({ length: 40 }, (_, i) => `<circle cx="${(i * 197) % 1440}" cy="${40 + (i * 131) % 960}" r="${2 + (i % 4)}"></circle>`).join('')}</g>
    <g class="bones" stroke="#bfb2a0" stroke-opacity="0.5" stroke-width="5" stroke-linecap="round" fill="none">
      <g><path d="M300 210 l 60 18"></path><circle cx="296" cy="206" r="5"></circle><circle cx="364" cy="232" r="5"></circle></g>
      <g><path d="M1100 520 l 50 -22"></path><circle cx="1096" cy="524" r="5"></circle><circle cx="1154" cy="494" r="5"></circle></g>
      <g transform="translate(1250 360)"><path d="M0 0 C -2 -20, 30 -20, 28 0 C 28 10, 22 14, 14 14 C 6 14, 0 10, 0 0 Z M6 -16 c -2 -16, 4 -20, 6 -4 M20 -16 c 2 -16, 8 -14, 4 -2" stroke-width="3"></path><path d="M7 -2 l 4 4 M11 -2 l -4 4 M17 -2 l 4 4 M21 -2 l -4 4" stroke="#e0242f" stroke-width="2"></path></g>
    </g>
  </svg>
  <svg class="layer tunnels" aria-hidden="true" viewBox="0 0 1440 1320" preserveAspectRatio="xMidYMin slice">
    <g fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path id="tMain" d="M860 300 C 900 360, 980 380, 960 430 S 780 450, 760 500" stroke="#070302" stroke-width="58"></path>
      <path id="tLeft" d="M-40 560 C 120 520, 200 600, 300 560 S 420 540, 470 620" stroke="#070302" stroke-width="50"></path>
      <path id="tRight" d="M1480 820 C 1360 860, 1300 780, 1200 820 S 1060 900, 1010 860" stroke="#070302" stroke-width="50"></path>
      <path id="tLow" d="M-40 1120 C 200 1090, 300 1170, 520 1120" stroke="#070302" stroke-width="44"></path>

    </g>
  </svg>
  <svg class="layer tunnels tunnelglow" aria-hidden="true" viewBox="0 0 1440 1320" preserveAspectRatio="xMidYMin slice"><g fill="none" stroke="#e0242f" stroke-opacity="0.1" stroke-width="66" stroke-linecap="round">
    ${TUNNELS.map(d => `<path d="${d}"></path>`).join('')}</g></svg>
  <div class="layer actors" aria-hidden="true">
    ${[['tl', 11, 0], ['tm', 9, -4], ['tr', 15, -6]].map(([t, dur, delay]) => `<div class="runner" style="offset-path: path('${PATHS[t]}'); animation-duration: ${dur}s; animation-delay: ${delay}s"><svg viewBox="-26 -34 54 48" width="54" height="48">${RABBIT}</svg></div>`).join('')}
    ${[[40, 1116, 0], [1404, 824, 1.7], [60, 560, 3.1]].map(([x, y, d]) => `<div class="eyes" style="left: ${x - 17}px; top: ${y - 4}px; animation-delay: ${d}s"><i></i><i></i></div>`).join('')}
    <div class="worm" style="offset-path: path('M80 1080 C 240 1060, 360 1110, 520 1090')"><svg viewBox="-18 -8 38 16" width="38" height="16"><path d="M-16 0 C -10 -6, -4 6, 2 0 S 12 -6, 18 0" stroke="#c4566a" stroke-width="6" stroke-linecap="round" fill="none"></path></svg></div>
  </div>
  <svg class="layer roots a" aria-hidden="true" viewBox="0 0 1440 380" preserveAspectRatio="xMidYMin slice">
    <g fill="none" stroke="#4a2a1a" stroke-linecap="round">
      <path d="M90 0 C 96 60, 70 110, 84 180 M84 120 c -20 20, -26 40, -40 50" stroke-width="6"></path>
      <path d="M420 0 C 430 80, 400 140, 420 240 M418 170 c 18 14, 22 30, 34 36" stroke-width="7"></path>
      <path d="M1000 0 C 1010 70, 980 150, 996 260 M996 180 c -16 12, -20 28, -34 34" stroke-width="7"></path>
      <path d="M1330 0 C 1340 90, 1310 150, 1326 230" stroke-width="6"></path>
    </g>
  </svg>
  <svg class="layer roots b" aria-hidden="true" viewBox="0 0 1440 380" preserveAspectRatio="xMidYMin slice">
    <g fill="none" stroke="#4a2a1a" stroke-linecap="round">
      <path d="M250 0 C 240 50, 270 90, 256 150" stroke-width="4"></path>
      <path d="M600 0 C 590 60, 620 120, 604 210" stroke-width="5"></path>
      <path d="M1160 0 C 1150 60, 1180 100, 1166 170" stroke-width="4"></path>
    </g>
  </svg>
  <img class="layer art buried" src="art/money-stack.png" alt="" loading="lazy" style="top: 1180px; left: 4%; width: 200px; --r: 14deg">
  <img class="layer art buried" src="art/cassette.png" alt="" loading="lazy" style="top: 1010px; right: 3%; width: 170px; --r: -18deg">
  <img class="layer art buried" src="art/skull.png" alt="" loading="lazy" style="top: 860px; left: 2%; width: 110px; --r: 22deg">
  <img class="layer art buried" src="art/coin.png" alt="" loading="lazy" style="top: 700px; right: 6%; width: 60px; --r: 0deg">
  <img class="layer art buried" src="art/column.png" alt="" loading="lazy" style="top: 1240px; right: 14%; width: 90px; --r: 78deg">
  ${[[17, 0], [43, 1.3], [71, 2.2], [88, 0.7]].map(([x, d]) => `<span class="layer drip" style="left: ${x}%; top: 304px; --fall: 210px; animation-delay: ${d}s"></span>`).join('')}`;
}

function chamber() {
  return `
  <div class="chamber" id="chamber">
    <div class="lanternlight"></div>
    <div class="lantern" aria-hidden="true"><svg width="60" height="180" viewBox="0 0 60 180">
      <path d="M30 0 V 100" stroke="#3a2a20" stroke-width="2"></path>
      <path d="M22 100 h16 l 4 8 h-24 Z" fill="#2a1a12"></path>
      <path d="M18 108 h24 l -3 46 h-18 Z" fill="rgba(255, 190, 110, 0.18)" stroke="#2a1a12" stroke-width="3"></path>
      <path class="flame" d="M30 146 C 22 138, 26 128, 30 120 C 34 128, 38 138, 30 146 Z" fill="#ffb347"></path>
      <path class="flame" d="M30 144 C 26 139, 28 133, 30 128 C 32 133, 34 139, 30 144 Z" fill="#fff1c0"></path>
      <path d="M16 154 h28 l -2 6 h-24 Z" fill="#2a1a12"></path></svg></div>
    <div class="sign">
      <svg class="ropes" aria-hidden="true" viewBox="0 0 620 70" preserveAspectRatio="none"><path d="M120 0 C 118 30, 126 50, 120 70 M500 0 C 502 30, 494 50, 500 70" stroke="#6a4a2a" stroke-width="4" fill="none"></path></svg>
      <div class="plank">
        <p class="salt rough" style="margin: 0; font-family: var(--salt); font-size: clamp(34px, 6vw, 64px); line-height: 1.1; color: #e0242f; text-shadow: 3px 3px 0 #1a0a06; animation: throb 2.4s ease-in-out infinite">coming soon</p>
        <p>fresh drops getting dug up. check the tags below.</p>
        <svg class="paintdrips" aria-hidden="true" viewBox="0 0 620 40" preserveAspectRatio="none"><rect x="110" y="0" width="7" height="34" rx="3.5" fill="#b3121b"></rect><rect x="250" y="0" width="5" height="24" rx="2.5" fill="#b3121b"></rect><rect x="400" y="0" width="8" height="38" rx="4" fill="#b3121b"></rect><rect x="520" y="0" width="5" height="20" rx="2.5" fill="#b3121b"></rect></svg>
      </div>
    </div>
    <div class="tags" id="dropsList" aria-live="polite"><p class="empty-tag">digging up the drops…</p></div>
  </div>`;
}

// rain on the graveyard, dirt crumbling from the ceiling, glowing spores drifting underground
function startFx(canvas, root, chamberEl) {
  const ctx = canvas.getContext('2d');
  let w, h, raf;
  const dpr = Math.min(2, devicePixelRatio || 1), SURFACE = 300;
  const rain = [], spores = [], crumbs = [];
  const size = () => { w = root.clientWidth; h = root.clientHeight; canvas.width = w * dpr; canvas.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size();
  const ro = new ResizeObserver(size); ro.observe(root);
  for (let i = 0; i < 140; i++) rain.push({ x: Math.random() * 1.2, y: Math.random() * SURFACE, v: 6 + Math.random() * 5, l: 8 + Math.random() * 12 });
  const glow = document.createElement('canvas'); glow.width = glow.height = 32;
  { const g = glow.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,200,140,1)'); gr.addColorStop(0.25, 'rgba(255,150,80,0.8)'); gr.addColorStop(1, 'rgba(255,120,60,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); }
  for (let i = 0; i < 46; i++) spores.push({ x: Math.random(), y: SURFACE + Math.random() * 1000, a: Math.random() * 6.28, s: 0.2 + Math.random() * 0.5, r: 1 + Math.random() * 2.2, p: Math.random() * 6.28 });
  const crumble = n => { for (let i = 0; i < n; i++) crumbs.push({ x: Math.random() * w, y: SURFACE + 4 + Math.random() * 12, vx: (Math.random() - 0.5) * 0.6, vy: Math.random() * 1.5, r: 1 + Math.random() * 2.5 }); };
  let nextCrumb = 0, nextQuake = performance.now() + 7000, last = performance.now();
  const tick = t => {
    const dt = Math.min(50, t - last) / 16.7; last = t;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(200, 190, 210, 0.3)'; ctx.lineWidth = 1; ctx.beginPath();
    for (const r of rain) {
      r.y += r.v * dt; r.x -= 0.0015 * dt;
      if (r.y > SURFACE - 6) { r.y = -10; r.x = Math.random() * 1.2; }
      const x = r.x * w; ctx.moveTo(x, r.y); ctx.lineTo(x - 2, r.y + r.l);
    }
    ctx.stroke();
    for (const s of spores) {
      s.a += 0.01 * dt; s.y -= s.s * 0.4 * dt; s.x += Math.sin(s.a) * 0.0004 * dt; s.p += 0.05 * dt;
      if (s.y < SURFACE + 10) { s.y = h - 10; s.x = Math.random(); }
      const z = s.r * 7;
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(s.p);
      ctx.drawImage(glow, s.x * w - z / 2, s.y - z / 2, z, z);
    }
    ctx.globalAlpha = 1;
    if (t > nextCrumb) { crumble(1 + (Math.random() * 3 | 0)); nextCrumb = t + 120 + Math.random() * 300; }
    if (t > nextQuake) { // something big is digging nearby
      chamberEl.classList.remove('shake'); void chamberEl.offsetWidth; chamberEl.classList.add('shake');
      crumble(60);
      nextQuake = t + 9000 + Math.random() * 8000;
    }
    ctx.fillStyle = '#5a3a28';
    for (let i = crumbs.length - 1; i >= 0; i--) {
      const c = crumbs[i];
      c.vy += 0.12 * dt; c.x += c.vx * dt; c.y += c.vy * dt;
      if (c.y > h) { crumbs.splice(i, 1); continue; }
      ctx.fillRect(c.x, c.y, c.r, c.r);
    }
    raf = visible ? requestAnimationFrame(tick) : 0;
  };
  let visible = true;
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && !raf) { last = performance.now(); raf = requestAnimationFrame(tick); } });
  io.observe(root);
  raf = requestAnimationFrame(tick);
  return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); };
}

export function renderDrops(view, api) {
  view.innerHTML = `<section class="burrow" aria-labelledby="dropsTitle"><h1 id="dropsTitle" class="sr">Upcoming drops</h1>${surface()}${underground()}${chamber()}<canvas class="fx" aria-hidden="true"></canvas></section>`;
  const root = view.querySelector('.burrow');
  const list = view.querySelector('#dropsList');
  const stops = [];
  const actors = root.querySelector('.actors');
  const fit = () => { const k = Math.max(root.clientWidth / 1440, root.clientHeight / 1320); actors.style.transform = `translateX(-50%) scale(${k})`; };
  fit();
  const ro = new ResizeObserver(fit); ro.observe(root); stops.push(() => ro.disconnect());
  if (!reduced()) stops.push(startFx(root.querySelector('canvas.fx'), root, root.querySelector('#chamber')));
  let drops = null, shown = '';
  const cdHtml = cd => cd ? cd.split(' ').map(p => `<span>${esc(p)}</span>`).join('') : '<span>OUT NOW</span>';
  // builds the tags once (so their swinging isn't restarted), then only the countdowns tick
  const paint = () => {
    if (!drops) return;
    const now = Date.now();
    const soon = drops.filter(d => d.dropAt > now - 864e5).sort((a, b) => a.dropAt - b.dropAt);
    const key = soon.map(d => d.id + (countdown(d.dropAt, now) ? '' : '!')).join(',');
    if (key !== shown) {
      shown = key;
      list.innerHTML = !soon.length ? '<p class="empty-tag">nothing buried here yet. check back soon.</p>' : soon.map((d, i) => {
        const cd = countdown(d.dropAt, now);
        return `<article class="tagcard${cd ? '' : ' out'}" style="--r: ${[-2.5, 2, -1, 3, -3, 1.5][i % 6]}deg"><span class="nail"></span>
          <div class="type">${TYPE[d.type] || 'DROP'}</div><h3>${esc(d.title)}</h3><div class="when">${esc(when(d.dropAt))}</div>
          <div class="cd" data-at="${d.dropAt}">${cdHtml(cd)}</div>
          ${d.note ? `<div class="tnote">${esc(d.note)}</div>` : ''}</article>`;
      }).join('');
      return;
    }
    list.querySelectorAll('.cd[data-at]').forEach(el => { el.innerHTML = cdHtml(countdown(Number(el.dataset.at), now)); });
  };
  api.drops().then(d => { drops = d; paint(); }).catch(() => { list.innerHTML = '<p class="empty-tag">the tunnel caved in. refresh to dig again.</p>'; });
  const clock = setInterval(paint, 1000);
  stops.push(() => clearInterval(clock));
  return () => stops.forEach(s => s());
}
