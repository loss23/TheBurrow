// Rules shared by the Worker and the website: fees, listing checks, cart quotes.
// Prices are whole cents (USD).

export const PLATFORM_FEE_RATE = 0.05;   // 5% on community beats, songs and merch
export const TYPES = ['merch', 'beat', 'song'];
export const DIGITAL = new Set(['beat', 'song']);
export const MIN_PRICE = 100;            // $1.00
export const MAX_PRICE = 1_000_000;      // $10,000.00

// Official Burrow drops are sold by the platform itself, so no fee is taken.
export const feeFor = (total, official) => official ? 0 : Math.round(total * PLATFORM_FEE_RATE);

export const money = cents => '$' + (Number(cents || 0) / 100).toFixed(2);

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

// Checks and tidies a listing sent by a seller. Returns { listing } or { error }.
export function checkListing(d = {}) {
  const type = String(d.type || '');
  if (!TYPES.includes(type)) return { error: 'Pick merch, beat or song.' };
  const title = clean(d.title, 80);
  if (!title) return { error: 'Give it a title.' };
  const price = Math.round(Number(d.price));
  if (!Number.isFinite(price) || price < MIN_PRICE || price > MAX_PRICE) return { error: `Price must be between ${money(MIN_PRICE)} and ${money(MAX_PRICE)}.` };
  const out = { type, title, price, description: clean(d.description, 1000) };
  if (type === 'merch') {
    out.sizes = [...new Set((Array.isArray(d.sizes) ? d.sizes : String(d.sizes || '').split(','))
      .map(s => clean(s, 12)).filter(Boolean))].slice(0, 10);
    if (d.stock === '' || d.stock == null) out.stock = null;
    else {
      const stock = Math.floor(Number(d.stock));
      if (!Number.isFinite(stock) || stock < 0 || stock > 100000) return { error: 'Stock must be a whole number, or left empty for unlimited.' };
      out.stock = stock;
    }
  } else {
    if (type === 'beat') {
      const bpm = d.bpm === '' || d.bpm == null ? null : Math.round(Number(d.bpm));
      if (bpm != null && (!Number.isFinite(bpm) || bpm < 40 || bpm > 300)) return { error: 'BPM should be between 40 and 300.' };
      out.bpm = bpm;
      out.musicKey = clean(d.musicKey, 12);
    }
    if (type === 'song') out.artist = clean(d.artist, 60);
  }
  return { listing: out };
}

// Prices a cart against the stored listings. Every item must come from the same seller
// (one Stripe Checkout per seller). purchased = Set of listing ids the buyer already owns.
export function quote(items, listings, purchased = new Set()) {
  const lines = [];
  let seller = null;
  for (const it of Array.isArray(items) ? items.slice(0, 30) : []) {
    const l = listings[it?.id];
    if (!l || !l.active) return { error: 'Something in your cart isn’t for sale anymore. Remove it and try again.' };
    const key = l.official ? 'official' : l.sellerId;
    if (seller && seller !== key) return { error: 'Check out one seller at a time.' };
    seller = key;
    const digital = DIGITAL.has(l.type);
    if (digital && purchased.has(l.id)) return { error: `You already own “${l.title}”. It’s in your library.` };
    const qty = digital ? 1 : Math.floor(Number(it.qty) || 1);
    if (qty < 1 || qty > 20) return { error: 'Quantity must be between 1 and 20.' };
    let size = '';
    if (l.type === 'merch' && l.sizes?.length) {
      size = String(it.size || '');
      if (!l.sizes.includes(size)) return { error: `Pick a size for “${l.title}”.` };
    }
    const same = lines.find(x => x.id === l.id && x.size === size);
    if (same) { if (digital) continue; same.qty += qty; }
    else lines.push({ id: l.id, type: l.type, title: l.title, unit: l.price, qty, size });
  }
  if (!lines.length) return { error: 'Your cart is empty.' };
  // stock check after merging duplicate lines
  const want = {};
  for (const x of lines) if (x.type === 'merch') want[x.id] = (want[x.id] || 0) + x.qty;
  for (const [id, n] of Object.entries(want)) {
    const s = listings[id].stock;
    if (s != null && n > s) return { error: s ? `Only ${s} left of “${listings[id].title}”.` : `“${listings[id].title}” is sold out.` };
  }
  const first = listings[lines[0].id];
  const total = lines.reduce((n, x) => n + x.unit * x.qty, 0);
  return {
    lines, total,
    official: !!first.official,
    sellerId: first.official ? null : first.sellerId,
    sellerName: first.official ? 'The Burrow' : first.sellerName || '',
    shipping: lines.some(x => x.type === 'merch'),
    fee: feeFor(total, first.official),
  };
}

// An upcoming drop announced by an admin. dropAt is a time in ms (or a date string).
export function checkDrop(d = {}, now = Date.now()) {
  const title = clean(d.title, 80);
  if (!title) return { error: 'Give the drop a name.' };
  const at = typeof d.dropAt === 'number' ? d.dropAt : Date.parse(d.dropAt || '');
  if (!Number.isFinite(at)) return { error: 'Pick when it drops.' };
  if (at < now - 864e5) return { error: 'That date has already passed.' };
  const type = ['merch', 'beat', 'song', 'other'].includes(d.type) ? d.type : 'other';
  return { drop: { title, type, dropAt: Math.round(at), note: clean(d.note, 140) } };
}

// "3D 04H 12M 09S" until a drop, or null once it's out.
export function countdown(at, now = Date.now()) {
  let s = Math.floor((at - now) / 1000);
  if (s <= 0) return null;
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  const p = n => String(n).padStart(2, '0');
  return `${d}D ${p(h)}H ${p(m)}M ${p(s)}S`;
}

// A seller's Shopify store: the myshopify.com address plus its public Storefront access token.
// Admin tokens (shpat_ and friends) are refused: they're private and must never be shared.
export const cleanShopDomain = d => String(d || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
export function checkShopify(d = {}) {
  const domain = cleanShopDomain(d.domain), token = String(d.token || '').trim();
  if (!domain) return { error: 'Enter your store address.' };
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(domain)) return { error: 'Use your store’s myshopify.com address, like your-store.myshopify.com.' };
  if (!token) return { error: 'Enter your Storefront access token.' };
  if (/^(shpat_|shpss_|shpca_|shppa_)/.test(token)) return { error: 'That’s a private Admin token. Never share it. Use the public Storefront access token instead.' };
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(token)) return { error: 'That doesn’t look like a Storefront access token.' };
  return { shop: { domain, token } };
}
