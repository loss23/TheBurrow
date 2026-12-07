// The Burrow web app: router, shop, cart, library, seller desk and drops.
import { api, call, upload, shrinkImage, mediaUrl, configured } from './api.js';
import { money, DIGITAL } from './logic.js';
import { nightdriveUrl } from '../firebase-config.js';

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
const CART = 'burrow-cart';
const cart = {
  get: () => { try { return JSON.parse(localStorage.getItem(CART)) || []; } catch { return []; } },
  set(items) { try { localStorage.setItem(CART, JSON.stringify(items)); } catch {} $('#cartCount').textContent = items.reduce((n, i) => n + i.qty, 0); },
  add(l, size = '', qty = 1) {
    const items = cart.get();
    const same = items.find(i => i.id === l.id && i.size === size);
    if (same && DIGITAL.has(l.type)) { toast('That’s already in your cart.'); return; }
    if (same) same.qty = Math.min(20, same.qty + qty);
    else items.push({ id: l.id, size, qty, title: l.title, price: priceFor(l, size), type: l.type, imageKey: l.imageKey || null, seller: l.official ? 'official' : l.sellerId, sellerName: l.official ? 'The Burrow' : l.sellerName });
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
  if (lastUid !== undefined && uid !== lastUid && /^#\/(sell|library|cart)/.test(location.hash)) route();
  lastUid = uid;
});

// ---------- shared bits ----------
const wrap = html => `<div class="wrap">${html}</div>`;
const needSignIn = (what) => wrap(`<section class="block"><div class="empty"><p class="salt" style="font-size: 26px; color: var(--ink)">sign in to ${esc(what)}</p><button class="btn red" type="button" data-signin>Sign in</button></div></section>`);
document.addEventListener('click', e => { if (e.target.closest('[data-signin]')) openSignIn(); });
const previewBanner = () => configured ? '' : `<div class="note" style="margin: 24px 0 0">Preview mode: the site isn’t connected to its database yet, so the shop is empty and sign-in is off.</div>`;

// ---------- home ----------
let filter = 'all';
async function home(section) {
  const bunny = $('#bunnyArt').innerHTML;
  view.innerHTML = wrap(`${previewBanner()}
    <header class="hero" id="top">
      <div class="hero-text">
        <div class="eyebrow"><img src="art/all-seeing-eye.png" alt="" decoding="async"><a class="tag" href="#/drops">NEXT DROP — see what’s coming</a></div>
        <h1 class="title rough"><span style="transform: rotate(-9deg) translateY(-14px); font-size: 0.45em; border: 3px solid var(--ink); border-radius: 40% 55% 45% 60%; padding: 0 12px; margin-right: 14px">the</span><span style="transform: rotate(-3deg)">Bur</span><span class="accent" style="transform: rotate(4deg) translateY(10px)">row</span></h1>
        <p style="margin: 0; max-width: 520px; font-size: 24px" class="dim">merch, beats &amp; songs from the underground, dug up straight from the grave. shows booked through Nightdrive.</p>
        <div style="display: flex; flex-wrap: wrap; gap: 16px"><a href="#/merch" class="btn red">Shop the drop</a><a href="#/beats" class="btn">Browse beats</a></div>
      </div>
      <div class="hero-art">${bunny}<img class="sticker" src="art/explicit-sticker.png" alt="" decoding="async"></div>
    </header>`)
    + `<div class="keyband" aria-hidden="true"></div><div class="ticker" aria-hidden="true"><span>${'✕ THE BURROW ✕ MERCH ✕ BEATS ✕ SONGS ✕ SHOWS '.repeat(8)}</span></div><div class="keyband" aria-hidden="true" style="animation-direction: reverse"></div>`
    + wrap(`
    <section class="block" id="merch"><div class="sechead"><div><h2 class="rough" style="transform: rotate(-2deg)">Merch</h2><svg aria-hidden="true" width="220" height="18" viewBox="0 0 220 18" fill="none"><path d="M4 12 C 40 2, 80 16, 120 8 S 190 4, 216 12" stroke="#e0242f" stroke-width="4" stroke-linecap="round"></path></svg></div>
      <div class="chips" role="group" aria-label="Filter merch">${[['all', 'All'], ['official', 'Official drops'], ['community', 'Community']].map(([k, t]) => `<button type="button" class="btn small${filter === k ? ' on' : ''}" data-filter="${k}" aria-pressed="${filter === k}">${t}</button>`).join('')}</div></div>
      <div id="merchGrid" class="grid"><p class="dim">digging…</p></div></section>
    <section class="block" id="beats"><div class="sechead"><div><h2 class="rough" style="transform: rotate(1.5deg)">Beats</h2><p>uploaded by producers in the scene. press play to preview.</p></div><a href="#/sell" class="btn">Upload a beat</a></div>
      <div id="beatList" class="beats"></div></section>
    <section class="block" id="songs"><div class="sechead"><h2 class="rough" style="transform: rotate(-1deg)">Songs</h2></div><div id="songGrid" class="grid"></div></section>
    <section class="block" id="shows"><div class="sechead"><div><h2 class="rough" style="transform: rotate(2deg)">Shows</h2><p>tickets and dates live on Nightdrive.</p></div></div>
      <div class="panel" style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 20px"><p class="hd" style="margin: 0; font-size: 26px">catch the next show in person</p><a href="${esc(nightdriveUrl)}" class="btn" target="_blank" rel="noopener">See shows on Nightdrive</a></div></section>
    <section class="block" style="padding-bottom: 40px"><div class="cta">${[['bill', 4, 140, 7, 0], ['coin', 18, 50, 5, -2], ['bill', 34, 120, 9, -4], ['coin', 52, 40, 6, -1], ['bill', 66, 150, 8, -6], ['coin', 82, 56, 5, -3], ['bill', 90, 110, 10, -7]].map(([f, x, w, d, dl]) => `<img class="cash" src="art/${f}.png" alt="" loading="lazy" style="left: ${x}%; width: ${w}px; animation-duration: ${d}s; animation-delay: ${dl}s">`).join('')}
      <div style="flex: 1 1 520px; min-width: 0"><h2 class="salt rough" style="margin: 0 0 12px; font-size: 40px; line-height: 1.3">sell your beats &amp; merch here</h2>
      <p style="margin: 0; max-width: 620px; font-size: 22px" class="dim">list your stuff, get paid out through Stripe. the platform keeps a 5% fee on community beats, songs &amp; merch — official Burrow drops are fee-free.</p></div>
      <a href="#/sell" class="btn red" style="font-size: 22px; min-height: 56px; padding: 0 30px">Start selling</a></div></section>`);
  if (section) requestAnimationFrame(() => document.getElementById(section)?.scrollIntoView());
  view.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => { filter = b.dataset.filter; home('merch'); });
  let all = [];
  try { all = await api.listings(); } catch (e) { toast(e.message, true); }
  const merch = all.filter(l => l.type === 'merch' && (filter === 'all' || (filter === 'official') === !!l.official));
  const beats = all.filter(l => l.type === 'beat'), songs = all.filter(l => l.type === 'song');
  const empty = (what) => `<div class="empty" style="grid-column: 1 / -1">no ${what} yet. <a href="#/sell" class="accent">be the first to sell some</a>.</div>`;
  $('#merchGrid').innerHTML = merch.length ? merch.map(l => `
    <article class="card"><span class="tape" aria-hidden="true"></span>
      <a href="#/item/${esc(l.id)}" class="ph" aria-label="${esc(l.title)}">${pic(l, '[NO PHOTO]')}${l.official ? '<span class="badge">OFFICIAL</span>' : ''}${soldOut(l) ? '<span class="soldout">sold out</span>' : ''}</a>
      <h3><a href="#/item/${esc(l.id)}">${esc(l.title)}</a></h3>
      <div class="row"><span>${esc(l.sellerName)}</span><span style="color: var(--ink)">${priceLabel(l)}</span></div>
      <a href="#/item/${esc(l.id)}" class="btn" style="width: 100%">${soldOut(l) ? 'Sold out' : 'View'}</a>
    </article>`).join('') : empty('merch');
  $('#beatList').innerHTML = beats.length ? beats.map(l => `
    <div class="beat">
      <button type="button" class="play" data-play="${esc(l.id)}" data-key="${esc(l.previewKey)}" aria-label="Play preview">${ICON.play}</button>
      <div class="who titlebox"><a href="#/item/${esc(l.id)}" class="hd" style="font-size: 22px">${esc(l.title)}</a><div class="dim" style="font-size: 18px">prod. ${esc(l.sellerName)}</div><div class="meta-sm">${[l.bpm ? l.bpm + ' BPM' : '', l.musicKey].filter(Boolean).map(esc).join(' · ')}</div></div>
      ${WAVE}
      <div class="meta">${[l.bpm ? l.bpm + ' BPM' : '', l.musicKey].filter(Boolean).map(esc).join(' · ') || '—'}</div>
      <div class="price">${money(l.price)}</div>
      <button type="button" class="btn" data-add="${esc(l.id)}">License</button>
    </div>`).join('') : empty('beats');
  $('#songGrid').innerHTML = songs.length ? songs.map(l => `
    <article class="song">
      <div class="cover"><a href="#/item/${esc(l.id)}" style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: center" aria-label="${esc(l.title)}">${imgOf(l) ? `<img src="${esc(imgOf(l))}" alt="" loading="lazy" decoding="async">` : '[COVER ART]'}</a>
        <button type="button" class="play big" data-play="${esc(l.id)}" data-key="${esc(l.previewKey)}" aria-label="Play preview">${ICON.play}</button></div>
      <h3><a href="#/item/${esc(l.id)}">${esc(l.title)}</a></h3>
      <div class="row" style="display: flex; justify-content: space-between" ><span class="dim">${esc(l.artist || l.sellerName)}</span><span>${money(l.price)}</span></div>
      <button type="button" class="btn small" data-add="${esc(l.id)}">Add to cart</button>
    </article>`).join('') : empty('songs');
  view.querySelectorAll('[data-add]').forEach(b => b.onclick = () => cart.add(all.find(l => l.id === b.dataset.add)));
  syncPlayButtons();
}

// ---------- one item ----------
async function item(id) {
  view.innerHTML = wrap('<section class="block"><p class="dim">digging…</p></section>');
  const l = await api.listing(id).catch(() => null);
  if (!l || l.deleted) { view.innerHTML = wrap('<section class="block"><div class="empty">that one’s gone. <a href="#/" class="accent">back to the shop</a></div></section>'); return; }
  const owned = api.user && DIGITAL.has(l.type) ? (await api.myPurchases().catch(() => [])).some(p => p.listingId === id) : false;
  const digital = DIGITAL.has(l.type);
  view.innerHTML = wrap(`<div class="item">
    <div class="art"><div class="${digital ? 'cover' : 'ph'}" style="${digital ? '' : 'border-style: solid'}">${pic(l, digital ? '[COVER ART]' : '[NO PHOTO]')}${l.official ? '<span class="badge">OFFICIAL</span>' : ''}
      ${l.previewKey ? `<button type="button" class="play big" data-play="${esc(l.id)}" data-key="${esc(l.previewKey)}" aria-label="Play preview">${ICON.play}</button>` : ''}</div></div>
    <div class="info">
      <p class="dim" style="margin: 0">${esc({ merch: 'merch', beat: 'beat', song: 'song' }[l.type])} · ${l.type === 'beat' ? 'prod. ' : 'by '}${esc(l.type === 'song' && l.artist ? l.artist : l.sellerName)}</p>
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

// ---------- cart ----------
function cartView() {
  const items = cart.get();
  if (!items.length) { view.innerHTML = wrap('<section class="block"><div class="sechead"><h2 class="rough">Cart</h2></div><div class="empty">your cart is empty. <a href="#/" class="accent">go dig</a>.</div></section>'); return; }
  const groups = {};
  items.forEach((it, i) => { (groups[it.seller] ||= { name: it.sellerName, items: [] }).items.push({ ...it, i }); });
  view.innerHTML = wrap(`<section class="block"><div class="sechead"><div><h2 class="rough">Cart</h2><p>each seller checks out separately, so they get paid directly.</p></div></div>
    <div class="stack" style="gap: 40px">${Object.entries(groups).map(([k, g]) => `
      <div class="panel"><h3 class="hd" style="margin: 0 0 6px; font-size: 26px">from ${esc(g.name)}</h3>
        ${g.items.map(it => `<div class="rowline"><div><a href="#/item/${esc(it.id)}" class="hd">${esc(it.title)}</a>${it.size ? ` <span class="dim">(${esc(it.size)})</span>` : ''}<div class="dim" style="font-size: 17px">${esc(it.type)} · ${money(it.price)}${it.qty > 1 ? ` × ${it.qty}` : ''}</div></div>
          <button type="button" class="btn small" data-remove="${it.i}" aria-label="Remove ${esc(it.title)}">Remove</button></div>`).join('')}
        <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 14px; margin-top: 18px">
          <span class="salt" style="font-size: 24px">${money(g.items.reduce((n, it) => n + it.price * it.qty, 0))}</span>
          <button type="button" class="btn red" data-checkout="${esc(k)}">Check out with ${esc(g.name)}</button></div></div>`).join('')}</div>
    <p class="dim" style="font-size: 17px">Payments are handled by Stripe. Shipping details are asked for at checkout for merch.</p></section>`);
  view.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => { const a = cart.get(); a.splice(Number(b.dataset.remove), 1); cart.set(a); cartView(); });
  view.querySelectorAll('[data-checkout]').forEach(b => b.onclick = () => {
    if (!api.user) { openSignIn(); return; }
    busy(b, async () => {
      const mine = cart.get().filter(it => it.seller === b.dataset.checkout).map(({ id, qty, size }) => ({ id, qty, size }));
      const r = await call('checkout', { items: mine });
      sessionStorage.setItem('burrow-paying', b.dataset.checkout);
      location.href = r.url;
    });
  });
}

// ---------- library ----------
async function library() {
  if (!api.user) { view.innerHTML = needSignIn('see your library'); return; }
  const paid = new URLSearchParams(location.hash.split('?')[1] || '').get('paid');
  if (paid) {
    const seller = sessionStorage.getItem('burrow-paying');
    if (seller) { cart.set(cart.get().filter(it => it.seller !== seller)); sessionStorage.removeItem('burrow-paying'); }
  }
  view.innerHTML = wrap(`<section class="block"><div class="sechead"><div><h2 class="rough">Library</h2><p>your beats, songs and orders.</p></div></div>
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
  view.innerHTML = wrap(`<section class="block">
    <div class="sechead"><div><h2 class="rough">Sell</h2><p>list beats, songs and merch. you keep 95% of every sale.</p></div></div>
    <div class="stack" style="gap: 28px">
      <div class="panel"><form id="profileForm" style="display: flex; flex-wrap: wrap; gap: 14px; align-items: flex-end"><label style="flex: 1 1 260px">Name you sell under<input name="displayName" value="${esc(me.displayName)}" maxlength="40" required></label><button class="btn">Save name</button></form></div>
      <div class="panel" style="display: flex; flex-wrap: wrap; gap: 16px; align-items: center; justify-content: space-between">
        <div><h3 class="hd" style="margin: 0; font-size: 26px">Payouts</h3><p class="dim" style="margin: 4px 0 0">${me.payoutsReady ? 'Stripe is set up. Your listings are live.' : me.hasPayouts ? 'Finish your Stripe setup so your listings can go live.' : 'Connect Stripe to get paid. Your listings stay hidden until you do.'}</p></div>
        <div style="display: flex; gap: 10px; align-items: center"><span class="pill ${me.payoutsReady ? 'ok' : 'warn'}">${me.payoutsReady ? 'ready' : 'not set up'}</span><button type="button" class="btn ${me.payoutsReady ? '' : 'red'}" id="payBtn">${me.payoutsReady ? 'Open Stripe dashboard' : me.hasPayouts ? 'Finish Stripe setup' : 'Set up payouts'}</button></div></div>
      <div class="panel" id="shopPanel"></div>
      <div class="panel"><h3 class="hd" style="margin: 0 0 16px; font-size: 26px" id="formTitle">New listing</h3><div id="listingForm"></div></div>
      <div><h3 class="hd" style="font-size: 30px; margin: 16px 0 4px">Your listings</h3><div id="mine"><p class="dim">digging…</p></div></div>
      <div><h3 class="hd" style="font-size: 30px; margin: 16px 0 4px">Sales</h3><div id="sales"></div></div>
      ${me.isAdmin ? `<div class="panel" id="officialShopPanel"></div>
        <div class="panel"><h3 class="hd" style="margin: 0 0 6px; font-size: 26px">Admin: upcoming drops</h3><p class="dim" style="margin: 0 0 14px">These show on the <a href="#/drops" class="accent">Drops</a> page with a countdown.</p><div id="dropAdmin"></div></div>
        <div><h3 class="hd" style="font-size: 30px; margin: 16px 0 4px">Admin: official orders</h3><div id="officialSales"></div></div>` : ''}
    </div></section>`);
  $('#profileForm').onsubmit = e => { e.preventDefault(); busy(e.submitter, async () => { await call('saveProfile', { displayName: e.target.displayName.value }); await api.refreshProfile(); toast('Saved.'); }); };
  $('#payBtn').onclick = e => busy(e.currentTarget, async () => { location.href = (await call('connectOnboard')).url; });
  shopPanel(me, false);
  if (me.isAdmin) shopPanel(me, true);
  listingForm(me, null);
  loadMine(me);
  loadSales('#sales', () => api.mySales());
  if (me.isAdmin) { dropAdmin(); loadSales('#officialSales', async () => (await call('officialOrders')).orders); }
}

// ---------- Shopify connection (required: merch is imported from it, every sale is recorded in it) ----------
const ago = t => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
function shopPanel(me, official) {
  const box = $(official ? '#officialShopPanel' : '#shopPanel');
  const shop = official ? me.officialShop : me.shopify;
  const title = official ? 'Admin: The Burrow’s Shopify store' : 'Shopify store';
  if (shop) {
    box.innerHTML = `<div style="display: flex; flex-wrap: wrap; gap: 16px; align-items: center; justify-content: space-between">
      <div><h3 class="hd" style="margin: 0; font-size: 26px">${title}</h3>
        <p class="dim" style="margin: 4px 0 0">Connected: <b style="color: var(--ink)">${esc(shop.shopName)}</b> (${esc(shop.domain)})</p>
        <p class="dim" style="margin: 2px 0 0; font-size: 16px">${shop.merchCount ?? 0} merch item${shop.merchCount === 1 ? '' : 's'} imported · synced ${ago(shop.syncedAt)} · syncs every hour · every sale is created as an order in this store</p></div>
      <div style="display: flex; flex-wrap: wrap; gap: 10px; align-items: center"><span class="pill ok">connected</span>
        <button type="button" class="btn small" data-sync>Sync now</button><button type="button" class="btn small" data-disc>Disconnect</button></div></div>`;
    box.querySelector('[data-sync]').onclick = e => busy(e.currentTarget, async () => {
      const r = await call('syncShopify', { official });
      toast(`Synced ${r.synced} merch item${r.synced === 1 ? '' : 's'}${r.removed ? `, ${r.removed} removed` : ''}.`);
      await api.refreshProfile(); sell();
    });
    box.querySelector('[data-disc]').onclick = e => {
      if (!confirm(official ? 'Disconnect The Burrow’s store? Official items come down until you reconnect.' : 'Disconnect your store? Everything you sell comes down until you reconnect.')) return;
      busy(e.currentTarget, async () => { await call('disconnectShopify', { official }); toast('Disconnected.'); await api.refreshProfile(); sell(); });
    };
    return;
  }
  box.innerHTML = `<h3 class="hd" style="margin: 0; font-size: 26px">${title}</h3>
    <p class="dim" style="margin: 4px 0 12px">${official ? 'Required for official drops.' : 'Required to sell.'} Your merch is imported from Shopify automatically, beats and songs link to a Shopify product, and every sale shows up as an order in your Shopify admin. Buyers still pay here through Stripe.</p>
    <details ${official ? '' : 'open'}><summary class="hd" style="cursor: pointer; font-size: 18px">How to connect (about 5 minutes)</summary>
      <ol style="margin: 10px 0 14px; padding-left: 22px; line-height: 1.6">
        <li>In Shopify admin open <b>Settings → Apps → Develop apps</b> and press <b>Build apps in Dev Dashboard</b> (or go to <b>dev.shopify.com</b>). Press <b>Create app</b> and name it “The Burrow”.</li>
        <li>In the app’s version settings, set the App URL to <b>https://shopify.dev/apps/default-app-home</b>, add the access scopes <b>write_orders</b> and <b>read_products</b>, and <b>release</b> the version.</li>
        <li>From the app’s home, <b>install</b> it on your store and approve the permissions.</li>
        <li>Open the app’s <b>Settings</b> and copy the <b>Client ID</b> and <b>Client secret</b> into the boxes below. Your store address is the <b>myshopify.com</b> one under <b>Settings → Domains</b>.</li>
      </ol>
      <p class="dim" style="font-size: 16px; margin: 0 0 8px">Make the app from the same Shopify account that owns the store, or Shopify won’t let it connect. The secret stays on The Burrow’s server and is never shown again. To cut access, uninstall the app in Shopify.</p>
      <p class="dim" style="font-size: 16px; margin: 0 0 12px">Tag beat and song products “beat” or “song” in Shopify so they aren’t imported as merch.</p></details>
    <form class="form" data-shopform>
      <label class="full">Store address<input name="domain" placeholder="your-store.myshopify.com" autocapitalize="off" spellcheck="false" required></label>
      <label data-mode="new">Client ID<input name="clientId" autocapitalize="off" spellcheck="false" autocomplete="off"></label>
      <label data-mode="new">Client secret<input name="clientSecret" type="password" autocapitalize="off" spellcheck="false" autocomplete="off"></label>
      <label data-mode="old" class="full" hidden>Admin API access token (older apps made in Shopify admin)<input name="token" type="password" placeholder="shpat_…" autocapitalize="off" spellcheck="false" autocomplete="off"></label>
      <div class="full" style="display: flex; flex-wrap: wrap; gap: 12px; align-items: center"><button class="btn red">Connect store</button>
        <button type="button" class="linkbtn" data-switch>I have an older app with a shpat_ token</button></div></form>`;
  const sf = box.querySelector('[data-shopform]');
  let oldMode = false;
  sf.querySelector('[data-switch]').onclick = e => {
    oldMode = !oldMode;
    sf.querySelectorAll('[data-mode="new"]').forEach(x => { x.hidden = oldMode; });
    sf.querySelector('[data-mode="old"]').hidden = !oldMode;
    e.currentTarget.textContent = oldMode ? 'Use a Client ID and secret instead' : 'I have an older app with a shpat_ token';
  };
  box.querySelector('[data-shopform]').onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    busy(e.submitter, async () => {
      const r = await call('connectShopify', oldMode ? { domain: f.domain.value, token: f.token.value, official } : { domain: f.domain.value, clientId: f.clientId.value, clientSecret: f.clientSecret.value, official });
      f.reset();
      toast(`Connected ${r.shopName}. Imported ${r.synced} merch item${r.synced === 1 ? '' : 's'}.`);
      await api.refreshProfile(); sell();
    });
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
    <p class="full dim" style="margin: 0; font-size: 16px">Merch comes in from your Shopify store automatically. Beats and songs need their audio here and a matching product in Shopify, so each sale is recorded there.</p>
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
    ${me.isAdmin ? `<label class="check full"><input type="checkbox" name="official" ${l?.official ? 'checked' : ''}> Official Burrow drop (sold by the platform, no fee)</label>` : ''}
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
    box.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { listingForm(me, mine.find(x => x.id === b.dataset.edit)); $('#listingForm').scrollIntoView({ behavior: 'smooth', block: 'center' }); });
    box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      if (!confirm('Delete this listing? People who already bought it keep their downloads.')) return;
      busy(b, async () => { await call('deleteListing', { id: b.dataset.del }); toast('Deleted.'); loadMine(me); });
    });
  } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}

async function loadSales(sel, fetchFn) {
  const box = $(sel);
  try {
    const orders = await fetchFn();
    box.innerHTML = orders.length ? orders.map(o => `<div class="rowline"><div><span class="hd">${esc(o.lines.map(l => l.title + (l.size ? ` (${l.size})` : '') + (l.qty > 1 ? ' ×' + l.qty : '')).join(', '))}</span>
      <div class="dim" style="font-size: 17px">${money(o.total)}${o.fee ? ` · fee ${money(o.fee)}` : ''} · ${esc(o.buyerName || o.buyerEmail || 'a fan')}</div>
      <div style="font-size: 16px; margin-top: 2px">${o.shopify?.status === 'sent' ? `<span class="pill ok">Shopify ${esc(o.shopify.name || 'order')}</span>` : o.shopify?.status === 'failed' ? `<span class="pill warn">not in Shopify yet</span> <span class="dim">${esc(o.shopify.error)}</span> <button type="button" class="linkbtn" data-resend="${esc(o.id)}">Resend to Shopify</button>` : `<span class="pill off">sending to Shopify…</span>`}</div>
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
    const on = a.getAttribute('href') === '#/' + (parts[0] || '');
    if (on) { a.setAttribute('aria-current', 'page'); a.scrollIntoView({ block: 'nearest', inline: 'center' }); } else a.removeAttribute('aria-current');
  });
  if (a11yMoved) view.focus({ preventScroll: true });
  a11yMoved = true;
  window.scrollTo(0, 0);
  document.body.classList.toggle('on-drops', parts[0] === 'drops');
  await api.ready;
  switch (parts[0]) {
    case 'drops': {
      if (!document.querySelector('link[href="drops.css"]')) {
        const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'drops.css' });
        await new Promise(r => { l.onload = l.onerror = r; document.head.append(l); });
      }
      const { renderDrops } = await import('./drops.js');
      if (!location.hash.startsWith('#/drops')) return;
      cleanup = renderDrops(view, api); document.title = 'Upcoming drops — The Burrow'; return;
    }
    case 'item': await item(parts[1]); break;
    case 'cart': cartView(); break;
    case 'library': await library(); break;
    case 'sell': await sell(); break;
    case 'merch': case 'beats': case 'songs': case 'shows': await home(parts[0]); break;
    default: await home();
  }
  document.title = 'The Burrow — merch, beats & songs from the underground';
}
let a11yMoved = false;
window.addEventListener('hashchange', route);
route();
