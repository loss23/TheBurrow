// RichGXTH web app: router, shop, cart, library, seller desk and drops.
import { api, call, upload, shrinkImage, mediaUrl, configured, publicFees, getProfile, profileImg, sendHit, pictureDataUrl, getHome, getArtists, getShows } from './api.js';
import { money, DIGITAL, SELLER_TYPES, POSITIONS, splitFor, FONTS, PATTERNS, THEME_PRESETS, DEFAULT_THEME, cleanHandle, monthName } from './logic.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const view = $('#view');
let cleanup = null;

// ---------- toast ----------
let toastT;
function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 4200);
}
const busy = async (btn, fn) => {
  const label = btn?.innerHTML; if (btn) { btn.disabled = true; btn.innerHTML = 'hold on…'; }
  try { return await fn(); } catch (e) { toast(e.message, true); } finally { if (btn) { btn.disabled = false; btn.innerHTML = label; } }
};

// ---------- cart (kept in this browser) ----------
const CART = 'richgxth-cart';
const cart = {
  get: () => { try { return JSON.parse(localStorage.getItem(CART)) || []; } catch { return []; } },
  set(items) { try { localStorage.setItem(CART, JSON.stringify(items)); } catch {} $('#cartCount').textContent = items.reduce((n, i) => n + i.qty, 0); },
  add(l, size = '', qty = 1, sizes = null) {
    const items = cart.get();
    const same = items.find(i => i.id === l.id && i.size === size);
    const oneOnly = DIGITAL.has(l.type) || (l.type === 'bundle' && (l.parts || []).some(p => DIGITAL.has(p.type)));
    if (same && oneOnly) { toast('That’s already in your cart.'); return; }
    if (same) same.qty = Math.min(20, same.qty + qty);
    else items.push({ id: l.id, size, qty: oneOnly ? 1 : qty, title: l.title, price: priceFor(l, size), type: l.type, imageKey: l.imageKey || null, seller: l.official ? 'official' : l.sellerId, sellerName: l.official ? 'RichGXTH' : l.sellerName, ...(sizes ? { sizes } : {}) });
    cart.set(items); toast(`Added “${l.title}” to your cart.`);
    const c = $('#cartCount'); c.classList.remove('bump'); void c.offsetWidth; c.classList.add('bump');
  },
};
cart.set(cart.get());

// ---------- audio previews ----------
const player = $('#player');
let playingId = null;
function syncPlayButtons() {
  document.querySelectorAll('[data-play]').forEach(b => {
    const on = b.dataset.play === playingId && !player.paused;
    b.classList.toggle('playing', on);
    b.setAttribute('aria-label', on ? 'Pause preview' : 'Play preview');
    b.innerHTML = on ? ICON.pause : ICON.play;
    b.closest('.beat')?.classList.toggle('playing', on);
  });
}
function togglePlay(id, key) {
  if (playingId === id && !player.paused) { player.pause(); return; }
  if (playingId !== id) { player.src = mediaUrl(key); playingId = id; }
  player.play().catch(() => toast('Couldn’t play that preview.', true));
}
['play', 'pause', 'ended'].forEach(e => player.addEventListener(e, syncPlayButtons));
document.addEventListener('click', e => {
  const b = e.target.closest('[data-play]');
  if (b) { e.preventDefault(); togglePlay(b.dataset.play, b.dataset.key); }
});

const ICON = {
  play: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"></path></svg>',
  pause: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"></path></svg>',
};
const WAVE = '<svg class="wave" aria-hidden="true" width="200" height="36" viewBox="0 0 200 36" fill="none"><path d="M2 18 l8 -6 l6 14 l8 -20 l6 22 l8 -12 l6 6 l8 -16 l6 24 l8 -14 l6 8 l8 -10 l6 16 l8 -22 l6 18 l8 -8 l6 4 l8 -12 l6 16 l8 -6 l6 4 l8 -10 l6 8 l8 -4 l6 2 l8 -2" stroke="#5a1218" stroke-width="2.5" stroke-linejoin="round"></path></svg>';
const X = '<svg class="x" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M8 8 L92 92 M92 8 L8 92" stroke="#3a1418" stroke-width="1.5"></path></svg>';
const imgOf = l => l?.imageUrl || (l?.imageKey ? mediaUrl(l.imageKey) : '');
const pic = (l, label) => imgOf(l) ? `<img src="${esc(imgOf(l))}" alt="" loading="lazy" decoding="async">` : `${X}<span style="position: relative; background: #0f0909; padding: 2px 8px">${esc(label)}</span>`;
const priceFor = (l, size = '') => l.prices?.[size] ?? l.price;
const priceLabel = l => { const v = Object.values(l.prices || {}); return v.length > 1 && Math.min(...v) !== Math.max(...v) ? 'from ' + money(Math.min(...v)) : money(l.price); };
const soldOut = l => l.type === 'merch' && l.stock === 0;
// a seller's name, linked to their profile when they have one
const byLink = (l, name = l.sellerName) => l.sellerHandle && !l.official ? `<a href="#/@${esc(l.sellerHandle)}" class="who-link">${esc(name)}</a>` : esc(name);

// ---------- sign in ----------
const dlg = $('#signin');
let signUp = false;
function openSignIn() {
  if (!configured) { toast('Sign-in turns on once the site is connected to Firebase.', true); return; }
  signUp = false; setMode(); $('#signinErr').hidden = true; dlg.showModal();
}
function setMode() {
  $('#nameWrap').hidden = !signUp;
  $('#emailBtn').textContent = signUp ? 'Make my account' : 'Sign in';
  $('#modeBtn').textContent = signUp ? 'Already have an account? Sign in' : 'New here? Make an account';
  $('#signinForm').pass.autocomplete = signUp ? 'new-password' : 'current-password';
}
$('#modeBtn').onclick = () => { signUp = !signUp; setMode(); };
$('#closeSign').onclick = () => dlg.close();
const signErr = e => { const p = $('#signinErr'); p.textContent = e.message; p.hidden = false; };
$('#googleBtn').onclick = async () => { try { await api.signInGoogle(); dlg.close(); } catch (e) { signErr(e); } };
$('#signinForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  try {
    if (signUp) await api.signUpEmail(f.email.value.trim(), f.pass.value, f.name.value.trim());
    else await api.signInEmail(f.email.value.trim(), f.pass.value);
    dlg.close(); f.reset();
  } catch (err) { signErr(err); }
});
$('#signBtn').onclick = () => api.user ? api.signOut().then(() => { toast('Signed out.'); location.hash = '#/'; }) : openSignIn();
let lastUid;
api.onAuth(u => {
  $('#signBtn').textContent = u ? 'Sign out' : 'Sign in';
  $('#libLink').hidden = !u;
  // re-draw signed-in pages only when the person actually changes (not on the first report at load)
  const uid = u?.uid || null;
  if (lastUid !== undefined && uid !== lastUid && /^#\/(sell|library|cart|admin|profile|@)/.test(location.hash)) route();
  lastUid = uid;
});

// ---------- shared bits ----------
const wrap = html => `<div class="wrap">${html}</div>`;
const needSignIn = (what) => wrap(`<section class="block"><div class="empty"><p class="salt" style="font-size: 26px; color: var(--ink)">sign in to ${esc(what)}</p><button class="btn red" type="button" data-signin>Sign in</button></div></section>`);
document.addEventListener('click', e => { if (e.target.closest('[data-signin]')) openSignIn(); });
const previewBanner = () => configured ? '' : `<div class="note" style="margin: 24px 0 0">Preview mode: the site isn’t connected to its database yet, so the shop is empty and sign-in is off.</div>`;

// ---------- home ----------
// ---------- cards used across the shop ----------
const merchCard = l => `
    <article class="card"><span class="tape" aria-hidden="true"></span>
      <a href="#/item/${esc(l.id)}" class="ph" aria-label="${esc(l.title)}">${pic(l, '[NO PHOTO]')}${l.official ? '<span class="badge">OFFICIAL</span>' : ''}${soldOut(l) ? '<span class="soldout">sold out</span>' : ''}</a>
      <h3><a href="#/item/${esc(l.id)}">${esc(l.title)}</a></h3>
      <div class="row"><span>${l.official ? 'RichGXTH' : byLink(l)}</span><span style="color: var(--ink)">${priceLabel(l)}</span></div>
      <a href="#/item/${esc(l.id)}" class="btn" style="width: 100%">${soldOut(l) ? 'Sold out' : 'View'}</a>
    </article>`;
const beatRow = l => `
    <div class="beat">
      <button type="button" class="play" data-play="${esc(l.id)}" data-key="${esc(l.previewKey)}" aria-label="Play preview">${ICON.play}</button>
      <div class="who titlebox"><a href="#/item/${esc(l.id)}" class="hd" style="font-size: 22px">${esc(l.title)}</a><div class="dim" style="font-size: 18px">prod. ${byLink(l)}</div><div class="meta-sm">${[l.bpm ? l.bpm + ' BPM' : '', l.musicKey].filter(Boolean).map(esc).join(' · ')}</div></div>
      ${WAVE}
      <div class="meta">${[l.bpm ? l.bpm + ' BPM' : '', l.musicKey].filter(Boolean).map(esc).join(' · ') || '—'}</div>
      <div class="price">${money(l.price)}</div>
      <button type="button" class="btn" data-add="${esc(l.id)}">License</button>
    </div>`;
const songCard = l => `
    <article class="song">
      <div class="cover"><a href="#/item/${esc(l.id)}" style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: center" aria-label="${esc(l.title)}">${imgOf(l) ? `<img src="${esc(imgOf(l))}" alt="" loading="lazy" decoding="async">` : '<span class="dim">[COVER ART]</span>'}</a>
        <button type="button" class="play big" data-play="${esc(l.id)}" data-key="${esc(l.previewKey)}" aria-label="Play preview">${ICON.play}</button></div>
      <h3><a href="#/item/${esc(l.id)}">${esc(l.title)}</a></h3>
      <div class="row" style="display: flex; justify-content: space-between"><span class="dim">${l.artist ? esc(l.artist) : byLink(l)}</span><span>${money(l.price)}</span></div>
      <button type="button" class="btn small" data-add="${esc(l.id)}">Add to cart</button>
    </article>`;
const bundleCard = l => {
  const imgs = (l.parts || []).map(imgOf).filter(Boolean).slice(0, 4);
  const save = (l.worth || 0) - l.price;
  return `
    <article class="card bundle-card"><span class="tape" aria-hidden="true"></span>
      <a href="#/item/${esc(l.id)}" class="ph collage c${Math.max(1, imgs.length)}" aria-label="${esc(l.title)}">${imgs.length ? imgs.map(u => `<img src="${esc(u)}" alt="" loading="lazy" decoding="async">`).join('') : `${X}<span style="position: relative; background: #0f0909; padding: 2px 8px">[BUNDLE]</span>`}
        <span class="badge">${l.official ? 'OFFICIAL ' : ''}BUNDLE</span>${save > 0 ? `<span class="save">save ${money(save)}</span>` : ''}</a>
      <h3><a href="#/item/${esc(l.id)}">${esc(l.title)}</a></h3>
      <div class="row"><span>${l.official ? 'RichGXTH' : byLink(l)} · ${(l.items || []).length} items</span><span style="color: var(--ink)">${money(l.price)}</span></div>
      <a href="#/item/${esc(l.id)}" class="btn" style="width: 100%">View bundle</a>
    </article>`;
};
// any listing as a grid card (merch card, bundle card, or a song-style card for beats and songs)
const anyCard = l => l.type === 'merch' ? merchCard(l) : l.type === 'bundle' ? bundleCard(l) : songCard(l);
// a bundle only shows while every item in it is still for sale
const sellable = all => { const live = new Set(all.map(l => l.id)); return all.filter(l => l.type !== 'bundle' || (l.items || []).every(id => live.has(id))); };
const artistTile = (a, extra = '') => `<a href="#/@${esc(a.handle)}" class="artist">
    ${avatarHtml(a.uid, a.avatarV, a.name, 'mid')}
    <span class="artist-name">${esc(a.name)}</span>
    <span class="artist-role">${esc([a.position, a.type && SELLER_TYPES[a.type]].filter(Boolean)[0] || '')}</span>
    ${a.with && a.with !== 'Independent' ? `<span class="artist-with">with ${esc(a.with)}</span>` : ''}${extra}</a>`;
const wireAdds = (list) => {
  view.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { const l = list.find(x => x.id === b.dataset.add); if (l) cart.add(l); });
  syncPlayButtons();
};
const sectionHead = (title, sub, link) => `<div class="sechead"><div><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div>${link || ''}</div>`;

// ---------- home ----------
async function home(section) {
  view.innerHTML = `${previewBanner() ? wrap(previewBanner()) : ''}
    <header class="lore-cover" id="top"><h1 class="lore-title" aria-label="RichGXTH"><span>RICH</span><span>GXTH</span></h1></header>`
    + wrap(`
    <nav class="tracklist" aria-label="Shop">
      <p class="tracklist-title">MERCH, BEATS &amp; SONGS FROM THE UNDERGROUND</p>
      ${[['#/community/merch', 'MERCH'], ['#/community/beats', 'BEATS'], ['#/community/songs', 'SONGS'], ['#/community/bundles', 'BUNDLES'], ['#/community/artists', 'ARTISTS'], ['#/roster', 'ROSTER'], ['#/drops', 'UPCOMING DROPS'], ['#shows', 'SHOWS'], ['#/sell', 'SELL WITH US']].map(([h, t]) => `<a href="${h}">${t}</a>`).join('')}
    </nav>
    <section class="block" id="official">${sectionHead('Official drops', 'straight from RichGXTH.', '<a href="#/drops" class="btn">What’s coming</a>')}<div id="officialGrid" class="grid"><p class="dim">loading…</p></div></section>
    <section class="block" id="aotm"><div id="aotmBox"></div></section>
    <section class="block" id="trending">${sectionHead('Trending', 'what’s selling this week.')}<div id="trendGrid" class="grid"><p class="dim">loading…</p></div></section>
    <section class="block" id="fresh">${sectionHead('New releases', 'fresh from the community.', '<a href="#/community" class="btn">See everything</a>')}<div id="freshGrid" class="grid"><p class="dim">loading…</p></div></section>
    <section class="block" id="rosterPeek"></section>
    <section class="block" id="shows">${sectionHead('Upcoming shows', 'dates, venues and tickets.')}<div id="showList" class="show-list"><p class="dim">loading…</p></div></section>
    <section class="block sell-cta"><h2 class="hd">Sell your beats &amp; merch here</h2>
      <p class="dim">List your stuff and get paid out through Stripe. The platform keeps a <span data-fee>15</span>% fee on community sales. Sellers are approved by hand.</p>
      <a href="#/sell" class="btn red">Start selling</a></section>`);
  loadShows();
  view.querySelector('.tracklist a[href="#shows"]').onclick = e => { e.preventDefault(); document.getElementById('shows')?.scrollIntoView({ behavior: 'smooth' }); };
  if (section) requestAnimationFrame(() => document.getElementById(section)?.scrollIntoView());
  showFees();
  const [rawAll, hd] = await Promise.all([api.listings().catch(e => { toast(e.message, true); return []; }), getHome().catch(() => null)]);
  const all = sellable(rawAll);
  if (!document.getElementById('officialGrid')) return;
  const none = (what, link = '') => `<div class="empty" style="grid-column: 1 / -1">${what}${link}</div>`;
  const official = all.filter(l => l.official);
  $('#officialGrid').innerHTML = official.length ? official.slice(0, 8).map(anyCard).join('') : none('no official drops out right now.', ' <a href="#/drops" class="accent">see what’s coming</a>.');
  const byId = Object.fromEntries(all.map(l => [l.id, l]));
  let trend = (hd?.trending || []).map(x => byId[x.id]).filter(Boolean);
  if (trend.length < 4) trend = [...trend, ...all.filter(l => (l.sold || 0) > 0 && !trend.includes(l)).sort((a, b) => (b.sold || 0) - (a.sold || 0))].slice(0, 8);
  $('#trendGrid').innerHTML = trend.length ? trend.slice(0, 8).map(anyCard).join('') : none('nothing’s moving yet. be the first to cop.');
  const fresh = all.filter(l => !l.official).slice(0, 8);
  $('#freshGrid').innerHTML = fresh.length ? fresh.map(anyCard).join('') : none('no community drops yet.', ' <a href="#/sell" class="accent">be the first to sell</a>.');
  // Artist of the Month, or this month's race when there's no winner yet
  const a = hd?.artistOfMonth;
  if (a) {
    const theirs = all.filter(l => l.sellerHandle === a.handle).slice(0, 4);
    $('#aotmBox').innerHTML = `<div class="aotm">
      <div class="aotm-badge">Artist of the month</div>
      <div class="aotm-main"><a href="#/@${esc(a.handle)}" class="aotm-av">${avatarHtml(a.uid, a.avatarV, a.name, 'big')}</a>
        <div><p class="aotm-month">${esc(monthName(hd.lastMonth))}</p><h2 class="aotm-name"><a href="#/@${esc(a.handle)}">${esc(a.name)}</a></h2>
          <p class="dim" style="margin: 0 0 6px">${esc([a.position, a.with && a.with !== 'Independent' ? `with ${a.with}` : 'Independent'].filter(Boolean).join(' · '))}</p>
          ${a.headline ? `<p style="margin: 0 0 8px; font-style: italic">“${esc(a.headline)}”</p>` : ''}
          ${a.units ? `<p class="aotm-units">${a.units} ${a.units === 1 ? 'item' : 'items'} sold last month</p>` : ''}
          <a href="#/@${esc(a.handle)}" class="btn red" style="margin-top: 14px">See their page</a></div></div>
      ${theirs.length ? `<div class="grid aotm-grid">${theirs.map(anyCard).join('')}</div>` : ''}</div>`;
  } else {
    const race = hd?.race || [];
    $('#aotmBox').innerHTML = `${sectionHead('Artist of the Month', `whoever sells the most this month takes the crown for ${esc(hd ? monthName(hd.month) : 'this month')}.`, '', 1)}
      ${race.length ? `<ol class="race">${race.map((r, i) => `<li>${artistTile(r, `<span class="race-n">#${i + 1} · ${r.units} sold</span>`)}</li>`).join('')}</ol>` : '<div class="empty">no sales yet this month. the crown is up for grabs.</div>'}`;
  }
  const roster = hd?.roster || [];
  $('#rosterPeek').innerHTML = roster.length ? `${sectionHead('The roster', 'artists and partners down with RichGXTH.', '<a href="#/roster" class="btn">Full roster</a>', -2)}
    <div class="artists">${roster.slice(0, 8).map(r => artistTile(r)).join('')}</div>` : '';
  wireAdds(all);
}

// ---------- community: every artist and every item ----------
const COMM_TABS = [['artists', 'Artists'], ['merch', 'Merch'], ['beats', 'Beats'], ['songs', 'Songs'], ['bundles', 'Bundles']];
const commState = { q: '', sort: 'new', who: 'all', kind: 'all' };
async function community(tab = 'artists') {
  if (!COMM_TABS.some(t => t[0] === tab)) tab = 'artists';
  const sorts = tab === 'artists' ? [['new', 'Newest'], ['name', 'A–Z']] : [['new', 'Newest'], ['best', 'Best selling'], ['low', 'Price: low to high'], ['high', 'Price: high to low']];
  if (!sorts.some(s => s[0] === commState.sort)) commState.sort = 'new';
  view.innerHTML = wrap(`<section class="block">
    ${sectionHead('Community', 'every artist, producer and brand on RichGXTH, and everything they sell.', '<a href="#/roster" class="btn">The roster</a>')}
    <nav class="tabs portal-tabs" aria-label="Community">${COMM_TABS.map(([k, v]) => `<a href="#/community/${k}" class="btn small ${k === tab ? 'red' : ''}" ${k === tab ? 'aria-current="page"' : ''}>${v}</a>`).join('')}</nav>
    <div class="finder">
      <label class="find-q"><span class="sr-only">Search</span><input type="search" id="q" value="${esc(commState.q)}" placeholder="${tab === 'artists' ? 'search names, crews, positions' : 'search titles and sellers'}" autocomplete="off"></label>
      <label><span class="sr-only">Sort</span><select id="sort">${sorts.map(([k, v]) => `<option value="${k}" ${k === commState.sort ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      ${tab === 'artists' ? `<label><span class="sr-only">Type</span><select id="kind"><option value="all">Everyone</option>${Object.entries(SELLER_TYPES).map(([k, v]) => `<option value="${k}" ${commState.kind === k ? 'selected' : ''}>${v}s</option>`).join('')}</select></label>`
        : `<label><span class="sr-only">Seller</span><select id="who">${[['all', 'Everyone'], ['official', 'Official only'], ['community', 'Community only']].map(([k, v]) => `<option value="${k}" ${commState.who === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`}
    </div>
    <p class="dim" id="count" style="margin: 12px 0" aria-live="polite"></p>
    <div id="results"><p class="dim">digging…</p></div></section>`);
  let rows;
  try { rows = tab === 'artists' ? (await getArtists()).artists : sellable(await api.listings()).filter(l => l.type === { merch: 'merch', beats: 'beat', songs: 'song', bundles: 'bundle' }[tab]); }
  catch (e) { $('#results').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const box = $('#results');
  const draw = () => {
    const q = commState.q.trim().toLowerCase();
    let list = rows.filter(x => !q || (tab === 'artists' ? [x.name, x.handle, x.position, x.with, x.headline] : [x.title, x.sellerName, x.artist, x.sellerHandle, x.musicKey]).some(v => String(v || '').toLowerCase().includes(q)));
    if (tab === 'artists') {
      if (commState.kind !== 'all') list = list.filter(a => a.type === commState.kind);
      if (commState.sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    } else {
      if (commState.who !== 'all') list = list.filter(l => !!l.official === (commState.who === 'official'));
      const price = l => l.type === 'merch' ? priceFor(l, (l.sizes || []).find(z => !l.unavailable?.includes(z)) || '') : l.price;
      if (commState.sort === 'best') list = [...list].sort((a, b) => (b.sold || 0) - (a.sold || 0));
      if (commState.sort === 'low') list = [...list].sort((a, b) => price(a) - price(b));
      if (commState.sort === 'high') list = [...list].sort((a, b) => price(b) - price(a));
    }
    $('#count').textContent = `${list.length} ${tab === 'artists' ? (list.length === 1 ? 'artist' : 'artists') : (list.length === 1 ? 'item' : 'items')}${q ? ` matching “${commState.q.trim()}”` : ''}`;
    if (!list.length) { box.innerHTML = `<div class="empty">${rows.length ? 'nothing matches. try another search.' : tab === 'artists' ? 'no approved artists yet.' : `no ${tab} yet. <a href="#/sell" class="accent">be the first to sell some</a>.`}</div>`; return; }
    box.innerHTML = tab === 'artists' ? `<div class="artists">${list.map(a => artistTile(a)).join('')}</div>`
      : tab === 'beats' ? `<div class="beats">${list.map(beatRow).join('')}</div>`
      : tab === 'songs' ? `<div class="grid">${list.map(songCard).join('')}</div>` : tab === 'bundles' ? `<div class="grid">${list.map(bundleCard).join('')}</div>` : `<div class="grid">${list.map(merchCard).join('')}</div>`;
    if (tab !== 'artists') wireAdds(list);
  };
  draw();
  let t;
  $('#q').oninput = e => { clearTimeout(t); t = setTimeout(() => { commState.q = e.target.value; draw(); }, 150); };
  $('#sort').onchange = e => { commState.sort = e.target.value; draw(); };
  if ($('#who')) $('#who').onchange = e => { commState.who = e.target.value; draw(); };
  if ($('#kind')) $('#kind').onchange = e => { commState.kind = e.target.value; draw(); };
}

// ---------- roster: who's with who ----------
async function rosterPage() {
  view.innerHTML = wrap(`<section class="block">${sectionHead('The roster', 'artists and partners down with RichGXTH, by crew.', '<a href="#/community" class="btn">Everyone on RichGXTH</a>')}<div id="rosterBody"><p class="dim">digging…</p></div></section>`);
  let hd;
  try { hd = await getHome(); } catch (e) { $('#rosterBody').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const roster = hd.roster || [];
  if (!roster.length) { $('#rosterBody').innerHTML = '<div class="empty">the roster drops soon.</div>'; return; }
  // keep the admin's order: crews appear in the order their first member does
  const groups = [];
  for (const r of roster) {
    const k = r.with || 'Independent';
    let g = groups.find(x => x.name === k);
    if (!g) groups.push(g = { name: k, people: [] });
    g.people.push(r);
  }
  $('#rosterBody').innerHTML = `<div class="roster-sum dim">${roster.length} on the roster · ${groups.length} ${groups.length === 1 ? 'crew' : 'crews'}</div>
    ${groups.map(g => `<div class="crew"><h3 class="crew-name">${esc(g.name)}</h3>
      <div class="roster-list">${g.people.map(r => `<a href="#/@${esc(r.handle)}" class="roster-row">
        ${avatarHtml(r.uid, r.avatarV, r.name, 'small')}
        <span class="rr-name">${esc(r.name)}<small>@${esc(r.handle)}</small></span>
        <span class="rr-pos">${esc(r.position || 'Partner')}</span>
        <span class="rr-type dim">${esc(r.type && SELLER_TYPES[r.type].toLowerCase() !== String(r.position || '').toLowerCase() ? SELLER_TYPES[r.type] : '')}</span></a>`).join('')}</div></div>`).join('')}`;
}

// ---------- one item ----------
async function item(id) {
  view.innerHTML = wrap('<section class="block"><p class="dim">digging…</p></section>');
  const l = await api.listing(id).catch(() => null);
  if (l && !l.deleted && l.type === 'bundle') { await bundlePage(l); return; }
  if (!l || l.deleted) { view.innerHTML = wrap('<section class="block"><div class="empty">that one’s gone. <a href="#/" class="accent">back to the shop</a></div></section>'); return; }
  const owned = api.user && DIGITAL.has(l.type) ? (await api.myPurchases().catch(() => [])).some(p => p.listingId === id) : false;
  const digital = DIGITAL.has(l.type);
  view.innerHTML = wrap(`<div class="item">
    <div class="art"><div class="${digital ? 'cover' : 'ph'}" style="${digital ? '' : 'border-style: solid'}">${pic(l, digital ? '[COVER ART]' : '[NO PHOTO]')}${l.official ? '<span class="badge">OFFICIAL</span>' : ''}
      ${l.previewKey ? `<button type="button" class="play big" data-play="${esc(l.id)}" data-key="${esc(l.previewKey)}" aria-label="Play preview">${ICON.play}</button>` : ''}</div></div>
    <div class="info">
      <p class="dim" style="margin: 0">${esc({ merch: 'merch', beat: 'beat', song: 'song' }[l.type])} · ${l.type === 'beat' ? 'prod. ' : 'by '}${l.type === 'song' && l.artist ? esc(l.artist) : byLink(l)}</p>
      <h1 class="rough">${esc(l.title)}</h1>
      <div class="price-big" id="itemPrice">${money(priceFor(l, (l.sizes || []).find(z => !l.unavailable?.includes(z)) || ''))}</div>
      ${l.type === 'beat' ? `<p class="dim" style="margin: 0">${[l.bpm ? l.bpm + ' BPM' : '', l.musicKey].filter(Boolean).map(esc).join(' · ')}</p>` : ''}
      ${l.description ? `<p style="margin: 0; white-space: pre-line">${esc(l.description)}</p>` : ''}
      ${!l.active ? '<p class="note">Not for sale right now.</p>' : owned ? `<p class="note">You own this. <a href="#/library" class="accent">Download it from your library</a>.</p>` : `
        ${l.type === 'merch' && l.sizes?.length ? `<fieldset style="border: none; padding: 0; margin: 0"><legend class="dim" style="margin-bottom: 6px">Size</legend><div class="sizes">${(() => { const first = l.sizes.find(z => !l.unavailable?.includes(z)); return l.sizes.map(z => { const out = l.unavailable?.includes(z); return `<label class="check" style="${out ? 'opacity: 0.4; text-decoration: line-through' : ''}"><input type="radio" name="size" value="${esc(z)}" ${z === first ? 'checked' : ''} ${out ? 'disabled' : ''}> ${esc(z)}</label>`; }).join(''); })()}</div></fieldset>` : ''}
        ${l.type === 'merch' ? `<label style="max-width: 140px">Quantity<input type="number" id="qty" min="1" max="20" value="1"></label>` : ''}
        ${soldOut(l) ? '<p class="note">Sold out.</p>' : `<button type="button" class="btn red" id="addBtn" style="align-self: flex-start">${l.type === 'beat' ? 'Add license to cart' : 'Add to cart'}</button>`}
        ${l.type === 'beat' ? '<p class="dim" style="margin: 0; font-size: 17px">Buying gets you the full file to download. Check the description for license terms.</p>' : ''}`}
    </div></div>`);
  view.querySelectorAll('input[name=size]').forEach(r => r.addEventListener('change', () => { $('#itemPrice').textContent = money(priceFor(l, r.value)); }));
  $('#addBtn')?.addEventListener('click', () => cart.add(l, view.querySelector('input[name=size]:checked')?.value || '', Math.max(1, Math.min(20, Number($('#qty')?.value) || 1))));
  syncPlayButtons();
}

async function bundlePage(l) {
  const all = await api.listings().catch(() => []);
  const byId = Object.fromEntries(all.map(x => [x.id, x]));
  const parts = (l.items || []).map(id => byId[id] || null);
  const ok = l.active && parts.every(Boolean);
  const owned = api.user ? new Set((await api.myPurchases().catch(() => [])).map(p => p.listingId)) : new Set();
  const ownedPart = parts.find(p => p && DIGITAL.has(p.type) && owned.has(p.id));
  const merch = parts.filter(p => p?.type === 'merch' && p.sizes?.length);
  const oneOnly = parts.some(p => p && DIGITAL.has(p.type));
  const save = (l.worth || 0) - l.price;
  view.innerHTML = wrap(`<div class="item">
    <div class="art"><div class="ph collage c${Math.min(4, Math.max(1, parts.filter(p => p && imgOf(p)).length))}" style="border-style: solid">${parts.filter(p => p && imgOf(p)).slice(0, 4).map(p => `<img src="${esc(imgOf(p))}" alt="" decoding="async">`).join('') || pic(l, '[BUNDLE]')}<span class="badge">${l.official ? 'OFFICIAL ' : ''}BUNDLE</span></div></div>
    <div class="info">
      <p class="dim" style="margin: 0">bundle · ${(l.items || []).length} items · by ${l.official ? 'RichGXTH' : byLink(l)}</p>
      <h1 class="rough">${esc(l.title)}</h1>
      <div style="display: flex; align-items: baseline; gap: 14px; flex-wrap: wrap"><div class="price-big">${money(l.price)}</div>${save > 0 ? `<span class="dim" style="text-decoration: line-through">${money(l.worth)}</span><span class="save-inline">save ${money(save)}</span>` : ''}</div>
      ${l.description ? `<p style="margin: 0; white-space: pre-line">${esc(l.description)}</p>` : ''}
      <div class="bundle-parts"><h2 class="hd" style="margin: 0 0 6px; font-size: 22px">What’s inside</h2>
        ${(l.items || []).map((id, i) => { const p = parts[i]; const snap = (l.parts || []).find(x => x.id === id) || {}; return `<div class="bp">
          ${p?.previewKey ? `<button type="button" class="play" data-play="${esc(p.id)}" data-key="${esc(p.previewKey)}" aria-label="Play preview">${ICON.play}</button>` : `<span class="bp-img">${imgOf(p || snap) ? `<img src="${esc(imgOf(p || snap))}" alt="" loading="lazy">` : ''}</span>`}
          <div class="bp-t">${p ? `<a href="#/item/${esc(p.id)}">${esc(p.title)}</a>` : `<span>${esc(snap.title || 'Item')}</span> <span class="pill off">not for sale</span>`}<div class="dim">${esc((p || snap).type || '')}${p ? ` · ${priceLabel(p)} on its own` : ''}${p && owned.has(p.id) ? ' · <b>you own this</b>' : ''}</div></div>
          ${p?.type === 'merch' && p.sizes?.length ? `<label class="bp-size">Size<select data-size="${esc(p.id)}"><option value="">Pick</option>${p.sizes.map(z => `<option ${p.unavailable?.includes(z) ? 'disabled' : ''}>${esc(z)}</option>`).join('')}</select></label>` : ''}</div>`; }).join('')}</div>
      ${!ok ? '<p class="note">Not for sale right now: something inside it isn’t available.</p>' : ownedPart ? `<p class="note">You already own “${esc(ownedPart.title)}”, which is in this bundle.</p>` : `
        ${merch.length && !oneOnly ? '<label style="max-width: 140px">Quantity<input type="number" id="qty" min="1" max="20" value="1"></label>' : ''}
        <button type="button" class="btn red" id="addBtn" style="align-self: flex-start">Add bundle to cart</button>`}
    </div></div>`);
  $('#addBtn')?.addEventListener('click', () => {
    const sizes = {};
    for (const sel of view.querySelectorAll('[data-size]')) {
      if (!sel.value) { toast(`Pick a size for “${byId[sel.dataset.size].title}”.`, true); sel.focus(); return; }
      sizes[sel.dataset.size] = sel.value;
    }
    const label = merch.map(p => `${p.title} ${sizes[p.id]}`).join(', ');
    cart.add(l, label, Math.max(1, Math.min(20, Number($('#qty')?.value) || 1)), Object.keys(sizes).length ? sizes : null);
  });
  syncPlayButtons();
}

// ---------- cart ----------
async function cartView() {
  const items = cart.get();
  const one = items.length && (await publicFees()).checkoutMode === 'cart'; // single-cart checkout is on
  if (!items.length) { view.innerHTML = wrap('<section class="block"><div class="sechead"><h2 class="rough">Cart</h2></div><div class="empty">your cart is empty. <a href="#/" class="accent">go dig</a>.</div></section>'); return; }
  const groups = {};
  items.forEach((it, i) => { (groups[it.seller] ||= { name: it.sellerName, items: [] }).items.push({ ...it, i }); });
  const sum = list => list.reduce((n, it) => n + it.price * it.qty, 0);
  view.innerHTML = wrap(`<section class="block"><div class="sechead"><div><h2 class="rough">Cart</h2><p>${one ? 'one checkout for everything. each seller gets their share.' : 'each seller checks out separately, so they get paid directly.'}</p></div></div>
    <div class="stack" style="gap: 40px">${Object.entries(groups).map(([k, g]) => `
      <div class="panel"><h3 class="hd" style="margin: 0 0 6px; font-size: 26px">from ${esc(g.name)}</h3>
        ${g.items.map(it => `<div class="rowline"><div><a href="#/item/${esc(it.id)}" class="hd">${esc(it.title)}</a>${it.size ? ` <span class="dim">(${esc(it.size)})</span>` : ''}<div class="dim" style="font-size: 17px">${esc(it.type)} · ${money(it.price)}${it.qty > 1 ? ` × ${it.qty}` : ''}</div></div>
          <button type="button" class="btn small" data-remove="${it.i}" aria-label="Remove ${esc(it.title)}">Remove</button></div>`).join('')}
        <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 14px; margin-top: 18px">
          <span class="salt" style="font-size: 24px">${money(sum(g.items))}</span>
          ${one ? '' : `<button type="button" class="btn red" data-checkout="${esc(k)}">Check out with ${esc(g.name)}</button>`}</div></div>`).join('')}</div>
    ${one ? `<div class="cart-total"><span class="salt">Total ${money(sum(items))}</span><button type="button" class="btn red" data-checkout="*">Check out</button></div>` : ''}
    <p class="dim" style="font-size: 17px">Payments are handled by Stripe. Shipping details are asked for at checkout for merch.</p></section>`);
  view.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => { const a = cart.get(); a.splice(Number(b.dataset.remove), 1); cart.set(a); cartView(); });
  view.querySelectorAll('[data-checkout]').forEach(b => b.onclick = () => {
    if (!api.user) { openSignIn(); return; }
    busy(b, async () => {
      const mine = cart.get().filter(it => b.dataset.checkout === '*' || it.seller === b.dataset.checkout).map(({ id, qty, size, sizes }) => ({ id, qty, size, ...(sizes ? { sizes } : {}) }));
      const r = await call('checkout', { items: mine });
      sessionStorage.setItem('richgxth-paying', b.dataset.checkout);
      location.href = r.url;
    });
  });
}

// ---------- library ----------
async function library() {
  if (!api.user) { view.innerHTML = needSignIn('see your library'); return; }
  const paid = new URLSearchParams(location.hash.split('?')[1] || '').get('paid');
  if (paid) {
    const seller = sessionStorage.getItem('richgxth-paying');
    if (seller) { cart.set(seller === '*' ? [] : cart.get().filter(it => it.seller !== seller)); sessionStorage.removeItem('richgxth-paying'); }
  }
  view.innerHTML = wrap(`<section class="block"><div class="sechead"><div><h2 class="rough">Library</h2><p>your beats, songs and orders.</p></div>
      <a href="${api.profile?.profile ? `#/@${esc(api.profile.profile.handle)}` : '#/profile'}" class="btn">${api.profile?.profile ? 'My profile' : 'Make your profile'}</a></div>
    ${paid ? '<p class="note" id="paidNote">Payment received. Your stuff shows up here in a few seconds.</p>' : ''}
    <h3 class="hd" style="font-size: 30px; margin: 32px 0 8px">Downloads</h3><div id="dl"><p class="dim">digging…</p></div>
    <h3 class="hd" style="font-size: 30px; margin: 48px 0 8px">Orders</h3><div id="ord"></div></section>`);
  const load = async () => {
    const [purchases, orders] = await Promise.all([api.myPurchases(), api.myOrders()]);
    $('#dl').innerHTML = purchases.length ? purchases.map(p => `<div class="rowline"><div><a href="#/item/${esc(p.listingId)}" class="hd">${esc(p.title)}</a><div class="dim" style="font-size: 17px">${esc(p.type)}</div></div>
      <button type="button" class="btn small" data-dl="${esc(p.listingId)}">Download</button></div>`).join('') : '<p class="dim">nothing yet.</p>';
    $('#ord').innerHTML = orders.length ? orders.map(o => `<div class="rowline"><div><span class="hd">${esc(o.lines.map(l => l.title + (l.qty > 1 ? ' ×' + l.qty : '')).join(', '))}</span>
      <div class="dim" style="font-size: 17px">from ${esc(o.sellerName)} · ${money(o.total)}</div></div>
      ${o.needsShipping ? `<span class="pill ${o.shipStatus === 'shipped' ? 'ok' : 'warn'}">${o.shipStatus === 'shipped' ? 'shipped' + (o.tracking ? ' · ' + esc(o.tracking) : '') : 'getting packed'}</span>` : '<span class="pill ok">paid</span>'}</div>`).join('') : '<p class="dim">no orders yet.</p>';
    view.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => busy(b, async () => {
      const { path } = await call('downloadLink', { listingId: b.dataset.dl });
      const { apiUrl } = await import('../firebase-config.js');
      location.href = String(apiUrl).replace(/\/$/, '') + path;
    }));
    return orders.some(o => o.id === paid);
  };
  try {
    let found = await load();
    // the webhook can land a moment after Stripe sends people back
    for (let i = 0; paid && !found && i < 6; i++) { await new Promise(r => setTimeout(r, 2500)); found = await load(); }
    if (paid && found) $('#paidNote').textContent = 'Payment received. Thanks for supporting the underground.';
  } catch (e) { toast(e.message, true); }
}

// ---------- seller desk ----------
async function sell() {
  if (!api.user) { view.innerHTML = needSignIn('start selling'); return; }
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  let me = api.profile || await api.refreshProfile();
  if (q.get('payouts') === 'done') me = { ...me, ...(await call('payoutStatus').catch(() => ({}))) };
  if (!me) {
    view.innerHTML = wrap(`<section class="block"><div class="sechead"><h2>Sell</h2></div>
      <div class="empty"><p class="salt" style="font-size: 24px; color: var(--ink)">selling isn’t switched on yet</p>
      <p>The payment server isn’t answering, so payouts and listings can’t load right now.</p>
      <p class="dim" style="font-size: 16px">${esc(api.profileError || 'No response from the server.')}</p>
      <button type="button" class="btn" id="retrySell">Try again</button></div></section>`);
    $('#retrySell').onclick = () => sell();
    return;
  }
  if (!me.canSell) { applyView(me); return; }
  const TABS = [['listings', 'Listings'], ['orders', 'Orders'], ['stats', 'Stats'], ['payouts', 'Payouts & store'], ['profile', 'Profile']];
  const [, , want] = location.hash.split('?')[0].split('/');
  const tab = TABS.some(t => t[0] === want) ? want : q.get('payouts') ? 'payouts' : 'listings';
  const todo = [!me.payoutsReady && ['payouts', 'set up payouts'], !me.shopify && ['payouts', 'connect your Shopify store'], !me.profile && ['profile', 'make your profile']].filter(Boolean);
  view.innerHTML = wrap(`<section class="block">
    <div class="sechead"><div><h2 class="rough">Seller desk</h2><p>list beats, songs and merch. you keep <span data-keep>85</span>% of every community sale.</p></div>
      <div style="display: flex; gap: 10px; flex-wrap: wrap">${me.profile ? `<a href="#/@${esc(me.profile.handle)}" class="btn">View my profile</a>` : ''}${me.isAdmin ? '<a href="#/admin" class="btn red">Admin</a>' : ''}</div></div>
    ${todo.length ? `<p class="note setup-note">To start selling: ${todo.map(([t, x]) => `<a href="#/sell/${t}" class="accent">${x}</a>`).join(' · ')}</p>` : ''}
    <nav class="tabs portal-tabs" aria-label="Seller desk">${TABS.map(([k, v]) => `<a href="#/sell/${k}" class="btn small ${k === tab ? 'red' : ''}" ${k === tab ? 'aria-current="page"' : ''}>${v}</a>`).join('')}</nav>
    <div class="stack" style="gap: 28px; margin-top: 22px" id="tabBody"></div></section>`);
  const body = $('#tabBody');
  if (tab === 'listings') {
    body.innerHTML = `<div class="panel"><h3 class="hd" style="margin: 0 0 16px; font-size: 26px" id="formTitle">New listing</h3><div id="listingForm"></div></div>
      <div class="panel" id="bundleForm"></div>
      <div><h3 class="hd" style="font-size: 30px; margin: 16px 0 4px">Your listings</h3><div id="mine"><p class="dim">digging…</p></div></div>`;
    listingForm(me, null);
    bundleForm(me, null);
    loadMine(me);
  } else if (tab === 'orders') {
    body.innerHTML = `<div><h3 class="hd" style="font-size: 30px; margin: 0 0 4px">Orders</h3><p class="dim" style="margin: 0 0 12px">Mark merch shipped once it’s in the mail.</p><div id="sales"></div></div>`;
    loadSales('#sales', () => api.mySales());
  } else if (tab === 'stats') {
    statsTab(body);
  } else if (tab === 'payouts') {
    body.innerHTML = `<div class="panel" style="display: flex; flex-wrap: wrap; gap: 16px; align-items: center; justify-content: space-between">
        <div><h3 class="hd" style="margin: 0; font-size: 26px">Payouts</h3><p class="dim" style="margin: 4px 0 0">${me.payoutsMoved ? 'RichGXTH now takes payments for the whole cart and sends you your share. Set up payouts once more (it’s quick) to put your listings back up.' : me.payoutsReady ? 'Stripe is set up. Your listings are live.' : me.hasPayouts ? 'Finish your Stripe setup so your listings can go live.' : 'Connect Stripe to get paid. Your listings stay hidden until you do.'}</p></div>
        <div style="display: flex; gap: 10px; align-items: center"><span class="pill ${me.payoutsReady ? 'ok' : 'warn'}">${me.payoutsReady ? 'ready' : 'not set up'}</span><button type="button" class="btn ${me.payoutsReady ? '' : 'red'}" id="payBtn">${me.payoutsReady ? 'Open Stripe dashboard' : me.hasPayouts ? 'Finish Stripe setup' : 'Set up payouts'}</button></div></div>
      <div class="panel" id="shopPanel"></div>`;
    $('#payBtn').onclick = e => busy(e.currentTarget, async () => { location.href = (await call('connectOnboard')).url; });
    shopPanel(me, false);
  } else {
    body.innerHTML = '<div id="profileEditor"><p class="dim">digging…</p></div>';
    profileEditor($('#profileEditor'));
  }
  showFees();
}

// fills in the live fee wherever the page mentions it
async function showFees() {
  const f = (await publicFees()).communityFee;
  if (typeof f !== 'number') return;
  const pct = n => String(Math.round(n * 10000) / 100);
  view.querySelectorAll('[data-fee]').forEach(x => { x.textContent = pct(f); });
  view.querySelectorAll('[data-keep]').forEach(x => { x.textContent = pct(1 - f); });
}

// ---------- profiles (MySpace-style) ----------
const FONT_CSS = { hand: "'Patrick Hand', cursive", marker: "'Permanent Marker', cursive", type: "'Special Elite', 'Courier New', monospace", gothic: "'UnifrakturMaguntia', 'Old English Text MT', serif", clean: "system-ui, -apple-system, 'Segoe UI', sans-serif" };
// body text stays readable: decorative fonts are for headings only
const BODY_FONT = { hand: 'hand', marker: 'hand', type: 'type', gothic: 'hand', clean: 'clean' };
const EXTRA_FONTS = { type: 'Special+Elite', gothic: 'UnifrakturMaguntia' };
function loadFont(f) {
  if (!EXTRA_FONTS[f] || document.querySelector(`link[data-font="${f}"]`)) return;
  const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `https://fonts.googleapis.com/css2?family=${EXTRA_FONTS[f]}&display=swap` });
  l.dataset.font = f;
  document.head.append(l);
}
function applyTheme(t) {
  const th = { ...DEFAULT_THEME, ...(t || {}) };
  loadFont(th.font);
  const b = document.body;
  b.classList.add('on-profile');
  b.dataset.pattern = th.pattern;
  for (const [k, v] of Object.entries({ '--p-bg': th.bg, '--p-panel': th.panel, '--p-accent': th.accent, '--p-text': th.text, '--p-head': FONT_CSS[th.font], '--p-body': FONT_CSS[BODY_FONT[th.font]] })) b.style.setProperty(k, v);
  return () => { b.classList.remove('on-profile'); delete b.dataset.pattern; ['--p-bg', '--p-panel', '--p-accent', '--p-text', '--p-head', '--p-body'].forEach(k => b.style.removeProperty(k)); };
}
const avatarHtml = (uid, v, name, size = 'big') => v ? `<img class="av av-${size}" src="${esc(profileImg(uid, 'avatar', v))}" alt="${esc(name)}" loading="lazy" decoding="async">`
  : `<span class="av av-${size} av-empty" aria-hidden="true">${esc((name || '?').trim().charAt(0).toUpperCase())}</span>`;
const when = t => t ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
const linkLabel = u => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').slice(0, 42);

async function profilePage(handle) {
  view.innerHTML = wrap('<section class="block"><p class="dim">digging…</p></section>');
  let p;
  try { p = await getProfile(cleanHandle(handle)); } catch (e) { view.innerHTML = wrap(`<section class="block"><div class="empty">${esc(e.message)}</div></section>`); return; }
  if (!p) { view.innerHTML = wrap(`<section class="block"><div class="empty"><p class="salt" style="font-size: 24px; color: var(--ink)">nobody here</p><p>There’s no @${esc(cleanHandle(handle))} on RichGXTH.</p><a href="#/" class="btn">Go home</a></div></section>`); return; }
  cleanup = applyTheme(p.theme);
  document.title = `${p.name} (@${p.handle}) — RichGXTH`;
  sendHit(p.uid, 'view');
  const mine = api.user?.uid === p.uid;
  const first = p.name;
  const role = p.seller ? `${esc(SELLER_TYPES[p.seller.type] || '')} · ${esc(p.seller.position)} · ${p.seller.with && p.seller.with !== 'Independent' ? `with ${esc(p.seller.with)}` : 'Independent'}` : 'Fan';
  const share = `${location.origin}${location.pathname}#/@${p.handle}`;
  const drops = p.listings;
  view.innerHTML = wrap(`<div class="mys">
    <div class="mys-banner">${p.bannerV ? `<img src="${esc(profileImg(p.uid, 'banner', p.bannerV))}" alt="" decoding="async">` : ''}</div>
    <div class="mys-grid">
      <aside class="mys-left">
        <div class="mys-box mys-id">
          <h1 class="mys-name">${esc(p.name)}</h1>
          <div class="mys-idrow">${avatarHtml(p.uid, p.avatarV, p.name)}
            <div class="mys-facts">${p.headline ? `<p class="mys-headline">“${esc(p.headline)}”</p>` : ''}
              <p>${role}</p>
              ${p.mood ? `<p><b>Mood:</b> ${esc(p.mood)}</p>` : ''}
              <p class="dim-p">@${esc(p.handle)}</p>
              <p class="dim-p">Member since ${esc(when(p.createdAt))}</p></div></div>
          ${mine ? `<a href="#/${p.seller ? 'sell/profile' : 'profile'}" class="btn small mys-btn" style="margin-top: 12px">Edit profile</a>` : ''}
        </div>
        ${p.song ? `<div class="mys-box mys-song"><h2 class="mys-h">Profile song</h2>
          <div class="mys-songrow"><button type="button" class="play" data-play="${esc(p.song.id)}" data-key="${esc(p.song.previewKey)}" aria-label="Play preview">${ICON.play}</button>
          <a href="#/item/${esc(p.song.id)}" class="mys-songtitle">${esc(p.song.title)}</a></div></div>` : ''}
        <div class="mys-box mys-contact"><h2 class="mys-h">Contacting ${esc(first)}</h2>
          <div class="mys-contactgrid">
            <button type="button" data-share>Share profile</button>
            ${p.commentsOn ? '<a href="#mysComments" data-jump="mysComments">Leave a comment</a>' : '<span class="off">Comments off</span>'}
            ${drops.length ? '<a href="#mysDrops" data-jump="mysDrops">Shop their drops</a>' : '<span class="off">No drops yet</span>'}
            ${p.top8.length ? '<a href="#mysFriends" data-jump="mysFriends">See their Top 8</a>' : '<span class="off">No Top 8 yet</span>'}</div></div>
        ${p.links.length ? `<div class="mys-box"><h2 class="mys-h">${esc(first)}’s links</h2><ul class="mys-links">${p.links.map(u => `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer nofollow">${esc(linkLabel(u))}</a></li>`).join('')}</ul></div>` : ''}
      </aside>
      <main class="mys-right">
        <div class="mys-box"><h2 class="mys-h">${esc(first)}’s blurbs</h2>
          <h3 class="mys-sub">About me:</h3><p class="mys-bio">${p.bio ? esc(p.bio) : '<span class="dim-p">Nothing here yet.</span>'}</p></div>
        <div class="mys-box" id="mysDrops"><h2 class="mys-h">${esc(first)}’s drops</h2>
          ${drops.length ? `<div class="mys-drops">${drops.map(l => `<a href="#/item/${esc(l.id)}" class="mys-drop">
              <span class="mys-dropimg">${imgOf(l) ? `<img src="${esc(imgOf(l))}" alt="" loading="lazy" decoding="async">` : `<span>${esc(l.type)}</span>`}</span>
              <span class="mys-droptitle">${esc(l.title)}</span><span class="mys-dropmeta">${esc(l.type)} · ${priceLabel(l)}</span></a>`).join('')}</div>` : '<p class="dim-p">Nothing for sale yet.</p>'}</div>
        <div class="mys-box" id="mysFriends"><h2 class="mys-h">${esc(first)}’s friend space</h2>
          <p class="mys-count"><b>${esc(p.name)}</b> has <b>${p.top8.length}</b> ${p.top8.length === 1 ? 'friend' : 'friends'} in their Top 8.</p>
          ${p.top8.length ? `<div class="mys-top8">${p.top8.map(f => `<a href="#/@${esc(f.handle)}" class="mys-friend">${avatarHtml(f.uid, f.avatarV, f.name, 'mid')}<span>${esc(f.name)}</span>${f.position ? `<small>${esc(f.position)}</small>` : ''}</a>`).join('')}</div>` : ''}</div>
        <div class="mys-box" id="mysComments"><h2 class="mys-h">${esc(first)}’s friends comments</h2>
          <p class="mys-count">Displaying <b id="cShown">${p.comments.length}</b> of <b id="cTotal">${p.commentCount}</b> comments</p>
          ${p.commentsOn ? (api.user ? `<form class="mys-cform" id="cForm"><label class="sr-only" for="cText">Your comment</label><textarea id="cText" name="text" rows="3" maxlength="500" placeholder="say something nice. or don’t." required></textarea><button class="btn small mys-btn">Post comment</button></form>`
            : '<p><button type="button" class="btn small mys-btn" data-signin>Sign in to comment</button></p>') : '<p class="dim-p">Comments are turned off.</p>'}
          <ol class="mys-comments" id="cList"></ol></div>
      </main>
    </div></div>`);
  const list = $('#cList');
  const drawComments = () => {
    list.innerHTML = p.comments.map(c => `<li class="mys-comment" data-id="${esc(c.id)}">
      <a ${c.authorHandle ? `href="#/@${esc(c.authorHandle)}"` : ''} class="mys-cwho">${avatarHtml(c.authorUid, c.authorAvatarV, c.authorName, 'small')}<span>${esc(c.authorName)}</span></a>
      <div class="mys-cbody"><p class="mys-cwhen">${esc(new Date(c.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }))}</p>
        <p class="mys-ctext">${esc(c.text)}</p>
        ${api.user && (mine || c.authorUid === api.user.uid || api.profile?.isAdmin) ? '<button type="button" class="mys-cdel" data-del>Delete</button>' : ''}</div></li>`).join('');
    $('#cShown').textContent = p.comments.length;
  };
  drawComments();
  list.onclick = e => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    const li = b.closest('[data-id]');
    if (!confirm('Delete this comment?')) return;
    busy(b, async () => { await call('deleteComment', { id: li.dataset.id }); p.comments = p.comments.filter(c => c.id !== li.dataset.id); p.commentCount--; $('#cTotal').textContent = p.commentCount; drawComments(); toast('Deleted.'); });
  };
  const cf = $('#cForm');
  if (cf) cf.onsubmit = e => {
    e.preventDefault();
    busy(e.submitter, async () => {
      const c = await call('postComment', { handle: p.handle, text: cf.text.value });
      p.comments.unshift(c); p.commentCount++; $('#cTotal').textContent = p.commentCount; cf.reset(); drawComments(); toast('Posted.');
    });
  };
  view.querySelector('[data-share]').onclick = async () => {
    try { if (navigator.share) await navigator.share({ title: `${p.name} on RichGXTH`, url: share }); else { await navigator.clipboard.writeText(share); toast('Profile link copied.'); } }
    catch (e) { if (e?.name !== 'AbortError') toast(share); }
  };
  view.querySelectorAll('[data-jump]').forEach(a => { a.onclick = e => { e.preventDefault(); document.getElementById(a.dataset.jump)?.scrollIntoView({ behavior: 'smooth' }); }; });
  view.querySelectorAll('[data-signin]').forEach(b => { b.onclick = openSignIn; });
  view.querySelector('.mys').addEventListener('click', e => { if (e.target.closest('[data-play]')) sendHit(p.uid, 'play'); });
  syncPlayButtons();
}

// the profile editor: on the seller desk (Profile tab) and at #/profile for fans
async function profileEditor(box) {
  let data;
  try { data = await call('myProfile'); } catch (e) { box.innerHTML = `<p class="dim">${esc(e.message)}</p>`; return; }
  const p = data.profile;
  const th = { ...DEFAULT_THEME, ...p.theme };
  const top = [...p.top8, ...Array(8).fill('')].slice(0, 8);
  box.innerHTML = `<div class="stack" style="gap: 24px">
    <div class="panel"><h3 class="hd" style="margin: 0 0 4px; font-size: 28px">${data.exists ? 'Your profile' : 'Make your profile'}</h3>
      <p class="dim" style="margin: 0 0 16px">${data.exists ? `Live at <a class="accent" href="#/@${esc(p.handle)}">#/@${esc(p.handle)}</a>.` : 'Pick a handle and you get your own page to share.'}</p>
      <form class="form" id="pf">
        <label>Handle<span class="handle-in"><span aria-hidden="true">@</span><input name="handle" value="${esc(p.handle)}" maxlength="24" autocapitalize="off" spellcheck="false" placeholder="yourname" required></span></label>
        <label>Name<input name="name" value="${esc(p.name)}" maxlength="40" required></label>
        <label>Headline<input name="headline" value="${esc(p.headline)}" maxlength="80" placeholder="a quote, a lyric, a warning"></label>
        <label>Mood<input name="mood" value="${esc(p.mood)}" maxlength="30" placeholder="cold"></label>
        <label class="full">About me<textarea name="bio" rows="5" maxlength="1000">${esc(p.bio)}</textarea></label>
        <label class="full">Links (up to 5, one per line)<textarea name="links" rows="3" placeholder="soundcloud.com/you">${esc(p.links.join('\n'))}</textarea></label>
        ${data.songs.length ? `<label class="full">Profile song<select name="songId"><option value="">None</option>${data.songs.map(x => `<option value="${esc(x.id)}" ${x.id === p.songId ? 'selected' : ''}>${esc(x.title)} (${x.type})</option>`).join('')}</select></label>` : '<input type="hidden" name="songId" value="">'}
        <fieldset class="full fs"><legend>Look</legend>
          <div class="presets">${Object.entries(THEME_PRESETS).map(([k, v]) => `<button type="button" class="preset" data-preset="${k}" style="--pb: ${v.bg}; --pa: ${v.accent}; --pt: ${v.text}">${{ grave: 'Grave', emo: 'Emo', y2k: 'Y2K', bloodmoon: 'Blood moon', notebook: 'Notebook' }[k] || k}</button>`).join('')}</div>
          <div class="colors">${[['bg', 'Background'], ['panel', 'Boxes'], ['accent', 'Accent'], ['text', 'Text']].map(([k, v]) => `<label class="color"><input type="color" name="c_${k}" value="${th[k]}">${v}</label>`).join('')}</div>
          <div class="form" style="margin-top: 12px; padding: 0">
            <label>Font<select name="font">${Object.entries(FONTS).map(([k, v]) => `<option value="${k}" ${th.font === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
            <label>Wallpaper<select name="pattern">${Object.entries(PATTERNS).map(([k, v]) => `<option value="${k}" ${th.pattern === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div></fieldset>
        <fieldset class="full fs"><legend>Top 8</legend><p class="dim" style="margin: 0 0 10px; font-size: 16px">Their handles, in order. They need a profile too.</p>
          <div class="top8-in">${top.map((h, i) => `<label><span class="n">${i + 1}</span><span class="handle-in"><span aria-hidden="true">@</span><input name="t${i}" value="${esc(h)}" maxlength="24" autocapitalize="off" spellcheck="false" aria-label="Top 8 spot ${i + 1}"></span></label>`).join('')}</div></fieldset>
        <label class="full check"><input type="checkbox" name="commentsOn" ${p.commentsOn !== false ? 'checked' : ''}> Let people comment on my profile</label>
        <div class="full" style="display: flex; gap: 10px; flex-wrap: wrap"><button class="btn red">${data.exists ? 'Save profile' : 'Create profile'}</button>${data.exists ? `<a class="btn" href="#/@${esc(p.handle)}">View profile</a>` : ''}</div>
      </form></div>
    <div class="panel"><h3 class="hd" style="margin: 0 0 4px; font-size: 26px">Pictures</h3>
      <p class="dim" style="margin: 0 0 14px">${data.exists ? 'Your profile picture is cropped square. Banners show wide across the top.' : 'Save your profile first, then add pictures.'}</p>
      <div class="pics">${['avatar', 'banner'].map(k => `<div class="pic-slot pic-${k}">
        <div class="pic-prev" id="prev_${k}">${p[k + 'V'] ? `<img src="${esc(profileImg(api.user.uid, k, p[k + 'V']))}" alt="">` : `<span>${k === 'avatar' ? 'no picture' : 'no banner'}</span>`}</div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap"><label class="btn small ${data.exists ? '' : 'disabled'}">${k === 'avatar' ? 'Profile picture' : 'Banner'}<input type="file" accept="image/jpeg,image/png,image/webp" data-pic="${k}" hidden ${data.exists ? '' : 'disabled'}></label>
          ${p[k + 'V'] ? `<button type="button" class="btn small" data-rm="${k}">Remove</button>` : ''}</div></div>`).join('')}</div></div></div>`;
  const f = $('#pf', box);
  f.querySelectorAll('[data-preset]').forEach(b => { b.onclick = () => { const v = THEME_PRESETS[b.dataset.preset]; ['bg', 'panel', 'accent', 'text'].forEach(k => { f['c_' + k].value = v[k]; }); f.font.value = v.font; f.pattern.value = v.pattern; }; });
  f.onsubmit = e => {
    e.preventDefault();
    busy(e.submitter, async () => {
      const r = await call('saveMyProfile', {
        handle: f.handle.value, name: f.name.value, headline: f.headline.value, mood: f.mood.value, bio: f.bio.value, links: f.links.value.split(/\n+/),
        songId: f.songId.value || null, commentsOn: f.commentsOn.checked,
        theme: { bg: f.c_bg.value, panel: f.c_panel.value, accent: f.c_accent.value, text: f.c_text.value, font: f.font.value, pattern: f.pattern.value },
        top8: Array.from({ length: 8 }, (_, i) => f['t' + i].value).filter(Boolean),
      });
      await api.refreshProfile();
      toast(data.exists ? 'Profile saved.' : `Your profile is live at @${r.profile.handle}.`);
      profileEditor(box);
    });
  };
  box.querySelectorAll('[data-pic]').forEach(inp => {
    inp.onchange = () => {
      const file = inp.files[0]; if (!file) return;
      const kind = inp.dataset.pic;
      busy(inp.closest('label'), async () => {
        const dataUrl = await pictureDataUrl(file, kind);
        await call('saveProfileImage', { kind, dataUrl });
        toast(kind === 'avatar' ? 'Profile picture saved.' : 'Banner saved.');
        profileEditor(box);
      });
    };
  });
  box.querySelectorAll('[data-rm]').forEach(b => { b.onclick = () => busy(b, async () => { await call('saveProfileImage', { kind: b.dataset.rm, dataUrl: '' }); toast('Removed.'); profileEditor(box); }); });
}

async function myProfilePage() {
  if (!api.user) { view.innerHTML = needSignIn('make your profile'); return; }
  view.innerHTML = wrap(`<section class="block"><div class="sechead"><div><h2 class="rough">Profile</h2><p>your page on RichGXTH. fans get one too.</p></div></div><div id="profileEditor"><p class="dim">digging…</p></div></section>`);
  profileEditor($('#profileEditor'));
}

// ---------- seller stats ----------
const METRICS = { revenue: ['Earnings', v => money(v)], units: ['Units sold', v => String(v)], views: ['Profile views', v => String(v)], plays: ['Song plays', v => String(v)] };
async function statsTab(box, days = 30, metric = 'revenue') {
  box.innerHTML = '<p class="dim">digging…</p>';
  let s;
  try { s = await call('myStats', { days }); } catch (e) { box.innerHTML = `<p class="dim">${esc(e.message)}</p>`; return; }
  // over 90 days, show weeks instead of days
  let series = s.series;
  if (days > 90) {
    series = [];
    for (let i = 0; i < s.series.length; i += 7) {
      const wk = s.series.slice(i, i + 7);
      series.push({ day: wk[0].day, end: wk.at(-1).day, ...Object.fromEntries(Object.keys(METRICS).map(k => [k, wk.reduce((n, x) => n + x[k], 0)])) });
    }
  }
  const P = s.period;
  const tile = (label, value, sub = '') => `<div class="stat"><span class="stat-l">${label}</span><span class="stat-v">${value}</span>${sub ? `<span class="stat-s">${sub}</span>` : ''}</div>`;
  box.innerHTML = `<div class="panel">
    <div style="display: flex; flex-wrap: wrap; gap: 12px; justify-content: space-between; align-items: center; margin-bottom: 16px">
      <h3 class="hd" style="margin: 0; font-size: 28px">Stats</h3>
      <div class="tabs" role="group" aria-label="Time range">${[[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '1 year']].map(([d, l]) => `<button type="button" class="btn small ${d === days ? 'red' : ''}" data-days="${d}" aria-pressed="${d === days}">${l}</button>`).join('')}</div></div>
    <div class="stats">${tile('Earnings', money(P.revenue), 'your share, after the fee')}${tile('Units sold', P.units)}${tile('Orders', P.orders)}${tile('Profile views', P.views)}${tile('Song plays', P.plays)}${tile('Views → sales', P.conversion == null ? '—' : (Math.round(P.conversion * 1000) / 10) + '%', 'orders per profile view')}</div>
    <div class="tabs" role="group" aria-label="Chart" style="margin: 22px 0 8px">${Object.entries(METRICS).map(([k, [l]]) => `<button type="button" class="btn small ${k === metric ? 'red' : ''}" data-metric="${k}" aria-pressed="${k === metric}">${l}</button>`).join('')}</div>
    <div class="chart" id="chart"></div>
    <details class="chart-table"><summary class="dim">Show as a table</summary><table><thead><tr><th>${days > 90 ? 'Week of' : 'Day'}</th>${Object.values(METRICS).map(([l]) => `<th>${l}</th>`).join('')}</tr></thead>
      <tbody>${series.slice().reverse().map(x => `<tr><td>${esc(x.day)}</td>${Object.entries(METRICS).map(([k, [, f]]) => `<td>${f(x[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></details>
    <p class="dim" style="margin: 16px 0 0; font-size: 15px">All time: ${money(s.allTime.revenue)} from ${s.allTime.orders} ${s.allTime.orders === 1 ? 'order' : 'orders'}.</p></div>
  <div class="panel"><h3 class="hd" style="margin: 0 0 10px; font-size: 26px">Best sellers</h3>
    ${s.best.length ? `<ol class="best">${s.best.map(b => `<li><a href="#/item/${esc(b.id)}">${esc(b.title)}</a><span class="dim">${esc(b.type || '')}</span><span>${b.units} sold</span><span>${money(b.revenue)}</span></li>`).join('')}</ol>` : '<p class="dim">No sales yet. Share your profile to get the first one.</p>'}</div>`;
  box.querySelectorAll('[data-days]').forEach(b => { b.onclick = () => statsTab(box, Number(b.dataset.days), metric); });
  box.querySelectorAll('[data-metric]').forEach(b => { b.onclick = () => statsTab(box, days, b.dataset.metric); });
  barChart($('#chart', box), series, metric, days > 90);
}

// one series, one axis; a tooltip per bar
function barChart(el, series, metric, weekly) {
  const [label, fmt] = METRICS[metric];
  const draw = () => {
    const W = Math.max(280, el.clientWidth), H = 220, padL = 58, padB = 26, padT = 10, plotW = W - padL - 6, plotH = H - padB - padT;
    const max = Math.max(1, ...series.map(x => x[metric]));
    const nice = (() => { const e = Math.pow(10, Math.floor(Math.log10(max))); return [1, 2, 2.5, 5, 10].map(m => m * e).find(m => m >= max); })();
    const band = plotW / series.length, gap = Math.min(2, band * 0.25), bw = Math.max(1, band - gap);
    const y = v => padT + plotH - (v / nice) * plotH;
    const ticks = [0, nice / 2, nice];
    const bars = series.map((x, i) => {
      const v = x[metric]; if (!v) return '';
      const bx = padL + i * band + gap / 2, top = y(v), h = padT + plotH - top, r = Math.min(4, bw / 2, h);
      return `<path d="M${bx},${padT + plotH} V${top + r} Q${bx},${top} ${bx + r},${top} H${bx + bw - r} Q${bx + bw},${top} ${bx + bw},${top + r} V${padT + plotH} Z" class="bar"></path>`;
    }).join('');
    const every = Math.ceil(series.length / Math.max(2, Math.floor(plotW / 70)));
    const fmtDay = d => new Date(d + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="${esc(label)} per ${weekly ? 'week' : 'day'}">
      ${ticks.map(t => `<line x1="${padL}" x2="${W - 6}" y1="${y(t)}" y2="${y(t)}" class="grid"></line><text x="${padL - 8}" y="${y(t) + 4}" text-anchor="end" class="tick">${esc(metric === 'revenue' ? '$' + Math.round(t / 100) : Math.round(t))}</text>`).join('')}
      ${bars}
      ${series.map((x, i) => i % every === 0 ? `<text x="${padL + i * band + band / 2}" y="${H - 6}" text-anchor="middle" class="tick">${esc(fmtDay(x.day))}</text>` : '').join('')}
      ${series.map((x, i) => `<rect x="${padL + i * band}" y="${padT}" width="${band}" height="${plotH}" class="hit" data-i="${i}"></rect>`).join('')}
    </svg><div class="tip" hidden></div>`;
    const tip = el.querySelector('.tip');
    el.querySelector('svg').onpointermove = e => {
      const r = e.target.closest('.hit'); if (!r) { tip.hidden = true; return; }
      const x = series[r.dataset.i];
      tip.innerHTML = `<b>${esc(weekly ? `Week of ${fmtDay(x.day)}` : fmtDay(x.day))}</b><br>${esc(label)}: ${esc(fmt(x[metric]))}`;
      tip.hidden = false;
      const bx = padL + Number(r.dataset.i) * band + band / 2;
      tip.style.left = Math.min(W - 150, Math.max(0, bx - 70)) + 'px';
      tip.style.top = Math.max(0, y(x[metric]) - 58) + 'px';
    };
    el.querySelector('svg').onpointerleave = () => { tip.hidden = true; };
  };
  draw();
  const ro = new ResizeObserver(() => { if (el.isConnected) draw(); else ro.disconnect(); });
  ro.observe(el);
}

// ---------- applying to sell ----------
function applyView(me) {
  const st = me.seller?.status || 'none';
  const head = `<div class="sechead"><div><h2 class="rough">Sell</h2><p>selling on RichGXTH is for approved artists, producers and merch brands.</p></div></div>`;
  if (st === 'pending') {
    view.innerHTML = wrap(`<section class="block">${head}<div class="panel" style="max-width: 760px">
      <div style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap"><h3 class="hd" style="margin: 0; font-size: 28px">application in review</h3><span class="pill warn">pending</span></div>
      <p style="font-size: 19px">You applied as <b>${esc(SELLER_TYPES[me.seller.type] || 'a seller')}</b> · ${esc(me.seller.position || '')} · ${esc(me.seller.with || 'Independent')}.</p>
      <p class="dim">We look at every application by hand. Once you’re approved, this page turns into your seller desk, where you set up payouts, connect your Shopify store and list your stuff. You can still buy anything in the meantime.</p></div></section>`);
    return;
  }
  if (st === 'suspended') {
    view.innerHTML = wrap(`<section class="block">${head}<div class="panel" style="max-width: 760px">
      <div style="display: flex; gap: 12px; align-items: center"><h3 class="hd" style="margin: 0; font-size: 28px">selling is paused</h3><span class="pill warn">suspended</span></div>
      <p>Your listings are hidden and you can’t sell right now.${me.seller.note ? ` Reason: <b>${esc(me.seller.note)}</b>` : ''}</p>
      <p class="dim">Contact RichGXTH if you think this is a mistake.</p></div></section>`);
    return;
  }
  const s = me.seller || {};
  view.innerHTML = wrap(`<section class="block">${head}
    ${st === 'rejected' ? `<div class="panel" style="max-width: 760px; margin-bottom: 22px; border-color: var(--accent)"><h3 class="hd" style="margin: 0 0 6px; font-size: 24px">your last application wasn’t approved</h3>
      ${s.note ? `<p style="margin: 0 0 6px">Note from RichGXTH: <b>${esc(s.note)}</b></p>` : ''}<p class="dim" style="margin: 0">You can update it and apply again below.</p></div>` : ''}
    <div class="panel" style="max-width: 760px"><h3 class="hd" style="margin: 0 0 4px; font-size: 28px">apply to sell</h3>
      <p class="dim" style="margin: 0 0 16px">Tell us who you are and show us your work. It takes a minute.</p>
      <form class="form" id="applyForm">
        <label>Name you go by<input name="name" value="${esc(me.displayName || '')}" maxlength="40" required></label>
        <label>You are<select name="type" required>${Object.entries(SELLER_TYPES).map(([k, v]) => `<option value="${k}" ${s.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Position<input name="position" list="positions" value="${esc(s.position || '')}" placeholder="Rapper, Producer, DJ…" maxlength="40" required></label>
        <label>Who you’re with<input name="with" value="${esc(s.with && s.with !== 'Independent' ? s.with : '')}" placeholder="label or crew (blank = Independent)" maxlength="60"></label>
        <label class="full">Links to your work (up to 3, one per line)<textarea name="links" rows="3" placeholder="soundcloud.com/you&#10;instagram.com/you" required></textarea></label>
        <label class="full">About you (optional)<textarea name="about" rows="3" maxlength="600" placeholder="what you make, who you’ve worked with"></textarea></label>
        <label class="full check"><input type="checkbox" name="rights" required> I own or have the rights to everything I’ll sell here.</label>
        <div class="full"><button class="btn red">Send application</button></div>
      </form>
      <datalist id="positions">${POSITIONS.map(p => `<option value="${p}">`).join('')}</datalist></div></section>`);
  const f = $('#applyForm');
  f.onsubmit = e => {
    e.preventDefault();
    busy(e.submitter, async () => {
      const r = await call('applySeller', { name: f.name.value, type: f.type.value, position: f.position.value, with: f.with.value, links: f.links.value.split(/\n+/), about: f.about.value, rights: f.rights.checked });
      await api.refreshProfile();
      toast(r.seller.status === 'approved' ? 'You’re approved. Set up your desk.' : 'Application sent. We’ll review it soon.');
      sell();
    });
  };
}

// ---------- admin ----------
async function adminPage() {
  if (!api.user) { view.innerHTML = needSignIn('use the admin page'); return; }
  const me = api.profile || await api.refreshProfile();
  if (!me?.isAdmin) { view.innerHTML = wrap(`<section class="block"><div class="empty"><p class="salt" style="font-size: 24px; color: var(--ink)">admins only</p><a href="#/" class="btn">Go home</a></div></section>`); return; }
  const TABS = [['sellers', 'Sellers'], ['earnings', 'Earnings'], ['home', 'Home page'], ['money', 'Money'], ['store', 'Official store']];
  const want = location.hash.split('?')[0].split('/')[2];
  const tab = TABS.some(t => t[0] === want) ? want : 'sellers';
  view.innerHTML = wrap(`<section class="block">
    <div class="sechead"><div><h2 class="rough">Admin</h2><p>sellers, money, the home page, the official store, drops and shows.</p></div><a href="#/sell" class="btn">Seller desk</a></div>
    <nav class="tabs portal-tabs" aria-label="Admin">${TABS.map(([k, v]) => `<a href="#/admin/${k}" class="btn small ${k === tab ? 'red' : ''}" ${k === tab ? 'aria-current="page"' : ''}>${v}</a>`).join('')}</nav>
    <div class="stack" style="gap: 28px; margin-top: 22px" id="adminBody"></div></section>`);
  const body = $('#adminBody');
  if (tab === 'sellers') {
    body.innerHTML = `<div class="panel"><h3 class="hd" style="margin: 0 0 12px; font-size: 28px">Sellers</h3>
      <div class="tabs" id="sellerTabs" role="tablist">${['pending', 'approved', 'rejected', 'suspended'].map((t, i) => `<button type="button" class="btn small ${i ? '' : 'red'}" data-tab="${t}" role="tab" aria-selected="${!i}">${t}</button>`).join('')}</div>
      <div id="sellerList" style="margin-top: 16px"><p class="dim">digging…</p></div></div>`;
    const tabs = $('#sellerTabs');
    const open = t => {
      tabs.querySelectorAll('[data-tab]').forEach(b => { const on = b.dataset.tab === t; b.classList.toggle('red', on); b.setAttribute('aria-selected', String(on)); });
      sellerList(t);
    };
    tabs.onclick = e => { const b = e.target.closest('[data-tab]'); if (b) open(b.dataset.tab); };
    open('pending');
  } else if (tab === 'earnings') {
    body.innerHTML = '<div id="earnings"><p class="dim">digging…</p></div>';
    earningsPage($('#earnings'));
  } else if (tab === 'home') {
    body.innerHTML = '<div class="panel" id="homePanel"><h3 class="hd" style="margin: 0; font-size: 28px">Home page</h3><p class="dim">digging…</p></div>';
    homePanel();
  } else if (tab === 'money') {
    body.innerHTML = '<div class="panel" id="moneyPanel"></div><div class="panel" id="checkoutPanel" style="margin-top: 24px"></div>';
    moneyPanel(me.settings);
    checkoutPanel(me);
  } else {
    body.innerHTML = `<div class="panel" id="officialShopPanel"></div>
      <div class="panel"><h3 class="hd" style="margin: 0 0 6px; font-size: 26px">Upcoming drops</h3><p class="dim" style="margin: 0 0 14px">These show on the <a href="#/drops" class="accent">Drops</a> page with a countdown.</p><div id="dropAdmin"></div></div>
      <div class="panel"><h3 class="hd" style="margin: 0 0 6px; font-size: 26px">Upcoming shows</h3><p class="dim" style="margin: 0 0 14px">These show on the home page under Upcoming shows, with your ticket link.</p><div id="showAdmin"></div></div>
      <div class="panel"><h3 class="hd" style="margin: 0 0 6px; font-size: 26px">Official items</h3><p class="dim" style="margin: 0 0 14px">Official merch comes from RichGXTH’s Shopify store. Official beats, songs and bundles are made on your <a class="accent" href="#/sell/listings">seller desk</a> with “official” ticked.</p></div>
      <div><h3 class="hd" style="font-size: 30px; margin: 16px 0 4px">Official orders</h3><div id="officialSales"></div></div>`;
    shopPanel(me, true);
    dropAdmin();
    showAdmin();
    loadSales('#officialSales', async () => (await call('officialOrders')).orders);
  }
}

// ---------- earnings: who got what from every sale ----------
const csvCell = v => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const CHI = { timeZone: 'America/Chicago' };
function periodKey(ms, by) {
  const d = new Date(ms);
  if (by === 'month') return new Intl.DateTimeFormat('en-CA', { ...CHI, year: 'numeric', month: '2-digit' }).format(d).slice(0, 7);
  // weeks start on Monday, Chicago time
  const [y, m, day] = new Intl.DateTimeFormat('en-CA', { ...CHI, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).split('-').map(Number);
  const local = new Date(Date.UTC(y, m - 1, day));
  local.setUTCDate(local.getUTCDate() - ((local.getUTCDay() + 6) % 7));
  return local.toISOString().slice(0, 10);
}
// what's been sent out for a single-cart order: the seller's share and the owner's cut
const transferCell = r => {
  if (!r.transfers) return '<span class="dim">direct</span>';
  const t = Object.entries(r.transfers);
  if (!t.length) return '<span class="dim">nothing owed</span>';
  return t.map(([role, x]) => `<span class="transfer-pill ${esc(x.status)}" title="${esc(x.note || '')}">${role === 'owner' ? 'you' : 'artist'} ${esc(x.status === 'planned' ? 'waiting' : x.status)}</span>`).join('')
    + (t.some(([, x]) => x.status !== 'sent') ? ` <button type="button" class="linkbtn" data-retry="${esc(r.id)}">retry</button>` : '');
};
async function earningsPage(box, by = 'month', page = 0, data) {
  if (!data) { try { data = await call('adminEarnings'); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; } }
  const rows = data.rows;
  const now = Date.now();
  const sumOf = list => list.reduce((t, r) => ({ total: t.total + r.total, seller: t.seller + r.seller, owner: t.owner + r.owner, richgxth: t.richgxth + r.richgxth, n: t.n + 1 }), { total: 0, seller: 0, owner: 0, richgxth: 0, n: 0 });
  const thisMonth = sumOf(rows.filter(r => periodKey(r.at, 'month') === periodKey(now, 'month')));
  const all = sumOf(rows);
  const groups = [];
  for (const r of rows) { const k = periodKey(r.at, by); let g = groups.find(x => x.k === k); if (!g) groups.push(g = { k, rows: [] }); g.rows.push(r); }
  const label = k => by === 'month' ? monthName(k) : `Week of ${new Date(k + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}`;
  const PER = 50, pages = Math.max(1, Math.ceil(rows.length / PER)), shown = rows.slice(page * PER, page * PER + PER);
  const when = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', ...CHI });
  const tile = (l, v, sub) => `<div class="stat"><span class="stat-l">${l}</span><span class="stat-v">${v}</span>${sub ? `<span class="stat-s">${sub}</span>` : ''}</div>`;
  box.innerHTML = `<div class="panel"><h3 class="hd" style="margin: 0 0 4px; font-size: 28px">Earnings</h3>
      <p class="dim" style="margin: 0 0 14px">Every paid sale, split into the artist’s payout, your cut and RichGXTH’s cut. Times are Chicago time.</p>
      <div class="stats">${tile('Your cut this month', money(thisMonth.owner))}${tile('RichGXTH this month', money(thisMonth.richgxth))}${tile('Paid to artists this month', money(thisMonth.seller))}${tile('Sales this month', money(thisMonth.total), `${thisMonth.n} ${thisMonth.n === 1 ? 'order' : 'orders'}`)}${tile('Your cut, all time', money(all.owner))}${tile('RichGXTH, all time', money(all.richgxth))}</div>
      <p class="note" style="margin: 16px 0 0">Until RichGXTH has its own Stripe account, your cut isn’t paid out automatically: community fees land in the shared Stripe account, and RichGXTH’s own sales go to it in full. Use these numbers to settle up.</p></div>
    <div class="panel">
      <div style="display: flex; flex-wrap: wrap; gap: 12px; justify-content: space-between; align-items: center; margin-bottom: 12px">
        <h3 class="hd" style="margin: 0; font-size: 26px">By ${by}</h3>
        <div style="display: flex; gap: 8px; flex-wrap: wrap"><div class="tabs" role="group" aria-label="Group by">${[['week', 'Weeks'], ['month', 'Months']].map(([k, v]) => `<button type="button" class="btn small ${k === by ? 'red' : ''}" data-by="${k}" aria-pressed="${k === by}">${v}</button>`).join('')}</div>
          <button type="button" class="btn small" data-csv ${rows.length ? '' : 'disabled'}>Download CSV</button></div></div>
      ${groups.length ? `<div class="table-wrap"><table class="money-table"><thead><tr><th>${by === 'month' ? 'Month' : 'Week'}</th><th>Orders</th><th>Sales</th><th>Artists</th><th>You</th><th>RichGXTH</th></tr></thead>
        <tbody>${groups.map(g => { const t = sumOf(g.rows); return `<tr><td>${esc(label(g.k))}</td><td>${t.n}</td><td>${money(t.total)}</td><td>${money(t.seller)}</td><td><b>${money(t.owner)}</b></td><td>${money(t.richgxth)}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="dim">No paid sales yet.</p>'}
    </div>
    <div class="panel"><h3 class="hd" style="margin: 0 0 12px; font-size: 26px">Every sale</h3>
      ${rows.length ? `<div class="table-wrap"><table class="money-table"><thead><tr><th>Date</th><th>Seller</th><th class="items-h">Items</th><th>Sale</th><th>Artist</th><th>You</th><th>RichGXTH</th>${rows.some(r => r.transfers) ? '<th>Paid out</th>' : ''}</tr></thead>
        <tbody>${shown.map(r => `<tr><td>${esc(when(r.at))}</td><td>${esc(r.sellerName)}${r.official ? ' <span class="pill warn">official</span>' : ''}</td><td class="items-cell">${esc(r.items)}</td><td>${money(r.total)}</td><td>${money(r.seller)}</td><td><b>${money(r.owner)}</b>${r.estimated ? '<sup title="Worked out from today’s settings">*</sup>' : ''}</td><td>${money(r.richgxth)}</td>${rows.some(x => x.transfers) ? `<td>${transferCell(r)}</td>` : ''}</tr>`).join('')}</tbody></table></div>
        ${rows.some(r => r.estimated) ? '<p class="dim" style="font-size: 15px; margin: 8px 0 0">* sold before the split was recorded, so worked out from today’s settings and the fee charged.</p>' : ''}
        ${pages > 1 ? `<div style="display: flex; gap: 10px; align-items: center; margin-top: 12px"><button type="button" class="btn small" data-page="${page - 1}" ${page ? '' : 'disabled'}>Newer</button><span class="dim">page ${page + 1} of ${pages}</span><button type="button" class="btn small" data-page="${page + 1}" ${page < pages - 1 ? '' : 'disabled'}>Older</button></div>` : ''}`
        : '<p class="dim">No paid sales yet.</p>'}</div>`;
  box.querySelectorAll('[data-by]').forEach(b => { b.onclick = () => earningsPage(box, b.dataset.by, 0, data); });
  box.querySelectorAll('[data-page]').forEach(b => { b.onclick = () => earningsPage(box, by, Number(b.dataset.page), data); });
  box.querySelectorAll('[data-retry]').forEach(b => { b.onclick = () => busy(b, async () => {
    const r = await call('retryTransfers', { orderId: b.dataset.retry });
    const t = r.orders[b.dataset.retry];
    if (t) { const row = data.rows.find(x => x.id === b.dataset.retry); if (row) row.transfers = t; }
    earningsPage(box, by, page, data);
    toast(t && Object.values(t).every(x => x.status === 'sent') ? 'Sent.' : 'Not everything could be sent yet. Hover a tag to see why.', !(t && Object.values(t).every(x => x.status === 'sent')));
  }); });
  box.querySelector('[data-csv]')?.addEventListener('click', () => {
    const head = ['date', 'order', 'seller', 'official', 'items', 'sale', 'artist_payout', 'your_cut', 'richgxth_cut', 'estimated'];
    const lines = [head.join(','), ...rows.map(r => [new Date(r.at).toISOString(), r.id, r.sellerName, r.official ? 'yes' : 'no', r.items, (r.total / 100).toFixed(2), (r.seller / 100).toFixed(2), (r.owner / 100).toFixed(2), (r.richgxth / 100).toFixed(2), r.estimated ? 'yes' : 'no'].map(csvCell).join(','))];
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })), download: `richgxth-earnings-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

async function sellerList(status) {
  const box = $('#sellerList');
  let list;
  try { list = (await call('sellerApplications', { status })).applications; }
  catch (e) { box.innerHTML = `<p class="dim">${esc(e.message)}</p>`; return; }
  if (!location.hash.startsWith('#/admin')) return;
  if (!list.length) { box.innerHTML = `<p class="dim">${{ pending: 'No applications waiting.', approved: 'No approved sellers yet.', rejected: 'Nobody rejected.', suspended: 'Nobody suspended.' }[status]}</p>`; return; }
  const when = t => t ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
  box.innerHTML = `<div class="stack" style="gap: 14px">${list.map(a => `<div class="app-card" data-uid="${esc(a.uid)}">
    <div style="display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: baseline; justify-content: space-between">
      <div><b class="hd" style="font-size: 24px">${esc(a.name)}</b> <span class="dim">${esc(SELLER_TYPES[a.type] || a.type)} · ${esc(a.position)} · ${a.with && a.with !== 'Independent' ? `with ${esc(a.with)}` : 'Independent'}</span></div>
      <span class="dim" style="font-size: 15px">${esc(a.email)} · applied ${when(a.createdAt)}</span></div>
    <p style="margin: 8px 0 4px; display: flex; flex-wrap: wrap; gap: 6px 14px">${(a.links || []).map(l => `<a href="${esc(l)}" target="_blank" rel="noopener noreferrer" class="accent">${esc(l.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48))}</a>`).join('')}</p>
    ${a.about ? `<p class="dim" style="margin: 4px 0">${esc(a.about)}</p>` : ''}
    ${a.note ? `<p style="margin: 4px 0; font-size: 16px">Note: ${esc(a.note)}</p>` : ''}
    ${status === 'approved' ? `<form class="form roleform" style="margin-top: 10px">
        <label>Type<select name="type">${Object.entries(SELLER_TYPES).map(([k, v]) => `<option value="${k}" ${a.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Position<input name="position" list="adminPositions" value="${esc(a.position)}" maxlength="40" required></label>
        <label class="full">With<input name="with" value="${esc(a.with || 'Independent')}" maxlength="60"></label>
        <div class="full" style="display: flex; flex-wrap: wrap; gap: 10px"><button class="btn small">Save role</button>
          <input name="note" placeholder="reason, if suspending" maxlength="300" style="flex: 1 1 200px; min-width: 0"><button type="button" class="btn small" data-act="suspend">Suspend</button></div></form>`
    : `<div style="display: flex; flex-wrap: wrap; gap: 10px; margin-top: 10px; align-items: center">
        ${status === 'pending' ? `<button type="button" class="btn small red" data-act="approve">Approve</button><input name="note" placeholder="note if rejecting (they’ll see it)" maxlength="300" style="flex: 1 1 220px; min-width: 0"><button type="button" class="btn small" data-act="reject">Reject</button>` : ''}
        ${status === 'rejected' ? `<button type="button" class="btn small red" data-act="approve">Approve</button>` : ''}
        ${status === 'suspended' ? `<button type="button" class="btn small red" data-act="restore">Restore</button>` : ''}</div>`}
  </div>`).join('')}</div><datalist id="adminPositions">${POSITIONS.map(p => `<option value="${p}">`).join('')}</datalist>`;
  const done = { approve: 'Approved.', reject: 'Rejected.', suspend: 'Suspended. Their listings are hidden.', restore: 'Restored.', update: 'Role saved.' };
  const act = (card, action, extra, btn) => busy(btn, async () => {
    const note = card.querySelector('[name="note"]')?.value || '';
    if (action === 'suspend' && !confirm('Suspend this seller? Their listings come down until you restore them.')) return;
    await call('reviewSeller', { uid: card.dataset.uid, action, note, ...extra });
    toast(done[action]);
    sellerList(status);
  });
  box.querySelectorAll('.app-card').forEach(card => {
    card.querySelectorAll('[data-act]').forEach(b => { b.onclick = () => act(card, b.dataset.act, {}, b); });
    const rf = card.querySelector('.roleform');
    if (rf) rf.onsubmit = e => { e.preventDefault(); act(card, 'update', { type: rf.type.value, position: rf.position.value, with: rf.with.value }, e.submitter); };
  });
}

async function homePanel(info) {
  const box = $('#homePanel');
  if (!info) { try { info = await call('adminHome'); } catch (e) { box.innerHTML = `<p class="dim">${esc(e.message)}</p>`; return; } }
  box.innerHTML = `<h3 class="hd" style="margin: 0 0 14px; font-size: 28px">Home page</h3>
    <div class="admin-cols">
      <div><h4 class="hd" style="margin: 0 0 4px; font-size: 22px">Artist of the Month: ${esc(monthName(info.lastMonth))}</h4>
        <p class="dim" style="margin: 0 0 10px; font-size: 16px">Goes to whoever sold the most items last month. You can pick someone else.</p>
        ${info.lastBoard.length ? `<ol class="board">${info.lastBoard.map(x => `<li><span>${x.handle ? `<a class="accent" href="#/@${esc(x.handle)}">${esc(x.name)}</a>` : esc(x.name)}</span><span class="dim">${x.units} sold</span></li>`).join('')}</ol>` : '<p class="dim">No community sales last month.</p>'}
        <p style="margin: 10px 0">Showing: <b>${info.pick ? `${esc(info.pick.name)} (your pick)` : info.lastBoard[0] ? `${esc(info.lastBoard[0].name)} (most sales)` : 'nobody yet. The home page shows this month’s race instead.'}</b></p>
        <form class="inline-form" id="aotmForm"><span class="handle-in"><span aria-hidden="true">@</span><input name="handle" placeholder="handle" maxlength="24" autocapitalize="off" spellcheck="false" aria-label="Pick an artist by handle"></span>
          <button class="btn small">Pick</button>${info.pick ? '<button type="button" class="btn small" data-clear>Use most sales</button>' : ''}</form></div>
      <div><h4 class="hd" style="margin: 0 0 4px; font-size: 22px">Roster</h4>
        <p class="dim" style="margin: 0 0 10px; font-size: 16px">Handles, one per line, in the order they show. Who they’re with and their position come from Sellers above.</p>
        <form id="rosterForm" class="stack" style="gap: 10px"><textarea name="handles" rows="8" autocapitalize="off" spellcheck="false" placeholder="gravekid&#10;ghost">${esc(info.roster.map(r => r.handle || '').filter(Boolean).join('\n'))}</textarea>
          <div><button class="btn small">Save roster</button></div></form>
        ${info.roster.length ? `<p class="dim" style="font-size: 15px; margin: 8px 0 0">${info.roster.length} on the roster.</p>` : ''}</div></div>`;
  const af = $('#aotmForm', box);
  af.onsubmit = e => { e.preventDefault(); busy(e.submitter, async () => { await call('setArtistOfMonth', { handle: af.handle.value }); toast('Artist of the Month set.'); homePanel(); }); };
  box.querySelector('[data-clear]')?.addEventListener('click', e => busy(e.currentTarget, async () => { await call('setArtistOfMonth', { handle: '' }); toast('Back to most sales.'); homePanel(); }));
  const rf = $('#rosterForm', box);
  rf.onsubmit = e => { e.preventDefault(); busy(e.submitter, async () => { const r = await call('setRoster', { handles: rf.handles.value.split(/[\s,]+/).filter(Boolean) }); toast('Roster saved.'); homePanel(r); }); };
}

function moneyPanel(settings) {
  const box = $('#moneyPanel');
  const pct = n => Math.round(n * 10000) / 100;
  box.innerHTML = `<h3 class="hd" style="margin: 0 0 4px; font-size: 28px">Money</h3>
    <p class="dim" style="margin: 0 0 14px">Changes apply to new checkouts right away. Past orders keep the rates they were sold at.</p>
    <form class="form" id="moneyForm">
      <label>Community fee (%)<input name="communityFeePct" type="number" min="0" max="50" step="0.01" inputmode="decimal" value="${pct(settings.communityFee)}" required></label>
      <label>Your cut of the fee (%)<input name="ownerShareOfFeePct" type="number" min="0" max="100" step="0.01" inputmode="decimal" value="${pct(settings.ownerShareOfFee)}" required></label>
      <label>Your cut of RichGXTH sales (%)<input name="ownerOfficialRatePct" type="number" min="0" max="50" step="0.01" inputmode="decimal" value="${pct(settings.ownerOfficialRate)}" required></label>
      <div class="full split-example" id="splitExample"></div>
      <div class="full"><button class="btn red">Save money settings</button></div></form>`;
  const f = $('#moneyForm');
  const example = () => {
    const s = { communityFee: Number(f.communityFeePct.value) / 100, ownerShareOfFee: Number(f.ownerShareOfFeePct.value) / 100, ownerOfficialRate: Number(f.ownerOfficialRatePct.value) / 100 };
    const c = splitFor(10000, false, s), o = splitFor(10000, true, s);
    $('#splitExample').innerHTML = `<p style="margin: 0"><b>$100 artist sale:</b> artist ${money(c.seller)} · you ${money(c.owner)} · RichGXTH ${money(c.richgxth)}</p>
      <p style="margin: 4px 0 0"><b>$100 RichGXTH sale:</b> you ${money(o.owner)} · RichGXTH ${money(o.richgxth)}</p>`;
  };
  f.oninput = example; example();
  f.onsubmit = e => {
    e.preventDefault();
    busy(e.submitter, async () => {
      await call('saveSettings', { communityFeePct: f.communityFeePct.value, ownerShareOfFeePct: f.ownerShareOfFeePct.value, ownerOfficialRatePct: f.ownerOfficialRatePct.value });
      await api.refreshProfile();
      toast('Money settings saved.');
    });
  };
}

// Single-cart checkout through RichGXTH's own Stripe account (separate charges and transfers)
function checkoutPanel(me) {
  const box = $('#checkoutPanel');
  const c = me.checkout || {};
  const on = c.mode === 'cart';
  box.innerHTML = `<h3 class="hd" style="margin: 0 0 4px; font-size: 28px">Checkout</h3>
    <p style="margin: 0 0 8px"><span class="pill ${on ? 'ok' : 'warn'}">${on ? 'single cart' : 'one seller at a time'}</span></p>
    <p class="dim" style="margin: 0 0 14px">${on
      ? 'Buyers pay RichGXTH once for the whole cart. Each seller’s share and your cut are sent out by Stripe transfer as soon as the payment goes through. Stripe’s fees, refunds and chargebacks come out of RichGXTH’s account.'
      : 'Buyers check out with each seller separately, on the Nightdrive Stripe account, and the fee is taken automatically. Switch to single cart once RichGXTH’s own Stripe account is connected.'}</p>
    ${c.cartAvailable ? '' : '<p class="note">RichGXTH’s Stripe account isn’t connected yet. In Stripe: make the account, turn on Connect, then add its secret key to the Worker as <b>RICHGXTH_STRIPE_SECRET_KEY</b> and a webhook (to <b>/stripe-webhook/cart</b>, for your account and connected accounts) as <b>RICHGXTH_STRIPE_WEBHOOK_SECRET</b>.</p>'}
    <div class="rowline"><div><span class="hd">Your cut goes to</span><div class="dim" style="font-size: 17px">${c.ownerIsMe
      ? (c.ownerReady ? 'your payout account on RichGXTH’s Stripe. Ready.' : 'your payout account on RichGXTH’s Stripe, which isn’t set up yet. Set it up under Sell → Payouts; anything owed waits until then.')
      : c.ownerUid ? 'another admin’s payout account.' : 'no one yet. Your cut waits until you pick an account.'}</div></div>
      ${c.ownerIsMe ? '' : '<button type="button" class="btn small" id="ownerMine">Send it to my payout account</button>'}</div>
    <div style="display: flex; flex-wrap: wrap; gap: 10px; margin-top: 18px">
      ${on ? '<button type="button" class="btn" id="modeDirect">Switch back to one seller at a time</button>'
        : `<button type="button" class="btn red" id="modeCart" ${c.cartAvailable ? '' : 'disabled'}>Switch on single-cart checkout</button>`}
      ${on ? '<button type="button" class="btn" id="retryAll">Retry transfers that are owed</button>' : ''}</div>`;
  const go = (mode, b) => {
    const msg = mode === 'cart'
      ? 'Switch on single-cart checkout? Sellers who haven’t set up payouts on RichGXTH’s Stripe account yet will go offline until they do.'
      : 'Switch back to one seller at a time? Checkout goes back to the Nightdrive Stripe account.';
    if (!confirm(msg)) return;
    busy(b, async () => {
      const r = await call('setCheckoutMode', { mode });
      toast(mode === 'cart' ? `Single cart is on. ${r.ready} seller${r.ready === 1 ? ' is' : 's are'} ready, ${r.waiting} still need${r.waiting === 1 ? 's' : ''} to set up payouts.` : 'Back to one seller at a time.');
      await api.refreshProfile(); checkoutPanel(api.profile);
    });
  };
  $('#modeCart') && ($('#modeCart').onclick = e => go('cart', e.currentTarget));
  $('#modeDirect') && ($('#modeDirect').onclick = e => go('direct', e.currentTarget));
  $('#ownerMine') && ($('#ownerMine').onclick = e => busy(e.currentTarget, async () => { await call('setOwnerPayout'); await api.refreshProfile(); checkoutPanel(api.profile); toast('Your cut will go to your payout account.'); }));
  $('#retryAll') && ($('#retryAll').onclick = e => busy(e.currentTarget, async () => { const r = await call('retryTransfers', {}); toast(r.tried ? `Tried ${r.tried} order${r.tried === 1 ? '' : 's'}. Check the Earnings tab.` : 'Nothing is owed right now.'); }));
}

// ---------- Shopify connection (required: merch is imported from it, every sale is recorded in it) ----------
const ago = t => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
function shopPanel(me, official) {
  const box = $(official ? '#officialShopPanel' : '#shopPanel');
  const shop = official ? me.officialShop : me.shopify;
  const title = official ? 'RichGXTH’s Shopify store' : 'Shopify store';
  const after = async r => { toast(`Connected ${r.shopName}. Imported ${r.synced} merch item${r.synced === 1 ? '' : 's'}.`); await api.refreshProfile(); sell(); };
  if (shop) {
    box.innerHTML = `<div style="display: flex; flex-wrap: wrap; gap: 16px; align-items: center; justify-content: space-between">
      <div><h3 class="hd" style="margin: 0; font-size: 26px">${title}</h3>
        <p class="dim" style="margin: 4px 0 0">Connected: <b style="color: var(--ink)">${esc(shop.shopName)}</b> (${esc(shop.domain)})</p>
        <p class="dim" style="margin: 2px 0 0; font-size: 16px">${shop.merchCount ?? 0} merch item${shop.merchCount === 1 ? '' : 's'} imported · synced ${ago(shop.syncedAt)} · syncs every hour${shop.autoOrders ? ' · every sale is created as an order in this store' : ''}</p></div>
      <div style="display: flex; flex-wrap: wrap; gap: 10px; align-items: center"><span class="pill ok">connected</span>
        <button type="button" class="btn small" data-sync>Sync now</button><button type="button" class="btn small" data-disc>Disconnect</button></div></div>
    ${shop.autoOrders ? '' : `<details style="margin-top: 14px"><summary class="dim" style="cursor: pointer; font-size: 17px">Optional: put each sale into Shopify as an order automatically</summary>
      <p class="dim" style="font-size: 16px; margin: 8px 0">Without this, sales show in your Sales list here and you ship them yourself. To have them land in Shopify too, make an app in Shopify’s <b>Dev Dashboard</b> (Shopify admin → Settings → Apps → Develop apps) with the scopes <b>write_orders</b> and <b>read_products</b>, install it on your store, then paste its Client ID and Client secret.</p>
      <form class="form" data-autoform>
        <label class="full">myshopify.com address<input name="domain" value="${esc(shop.apiDomain || (/\.myshopify\.com$/.test(shop.domain) ? shop.domain : ''))}" placeholder="your-store.myshopify.com" autocapitalize="off" spellcheck="false" required></label>
        <label>Client ID<input name="clientId" autocapitalize="off" spellcheck="false" autocomplete="off" required></label>
        <label>Client secret<input name="clientSecret" type="password" autocapitalize="off" spellcheck="false" autocomplete="off" required></label>
        <div class="full"><button class="btn small">Turn on automatic orders</button></div></form></details>`}`;
    box.querySelector('[data-sync]').onclick = e => busy(e.currentTarget, async () => {
      const r = await call('syncShopify', { official });
      toast(`Synced ${r.synced} merch item${r.synced === 1 ? '' : 's'}${r.removed ? `, ${r.removed} removed` : ''}.`);
      await api.refreshProfile(); sell();
    });
    box.querySelector('[data-disc]').onclick = e => {
      if (!confirm(official ? 'Disconnect RichGXTH’s store? Official items come down until you reconnect.' : 'Disconnect your store? Everything you sell comes down until you reconnect.')) return;
      busy(e.currentTarget, async () => { await call('disconnectShopify', { official }); toast('Disconnected.'); await api.refreshProfile(); sell(); });
    };
    const af = box.querySelector('[data-autoform]');
    if (af) af.onsubmit = e => {
      e.preventDefault();
      busy(e.submitter, async () => after(await call('connectShopify', { domain: af.domain.value, clientId: af.clientId.value, clientSecret: af.clientSecret.value, official })));
    };
    return;
  }
  box.innerHTML = `<h3 class="hd" style="margin: 0; font-size: 26px">${title}</h3>
    <p class="dim" style="margin: 4px 0 12px">${official ? 'Required for official drops.' : 'Required to sell.'} Type your store’s address and your merch comes in automatically. Buyers pay here through Stripe.</p>
    <form class="form shopform" data-shopform>
      <label>Store address<input name="domain" placeholder="your-store.myshopify.com" autocapitalize="off" spellcheck="false" required></label>
      <div><button class="btn red">Connect store</button></div></form>
    <p class="dim" style="font-size: 15px; margin: 10px 0 0">Your store needs to be open (no password page). Products tagged “beat” or “song” aren’t imported as merch.</p>`;
  const sf = box.querySelector('[data-shopform]');
  sf.onsubmit = e => {
    e.preventDefault();
    busy(e.submitter, async () => after(await call('connectShopify', { domain: sf.domain.value, official })));
  };
}

function listingForm(me, l) {
  const box = $('#listingForm');
  if (!me.shopify && !(me.isAdmin && me.officialShop) && !l) {
    $('#formTitle').textContent = 'New listing';
    box.innerHTML = `<p class="note" style="margin: 0">Connect your Shopify store above to start selling. Your merch comes in from Shopify on its own, and beats and songs get listed here.</p>`;
    return;
  }
  $('#formTitle').textContent = l ? `Edit “${l.title}”` : 'New beat or song';
  const type = l?.type === 'song' ? 'song' : 'beat';
  const link = l?.shopifyVariants?.[''] || '';
  box.innerHTML = `<form class="form" id="lf">
    <p class="full dim" style="margin: 0; font-size: 16px">Merch comes in from your Shopify store automatically. Beats and songs need their audio here and a matching product in your Shopify store.</p>
    <label>Type<select name="type" ${l ? 'disabled' : ''}>${[['beat', 'Beat'], ['song', 'Song']].map(([v, t]) => `<option value="${v}" ${type === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="full">Shopify product (required)<select name="shopify" required><option value="">${link ? 'loading your products…' : 'loading your products…'}</option></select></label>
    <label>Title<input name="title" maxlength="80" required value="${esc(l?.title || '')}"></label>
    <label>Price (USD)<input name="price" type="number" min="1" max="10000" step="0.01" required value="${l ? (l.price / 100).toFixed(2) : ''}"></label>
    <label class="f-beat">BPM<input name="bpm" type="number" min="40" max="300" value="${esc(l?.bpm ?? '')}"></label>
    <label class="f-beat">Key<input name="musicKey" maxlength="12" placeholder="e.g. F#m" value="${esc(l?.musicKey || '')}"></label>
    <label class="f-song">Artist<input name="artist" maxlength="60" value="${esc(l?.artist || '')}"></label>
    <label class="full">Description${'' }<textarea name="description" maxlength="1000" placeholder="what it is, license terms for beats, sizing for merch…">${esc(l?.description || '')}</textarea></label>
    <label>${type === 'merch' ? 'Photo' : 'Cover art'} <span class="dim" style="font-size: 15px">${l?.imageKey ? '(uploaded, pick a new one to replace)' : 'jpg, png or webp'}</span><input name="image" type="file" accept="image/jpeg,image/png,image/webp,image/gif"></label>
    <label class="f-digital">Preview (mp3, plays on the site) <span class="dim" style="font-size: 15px">${l?.previewKey ? '(uploaded)' : 'required'}</span><input name="preview" type="file" accept="audio/*"></label>
    <label class="f-digital">Full file buyers download <span class="dim" style="font-size: 15px">${l ? '(uploaded)' : 'wav, mp3 or zip, max 95 MB'}</span><input name="file" type="file" accept="audio/*,.zip,application/zip"></label>
    ${me.isAdmin ? `<label class="check full"><input type="checkbox" name="official" ${l?.official ? 'checked' : ''}> Official RichGXTH drop (sold by the platform, no fee)</label>` : ''}
    <label class="check full"><input type="checkbox" name="listed" ${l?.listed === false ? '' : 'checked'}> Show it in the shop</label>
    <div class="full" id="upProg" hidden><p class="dim" style="margin: 0 0 6px" id="upLabel"></p><div class="progress"><i></i></div></div>
    <div class="full" style="display: flex; flex-wrap: wrap; gap: 12px"><button class="btn red">${l ? 'Save changes' : 'Post it'}</button>${l ? '<button type="button" class="btn" id="cancelEdit">Cancel</button>' : ''}</div>
  </form>`;
  const f = $('#lf');
  const show = () => {
    const t = f.type.value;
    f.querySelectorAll('.f-beat').forEach(e => e.hidden = t !== 'beat');
    f.querySelectorAll('.f-song').forEach(e => e.hidden = t !== 'song');
    f.querySelectorAll('.f-merch').forEach(e => e.hidden = t !== 'merch');
    f.querySelectorAll('.f-digital').forEach(e => e.hidden = t === 'merch');
  };
  f.type.onchange = show; show();
  // Shopify products to link to (beat/song-tagged first)
  let products = [];
  const loadProducts = async () => {
    const sel = f.shopify;
    try {
      products = (await call('shopifyProducts', { official: !!f.official?.checked })).products;
      const opts = products.flatMap(p => p.variants.map(v => ({ id: v.id, label: `${p.title}${v.title && !/^default title$/i.test(v.title) ? ' – ' + v.title : ''} (${money(v.price)})${p.kind ? ' · ' + p.kind : ''}`, price: v.price, title: p.title })));
      sel.innerHTML = `<option value="">Pick the matching Shopify product…</option>` + opts.map(o => `<option value="${esc(o.id)}" data-price="${o.price}" data-title="${esc(o.title)}" ${o.id === link ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
      if (!opts.length) sel.innerHTML = '<option value="">No products in your Shopify store yet. Add one (tag it “beat” or “song”).</option>';
    } catch (e) { sel.innerHTML = `<option value="">${esc(e.message)}</option>`; }
  };
  loadProducts();
  f.official?.addEventListener('change', loadProducts);
  f.shopify.addEventListener('change', () => {
    const o = f.shopify.selectedOptions[0];
    if (o?.dataset.price && !f.price.value) f.price.value = (Number(o.dataset.price) / 100).toFixed(2);
    if (o?.dataset.title && !f.title.value) f.title.value = o.dataset.title;
  });
  $('#cancelEdit')?.addEventListener('click', () => listingForm(me, null));
  f.onsubmit = e => {
    e.preventDefault();
    busy(e.submitter, async () => {
      const t = f.type.value;
      if (!f.shopify.value) throw new Error('Pick the matching Shopify product.');
      const data = { id: l?.id, type: t, title: f.title.value, price: Math.round(Number(f.price.value) * 100), description: f.description.value, listed: f.listed.checked, official: !!f.official?.checked,
        shopifyVariants: { '': f.shopify.value }, shopifyTitle: f.shopify.selectedOptions[0]?.dataset.title || '' };
      if (t === 'beat') Object.assign(data, { bpm: f.bpm.value, musicKey: f.musicKey.value });
      if (t === 'song') data.artist = f.artist.value;
      if (!l && t !== 'merch' && (!f.preview.files[0] || !f.file.files[0])) throw new Error('Add a preview and the full file.');
      const prog = $('#upProg'), bar = prog.querySelector('i');
      const up = async (kind, file, label) => {
        prog.hidden = false; $('#upLabel').textContent = `uploading ${label}…`; bar.style.width = '0';
        return upload(kind, file, p => { bar.style.width = Math.round(p * 100) + '%'; });
      };
      if (f.image.files[0]) data.imageKey = await up('image', await shrinkImage(f.image.files[0]), 'picture');
      if (t !== 'merch' && f.preview.files[0]) data.previewKey = await up('preview', f.preview.files[0], 'preview');
      if (t !== 'merch' && f.file.files[0]) data.fileKey = await up('file', f.file.files[0], 'full file');
      prog.hidden = true;
      const r = await call('saveListing', data);
      toast(r.needsPayouts ? 'Saved. It goes live once your Stripe payouts are set up.' : r.active ? 'Saved. It’s live.' : 'Saved.');
      listingForm(me, null); loadMine(me);
    });
  };
}

async function loadMine(me) {
  const box = $('#mine');
  try {
    const mine = await api.myListings();
    box.innerHTML = mine.length ? mine.map(l => `<div class="rowline"><div><a href="#/item/${esc(l.id)}" class="hd">${esc(l.title)}</a> ${l.official ? '<span class="pill warn">official</span>' : ''}
      <div class="dim" style="font-size: 17px">${esc(l.type)} · ${priceLabel(l)} · ${l.sold || 0} sold${l.unavailable?.length ? ` · sold out: ${esc(l.unavailable.join(', ') || 'all')}` : ''}${l.shopifyTitle ? ` · Shopify: ${esc(l.shopifyTitle)}` : ''}</div></div>
      <div style="display: flex; gap: 10px; align-items: center"><span class="pill ${l.active ? 'ok' : 'off'}">${l.active ? 'live' : !l.listed ? 'hidden' : (l.official ? !me.officialShop : !me.shopify) ? 'needs Shopify' : 'waiting on payouts'}</span>
      ${l.source === 'shopify' ? `<span class="pill warn">from Shopify</span><button type="button" class="btn small" data-show="${esc(l.id)}" data-on="${l.listed ? '0' : '1'}">${l.listed ? 'Hide' : 'Show'}</button>`
        : `<button type="button" class="btn small" data-edit="${esc(l.id)}">Edit</button><button type="button" class="btn small" data-del="${esc(l.id)}">Delete</button>`}</div></div>`).join('') : '<p class="dim">nothing listed yet.</p>';
    box.querySelectorAll('[data-show]').forEach(b => b.onclick = () => busy(b, async () => { await call('setListed', { id: b.dataset.show, listed: b.dataset.on === '1' }); loadMine(me); }));
    box.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
      const l = mine.find(x => x.id === b.dataset.edit);
      if (l.type === 'bundle') { bundleForm(me, l); $('#bundleForm').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
      listingForm(me, l); $('#listingForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      if (!confirm('Delete this listing? People who already bought it keep their downloads.')) return;
      busy(b, async () => { await call('deleteListing', { id: b.dataset.del }); toast('Deleted.'); loadMine(me); });
    });
  } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}

// make or edit a bundle: 2 to 8 of your own items at one price
async function bundleForm(me, b) {
  const box = $('#bundleForm');
  if (!box) return;
  let mine;
  try { mine = (await api.myListings()).filter(l => !l.deleted && l.type !== 'bundle'); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  const official = b ? !!b.official : false;
  const chosen = new Set(b?.items || []);
  const base = l => l.type === 'merch' && l.prices ? Math.min(...Object.values(l.prices)) : l.price;
  box.innerHTML = `<h3 class="hd" style="margin: 0 0 4px; font-size: 26px">${b ? 'Edit bundle' : 'New bundle'}</h3>
    <p class="dim" style="margin: 0 0 14px">Put 2 to 8 of your items together at a lower price. Buyers pick sizes for each piece of merch. Bundles with a beat or song are one per order.</p>
    ${mine.length < 2 ? '<p class="dim">List at least 2 items first.</p>' : `<form class="form" id="bf">
      ${me.isAdmin && !b ? '<label class="full check"><input type="checkbox" name="official"> Official RichGXTH bundle (official items only)</label>' : ''}
      <fieldset class="full fs"><legend>Items</legend><div class="pick-list" id="pickList"></div></fieldset>
      <label>Bundle name<input name="title" maxlength="80" value="${esc(b?.title || '')}" required></label>
      <label>Bundle price ($)<input name="price" type="number" min="1" step="0.01" inputmode="decimal" value="${b ? (b.price / 100).toFixed(2) : ''}" required></label>
      <label class="full">Description (optional)<textarea name="description" rows="2" maxlength="1000">${esc(b?.description || '')}</textarea></label>
      <p class="full split-example" id="bundleSum" style="margin: 0"></p>
      <div class="full" style="display: flex; gap: 10px; flex-wrap: wrap"><button class="btn red">${b ? 'Save bundle' : 'Create bundle'}</button>${b ? '<button type="button" class="btn" id="bfCancel">Cancel</button>' : ''}</div></form>`}`;
  const f = $('#bf', box);
  if (!f) return;
  const isOfficial = () => b ? official : !!f.official?.checked;
  const drawPicks = () => {
    const list = mine.filter(l => !!l.official === isOfficial());
    $('#pickList', box).innerHTML = list.length ? list.map(l => `<label class="pick"><input type="checkbox" value="${esc(l.id)}" ${chosen.has(l.id) ? 'checked' : ''}>
      <span class="pick-t">${esc(l.title)}<small>${esc(l.type)} · ${priceLabel(l)}${l.active ? '' : ' · not live'}</small></span></label>`).join('') : `<p class="dim">No ${isOfficial() ? 'official' : ''} items yet.</p>`;
    sum();
  };
  const sum = () => {
    const picked = mine.filter(l => chosen.has(l.id) && !!l.official === isOfficial());
    const worth = picked.reduce((n, l) => n + base(l), 0), price = Math.round(Number(f.price.value) * 100) || 0;
    $('#bundleSum', box).innerHTML = picked.length ? `${picked.length} ${picked.length === 1 ? 'item' : 'items'} worth <b>${money(worth)}</b> on their own${price ? (price < worth ? ` · buyers save <b>${money(worth - price)}</b>` : ' · <b>the bundle price has to be lower than that</b>') : ''}` : 'Tick the items to put in the bundle.';
  };
  $('#pickList', box).onchange = e => { const c = e.target.closest('input[type=checkbox]'); if (!c) return; c.checked ? chosen.add(c.value) : chosen.delete(c.value); sum(); };
  f.price.oninput = sum;
  if (f.official) f.official.onchange = () => { chosen.clear(); drawPicks(); };
  $('#bfCancel', box)?.addEventListener('click', () => bundleForm(me, null));
  drawPicks();
  f.onsubmit = e => {
    e.preventDefault();
    busy(e.submitter, async () => {
      const items = mine.filter(l => chosen.has(l.id) && !!l.official === isOfficial()).map(l => l.id);
      const r = await call('saveBundle', { id: b?.id, official: isOfficial(), title: f.title.value, price: Math.round(Number(f.price.value) * 100), description: f.description.value, items });
      toast(r.needsPayouts ? 'Saved. It goes live once payouts are set up.' : b ? 'Bundle saved.' : 'Bundle is live.');
      bundleForm(me, null);
      loadMine(me);
    });
  };
}

async function loadSales(sel, fetchFn) {
  const box = $(sel);
  try {
    const orders = await fetchFn();
    box.innerHTML = orders.length ? orders.map(o => `<div class="rowline"><div><span class="hd">${esc(o.lines.map(l => l.title + (l.size ? ` (${l.size})` : '') + (l.qty > 1 ? ' ×' + l.qty : '')).join(', '))}</span>
      <div class="dim" style="font-size: 17px">${money(o.total)}${o.fee ? ` · fee ${money(o.fee)}` : ''} · ${esc(o.buyerName || o.buyerEmail || 'a fan')}</div>
      <div style="font-size: 16px; margin-top: 2px">${o.shopify?.status === 'manual' ? '' : o.shopify?.status === 'sent' ? `<span class="pill ok">Shopify ${esc(o.shopify.name || 'order')}</span>` : o.shopify?.status === 'failed' ? `<span class="pill warn">not in Shopify yet</span> <span class="dim">${esc(o.shopify.error)}</span> <button type="button" class="linkbtn" data-resend="${esc(o.id)}">Resend to Shopify</button>` : `<span class="pill off">sending to Shopify…</span>`}</div>
      ${o.shipping ? `<div class="dim" style="font-size: 17px">ship to ${esc(o.shipping.name)}, ${esc([o.shipping.address?.line1, o.shipping.address?.line2, o.shipping.address?.city, o.shipping.address?.state, o.shipping.address?.postal_code, o.shipping.address?.country].filter(Boolean).join(', '))}</div>` : ''}</div>
      ${o.needsShipping ? (o.shipStatus === 'shipped' ? `<span class="pill ok">shipped${o.tracking ? ' · ' + esc(o.tracking) : ''}</span>` : `<form data-ship="${esc(o.id)}" style="display: flex; gap: 8px; align-items: center"><label class="sr" for="tr-${esc(o.id)}">Tracking number</label><input id="tr-${esc(o.id)}" name="tracking" placeholder="tracking # (optional)" style="width: 200px"><button class="btn small">Mark shipped</button></form>`) : '<span class="pill ok">delivered</span>'}</div>`).join('') : '<p class="dim">no sales yet.</p>';
    box.querySelectorAll('[data-resend]').forEach(b => b.onclick = () => busy(b, async () => {
      const r = await call('resendToShopify', { orderId: b.dataset.resend });
      toast(r.shopify?.status === 'sent' ? `Created ${r.shopify.name} in Shopify.` : `Still failing: ${r.shopify?.error || 'unknown error'}`, r.shopify?.status !== 'sent');
      loadSales(sel, fetchFn);
    }));
    box.querySelectorAll('[data-ship]').forEach(f => f.onsubmit = e => { e.preventDefault(); busy(e.submitter, async () => { await call('markShipped', { orderId: f.dataset.ship, tracking: f.tracking.value }); toast('Marked shipped.'); loadSales(sel, fetchFn); }); });
  } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}

// ---------- upcoming shows ----------
const showWhen = at => new Date(at).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const showDay = at => { const d = new Date(at); return { mon: d.toLocaleString(undefined, { month: 'short' }), day: d.getDate() }; };
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const showRow = s => { const d = showDay(s.at); return `<div class="show">
    <div class="show-date"><span>${esc(d.mon)}</span><b>${d.day}</b></div>
    <div class="show-main"><h3>${esc(s.title)}</h3>
      <p>${esc(showWhen(s.at))}${s.venue ? ` · ${esc(s.venue)}` : ''}${s.city ? ` · ${esc(s.city)}` : ''}</p>${s.note ? `<p class="dim">${esc(s.note)}</p>` : ''}</div>
    ${s.url ? `<a class="btn red" href="${esc(s.url)}" target="_blank" rel="noopener nofollow" title="${esc(hostOf(s.url))}">${esc(s.linkLabel || 'Tickets')}</a>` : '<span class="show-tba">Tickets soon</span>'}</div>`; };
async function loadShows() {
  const box = $('#showList');
  if (!box) return;
  try {
    const shows = await getShows();
    if (!document.body.contains(box)) return;
    box.innerHTML = shows.length ? shows.map(showRow).join('') : '<p class="empty">No shows on the calendar yet. Check back soon.</p>';
  } catch { box.innerHTML = '<p class="dim">The shows didn’t load. Refresh to try again.</p>'; }
}
async function showAdmin(edit) {
  const box = $('#showAdmin');
  const shows = await getShows().catch(() => []);
  if (!document.body.contains(box)) return;
  const local = at => { const d = new Date(at); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  const e = edit ? shows.find(s => s.id === edit) : null;
  box.innerHTML = `${shows.map(s => `<div class="rowline"><div><span class="hd">${esc(s.title)}</span><div class="dim" style="font-size: 17px">${esc(showWhen(s.at))}${s.venue ? ' · ' + esc(s.venue) : ''}${s.city ? ' · ' + esc(s.city) : ''}${s.url ? ` · <a href="${esc(s.url)}" target="_blank" rel="noopener nofollow">${esc(s.linkLabel)}: ${esc(hostOf(s.url))}</a>` : ' · no link yet'}</div></div>
      <div style="display: flex; gap: 8px"><button type="button" class="btn small" data-editshow="${esc(s.id)}">Edit</button><button type="button" class="btn small" data-delshow="${esc(s.id)}">Remove</button></div></div>`).join('') || '<p class="dim">No upcoming shows yet.</p>'}
    <form class="form" id="sf" style="margin-top: 18px">
      <label>Show name<input name="title" maxlength="80" required placeholder="Dead Bunnies live" value="${esc(e?.title || '')}"></label>
      <label>Date and time<input name="at" type="datetime-local" required value="${e ? local(e.at) : ''}"></label>
      <label>Venue (optional)<input name="venue" maxlength="80" value="${esc(e?.venue || '')}"></label>
      <label>City (optional)<input name="city" maxlength="60" placeholder="Houston, TX" value="${esc(e?.city || '')}"></label>
      <label>Ticket or info link (optional)<input name="url" maxlength="500" inputmode="url" placeholder="https://…" value="${esc(e?.url || '')}"></label>
      <label>Button text<input name="linkLabel" maxlength="24" placeholder="Tickets" value="${esc(e?.linkLabel || '')}"></label>
      <label class="full">Note (optional)<input name="note" maxlength="140" placeholder="all ages, free before 10, etc." value="${esc(e?.note || '')}"></label>
      <div class="full" style="display: flex; gap: 10px"><button class="btn red">${e ? 'Save show' : 'Add show'}</button>${e ? '<button type="button" class="btn" id="sfCancel">Cancel</button>' : ''}</div></form>`;
  box.querySelectorAll('[data-delshow]').forEach(b => b.onclick = () => busy(b, async () => { await call('deleteShow', { id: b.dataset.delshow }); toast('Show removed.'); showAdmin(); }));
  box.querySelectorAll('[data-editshow]').forEach(b => b.onclick = () => showAdmin(b.dataset.editshow));
  $('#sfCancel') && ($('#sfCancel').onclick = () => showAdmin());
  $('#sf').onsubmit = ev => { ev.preventDefault(); const f = ev.target; busy(ev.submitter, async () => {
    await call('saveShow', { id: e?.id, title: f.title.value, at: new Date(f.at.value).getTime(), venue: f.venue.value, city: f.city.value, url: f.url.value, linkLabel: f.linkLabel.value, note: f.note.value });
    toast(e ? 'Show saved.' : 'Show added.'); showAdmin();
  }); };
}

async function dropAdmin() {
  const box = $('#dropAdmin');
  const drops = (await api.drops().catch(() => [])).filter(d => d.dropAt > Date.now() - 864e5).sort((a, b) => a.dropAt - b.dropAt);
  box.innerHTML = `${drops.map(d => `<div class="rowline"><div><span class="hd">${esc(d.title)}</span><div class="dim" style="font-size: 17px">${esc(d.type)} · ${esc(new Date(d.dropAt).toLocaleString())}${d.note ? ' · ' + esc(d.note) : ''}</div></div><button type="button" class="btn small" data-deldrop="${esc(d.id)}">Remove</button></div>`).join('')}
    <form class="form" id="df" style="margin-top: 18px">
      <label>Drop name<input name="title" maxlength="80" required></label>
      <label>Type<select name="type"><option value="merch">Merch</option><option value="beat">Beat</option><option value="song">Song</option><option value="other">Other</option></select></label>
      <label>Drops on<input name="dropAt" type="datetime-local" required></label>
      <label>Note (optional)<input name="note" maxlength="140" placeholder="limited to 50, etc."></label>
      <div class="full"><button class="btn red">Add drop</button></div></form>`;
  if (!document.body.contains(box)) return;
  box.querySelectorAll('[data-deldrop]').forEach(b => b.onclick = () => busy(b, async () => { await call('deleteDrop', { id: b.dataset.deldrop }); dropAdmin(); }));
  $('#df').onsubmit = e => { e.preventDefault(); const f = e.target; busy(e.submitter, async () => {
    await call('saveDrop', { title: f.title.value, type: f.type.value, dropAt: new Date(f.dropAt.value).getTime(), note: f.note.value });
    toast('Drop added.'); dropAdmin();
  }); };
}

// ---------- texture tiles: drawn once, used as repeating backgrounds ----------
(function textures() {
  return; // the More Lore look is flat black: no paper or grain textures
  const tile = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return `url(${c.toDataURL('image/png')})`; };
  const noise = tile(160, 160, (x, w, h) => {
    const img = x.createImageData(w, h);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random();
      img.data[i] = 205; img.data[i + 1] = 26; img.data[i + 2] = 26; img.data[i + 3] = v > 0.55 ? (v - 0.55) * 300 : 0;
    }
    x.putImageData(img, 0, 0);
  });
  const streaks = tile(256, 512, (x, w, h) => {
    for (let i = 0; i < 70; i++) {
      x.strokeStyle = `rgba(235, 225, 215, ${0.015 + Math.random() * 0.06})`; x.lineWidth = Math.random() < 0.8 ? 1 : 2;
      const sx = Math.random() * w, y0 = Math.random() * h, len = 40 + Math.random() * 300;
      x.beginPath(); x.moveTo(sx, y0); x.lineTo(sx + (Math.random() - 0.5) * 4, y0 + len); x.stroke();
    }
  });
  document.documentElement.style.setProperty('--noise', noise);
  document.documentElement.style.setProperty('--streaks', streaks);
})();

// ---------- ransom-note headings: every letter cut from different paper ----------
function ransomize(root = view) {
  return; // plain condensed caps now, no ransom-note letters
  root.querySelectorAll('.sechead h2:not(.ransom), .item h1:not(.ransom)').forEach(h => {
    const text = h.textContent.trim();
    let seed = [...text].reduce((n, c) => n * 31 + c.charCodeAt(0), 7) >>> 0;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    h.setAttribute('aria-label', text);
    h.classList.add('ransom');
    h.classList.remove('rough');
    h.innerHTML = [...text].map((c, i) => c === ' ' ? '<span class="sp" aria-hidden="true"> </span>'
      : `<span aria-hidden="true" class="l${Math.floor(rnd() * 6)}" style="--lr: ${(rnd() * 14 - 7).toFixed(1)}deg; --ly: ${(rnd() * 8 - 4).toFixed(0)}px; --ld: ${(-rnd() * 3).toFixed(2)}s">${c.replace(/[<&]/g, m => m === '<' ? '&lt;' : '&amp;')}</span>`).join('');
  });
}

// ---------- motion: scroll reveal + drifting ash ----------
const still = matchMedia('(prefers-reduced-motion: reduce)');
const revealer = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => {
  if (e.isIntersecting) { e.target.classList.add('in'); revealer.unobserve(e.target); }
}), { rootMargin: '0px 0px -8% 0px' }) : null;
function reveal() {
  if (!revealer || still.matches) return;
  view.querySelectorAll('.card, .beat, .song, .panel, .cta, .rowline, .sechead, .empty, .item .art, .item .info').forEach((el, i) => {
    if (el.classList.contains('reveal')) return;
    el.classList.add('reveal');
    el.style.transitionDelay = `${Math.min(i % 6, 5) * 70}ms`;
    revealer.observe(el);
  });
}
let revealQueued = false;
new MutationObserver(() => {
  if (revealQueued || document.body.classList.contains('on-drops')) return;
  revealQueued = true;
  requestAnimationFrame(() => { revealQueued = false; ransomize(); reveal(); });
}).observe(view, { childList: true, subtree: true });

(function ash() {
  return; // no falling ash in the More Lore look
  const c = $('#ash');
  if (!c || still.matches) return;
  const ctx = c.getContext('2d');
  const dpr = Math.min(2, devicePixelRatio || 1);
  let w, h;
  const size = () => { w = innerWidth; h = innerHeight; c.width = w * dpr; c.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size(); addEventListener('resize', size);
  const sprite = (r, g, b) => { const s = document.createElement('canvas'); s.width = s.height = 24; const x = s.getContext('2d'); const gr = x.createRadialGradient(12, 12, 0, 12, 12, 12); gr.addColorStop(0, `rgba(${r},${g},${b},1)`); gr.addColorStop(0.3, `rgba(${r},${g},${b},0.6)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`); x.fillStyle = gr; x.fillRect(0, 0, 24, 24); return s; };
  const EMBER = sprite(255, 80, 50), ASH = sprite(190, 180, 170);
  const bits = Array.from({ length: 55 }, () => ({ x: Math.random(), y: Math.random(), vy: 0.0004 + Math.random() * 0.0009, sw: Math.random() * 6.28, r: 0.8 + Math.random() * 2, ember: Math.random() < 0.3 }));
  let last = performance.now();
  const tick = t => {
    const dt = Math.min(50, t - last) / 16.7; last = t;
    ctx.clearRect(0, 0, w, h);
    if (!document.body.classList.contains('on-drops') && !document.hidden) for (const b of bits) {
      b.y += b.vy * dt; b.sw += 0.02 * dt;
      if (b.y > 1.02) { b.y = -0.02; b.x = Math.random(); }
      const x = (b.x + Math.sin(b.sw) * 0.01) * w, y = b.y * h;
      const s = b.r * (b.ember ? 6 : 3);
      ctx.globalAlpha = b.ember ? 0.5 + 0.4 * Math.sin(b.sw * 2) : 0.35;
      ctx.drawImage(b.ember ? EMBER : ASH, x - s / 2, y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
    running = !document.body.classList.contains('on-drops') && !document.hidden;
    if (running) requestAnimationFrame(tick); else ctx.clearRect(0, 0, w, h);
  };
  let running = false;
  const start = () => { if (!running && !document.body.classList.contains('on-drops') && !document.hidden) { running = true; last = performance.now(); requestAnimationFrame(tick); } };
  document.addEventListener('visibilitychange', start);
  addEventListener('hashchange', () => setTimeout(start, 0));
  start();
})();

// ---------- router ----------
async function route() {
  cleanup?.(); cleanup = null;
  const [path] = location.hash.replace(/^#/, '').split('?');
  const parts = path.split('/').filter(Boolean);
  document.querySelectorAll('nav.top .links a').forEach(a => {
    const on = a.getAttribute('href') === '#/' + (['merch', 'beats', 'songs'].includes(parts[0]) ? 'community' : parts[0] || '');
    if (on) { a.setAttribute('aria-current', 'page'); a.scrollIntoView({ block: 'nearest', inline: 'center' }); } else a.removeAttribute('aria-current');
  });
  if (a11yMoved) view.focus({ preventScroll: true });
  a11yMoved = true;
  window.scrollTo(0, 0);
  document.body.classList.toggle('on-drops', parts[0] === 'drops');
  await api.ready;
  if (parts[0]?.startsWith('@')) { await profilePage(decodeURIComponent(parts[0].slice(1))); return; }
  switch (parts[0]) {
    case 'drops': {
      if (!document.querySelector('link[href="drops.css"]')) {
        const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'drops.css' });
        await new Promise(r => { l.onload = l.onerror = r; document.head.append(l); });
      }
      const { renderDrops } = await import('./drops.js');
      if (!location.hash.startsWith('#/drops')) return;
      cleanup = renderDrops(view, api); document.title = 'Upcoming drops — RichGXTH'; return;
    }
    case 'item': await item(parts[1]); break;
    case 'cart': cartView(); break;
    case 'library': await library(); break;
    case 'sell': await sell(); break;
    case 'admin': await adminPage(); document.title = 'Admin — RichGXTH'; return;
    case 'profile': await myProfilePage(); document.title = 'Your profile — RichGXTH'; return;
    case 'shows': await home('shows'); break;
    case 'merch': case 'beats': case 'songs': await community(parts[0]); document.title = 'Community — RichGXTH'; return;
    case 'community': await community(parts[1]); document.title = 'Community — RichGXTH'; return;
    case 'roster': await rosterPage(); document.title = 'Roster — RichGXTH'; return;
    default: await home();
  }
  document.title = 'RichGXTH — merch, beats & songs from the underground';
}
let a11yMoved = false;
window.addEventListener('hashchange', route);
route();
