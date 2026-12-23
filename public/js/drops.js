// Upcoming Drops, in the More Lore style: a giant stacked title, the countdown to the next drop,
// then every drop as a centered line of a tracklist.
import { countdown } from './logic.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const TYPE = { merch: 'MERCH', beat: 'BEAT', song: 'SONG', other: 'DROP' };
const when = at => new Date(at).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).toUpperCase();
const pad = n => String(n).padStart(2, '0');
const parts = (at, now) => {
  let s = Math.max(0, Math.floor((at - now) / 1000));
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60);
  return [d, h, m, s - m * 60];
};

export function renderDrops(view, api) {
  view.innerHTML = `<div class="lore-drops">
    <div class="drops-head print-bg"><h1 class="lore-title drops-title" aria-label="Upcoming drops"><span>UPCOMING</span><span>DROPS</span></h1><div class="drips" aria-hidden="true"></div></div>
    <div class="clock" id="clock" aria-live="off">
      ${['DAYS', 'HRS', 'MIN', 'SEC'].map((l, i) => `<div><b class="num" data-i="${i}">00</b><span>${l}</span></div>`).join('')}
    </div>
    <p class="next" id="nextName">loading…</p>
    <ol class="drop-list" id="dropList"></ol>
    <div class="drops-end"><a class="btn red" href="#/community">Shop what’s out</a></div>
  </div>`;
  const root = view.querySelector('.lore-drops');
  const clock = root.querySelector('#clock'), nextName = root.querySelector('#nextName'), list = root.querySelector('#dropList');
  let drops = null, shown = '';
  const paint = () => {
    if (!drops) return;
    const now = Date.now();
    const soon = drops.filter(d => d.dropAt > now - 864e5).sort((a, b) => a.dropAt - b.dropAt);
    const next = soon.find(d => d.dropAt > now);
    if (next) {
      nextName.innerHTML = `NEXT UP: <b>${esc(next.title)}</b> · ${esc(when(next.dropAt))}`;
      parts(next.dropAt, now).forEach((v, i) => { clock.querySelector(`.num[data-i="${i}"]`).textContent = pad(v); });
    } else {
      nextName.textContent = soon.length ? 'IT’S OUT NOW.' : 'NOTHING ON THE CLOCK YET. CHECK BACK SOON.';
      clock.querySelectorAll('.num').forEach(el => { el.textContent = '00'; });
    }
    clock.hidden = !next;
    const key = soon.map(d => d.id + (countdown(d.dropAt, now) ? '' : '!')).join(',');
    if (key !== shown) {
      shown = key;
      list.innerHTML = soon.map(d => `<li>
        <span class="drop-name">${esc(d.title)}</span>
        <span class="drop-meta">${TYPE[d.type] || 'DROP'} · ${esc(when(d.dropAt))}${d.note ? ` · ${esc(d.note)}` : ''}</span>
        <span class="drop-cd" data-at="${d.dropAt}"></span></li>`).join('');
    }
    list.querySelectorAll('.drop-cd').forEach(el => {
      const cd = countdown(Number(el.dataset.at), now);
      el.textContent = cd ? `DROPS IN ${cd.toUpperCase()}` : 'OUT NOW';
      el.classList.toggle('out', !cd);
    });
  };
  api.drops()
    .then(d => { drops = d || []; paint(); })
    .catch(() => { nextName.textContent = 'COULDN’T LOAD THE DROPS. REFRESH TO TRY AGAIN.'; clock.hidden = true; });
  const t = setInterval(paint, 1000);
  return () => clearInterval(t);
}
