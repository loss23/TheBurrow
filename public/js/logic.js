// Rules shared by the Worker and the website: fees, listing checks, cart quotes.
// Prices are whole cents (USD).

export const PLATFORM_FEE_RATE = 0.15;   // default: 15% on community beats, songs and merch (admin can change it)
export const TYPES = ['merch', 'beat', 'song'];
export const DIGITAL = new Set(['beat', 'song']);
export const MIN_PRICE = 100;            // $1.00
export const MAX_PRICE = 1_000_000;      // $10,000.00

// Official RichGXTH drops are sold by the platform itself, so no fee is taken.
export const feeFor = (total, official, rate = PLATFORM_FEE_RATE) => official ? 0 : Math.round(total * rate);

// ---------- money settings (admin page) ----------
// communityFee: share of each community sale the platform keeps
// ownerShareOfFee: the site owner's share of that fee (RichGXTH gets the rest of the fee)
// ownerOfficialRate: the owner's share of RichGXTH's own (official) sales
export const DEFAULT_SETTINGS = { communityFee: 0.15, ownerShareOfFee: 0.10, ownerOfficialRate: 0.10 };
export const SETTINGS_LIMITS = { communityFee: [0, 0.5], ownerShareOfFee: [0, 1], ownerOfficialRate: [0, 0.5] };

export function settingsFrom(doc = {}) {
  const out = { ...DEFAULT_SETTINGS };
  for (const [k, [lo, hi]] of Object.entries(SETTINGS_LIMITS)) {
    const v = Number(doc?.[k]);
    if (Number.isFinite(v) && v >= lo && v <= hi) out[k] = v;
  }
  return out;
}

// the admin form sends whole percentages, like { communityFeePct: 15 }
export function checkSettings(d = {}) {
  const names = { communityFee: 'The community fee', ownerShareOfFee: 'Your share of the fee', ownerOfficialRate: 'Your share of RichGXTH sales' };
  const out = {};
  for (const [k, [lo, hi]] of Object.entries(SETTINGS_LIMITS)) {
    const raw = d[k + 'Pct'];
    const pct = Number(String(raw ?? '').replace('%', '').trim());
    if (raw === '' || raw == null || !Number.isFinite(pct)) return { error: `${names[k]} needs a number.` };
    if (pct < lo * 100 || pct > hi * 100) return { error: `${names[k]} must be between ${lo * 100}% and ${hi * 100}%.` };
    out[k] = Math.round(pct * 100) / 10000; // keeps up to two decimals of a percent
  }
  return { settings: out };
}

// Who gets what from a sale, in cents. Community: the seller keeps total - fee, and the fee is split
// between the owner and RichGXTH. Official: RichGXTH keeps the sale minus the owner's share.
export function splitFor(total, official, settings = DEFAULT_SETTINGS) {
  const s = settingsFrom(settings);
  if (official) {
    const owner = Math.round(total * s.ownerOfficialRate);
    return { fee: 0, seller: 0, owner, richgxth: total - owner };
  }
  const fee = Math.round(total * s.communityFee);
  const owner = Math.round(fee * s.ownerShareOfFee);
  return { fee, seller: total - fee, owner, richgxth: fee - owner };
}

// ---------- seller applications ----------
export const SELLER_TYPES = { artist: 'Artist', producer: 'Producer', brand: 'Merch brand' };
export const POSITIONS = ['Rapper', 'Singer', 'Producer', 'DJ', 'Engineer', 'Designer', 'Photographer', 'Videographer', 'Manager'];
export const SELLER_STATUS = ['none', 'pending', 'approved', 'rejected', 'suspended'];

export function checkApplication(d = {}) {
  const name = clean(d.name, 40);
  if (name.length < 2) return { error: 'Enter the name you go by.' };
  const type = String(d.type || '');
  if (!Object.hasOwn(SELLER_TYPES, type)) return { error: 'Pick what you are: artist, producer or merch brand.' };
  const position = clean(d.position, 40);
  if (!position) return { error: 'Enter your position, like Rapper or Producer.' };
  const withWho = clean(d.with, 60) || 'Independent';
  const links = [];
  for (const raw of (Array.isArray(d.links) ? d.links : String(d.links || '').split(/[\s,]+/)).slice(0, 6)) {
    const t = String(raw || '').trim();
    if (!t) continue;
    let u;
    try { u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`); } catch { return { error: `“${t.slice(0, 40)}” isn’t a link.` }; }
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return { error: `“${t.slice(0, 40)}” isn’t a link.` };
    if (u.href.length > 200) return { error: 'One of your links is too long.' };
    if (!links.includes(u.href)) links.push(u.href);
  }
  if (!links.length) return { error: 'Add at least one link to your music, socials or store, so we can see your work.' };
  if (links.length > 3) return { error: 'Add up to 3 links.' };
  const about = clean(d.about, 600);
  if (d.rights !== true) return { error: 'Confirm that you own or have the rights to everything you’ll sell.' };
  return { application: { name, type, position, with: withWho, links, about } };
}

// what a seller can change about their role from the admin page
export function checkRole(d = {}) {
  const out = {};
  if (d.type !== undefined) { if (!Object.hasOwn(SELLER_TYPES, d.type)) return { error: 'Pick artist, producer or merch brand.' }; out.type = d.type; }
  if (d.position !== undefined) { const p = clean(d.position, 40); if (!p) return { error: 'Enter a position.' }; out.position = p; }
  if (d.with !== undefined) out.with = clean(d.with, 60) || 'Independent';
  return { role: out };
}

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
// Single-cart checkout: the cart is split into one order per seller (official RichGXTH items are
// their own group), each quoted on its own, and paid for in one go.
export function quoteCart(items, listings, purchased = new Set(), settings = DEFAULT_SETTINGS) {
  const byKey = new Map();
  for (const it of Array.isArray(items) ? items.slice(0, 30) : []) {
    const l = listings[it?.id];
    if (!l || !l.active) return { error: 'Something in your cart isn’t for sale anymore. Remove it and try again.' };
    const key = l.official ? 'official' : l.sellerId;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(it);
  }
  if (!byKey.size) return { error: 'Your cart is empty.' };
  if (byKey.size > 10) return { error: 'That’s a lot of sellers in one cart. Check out up to 10 at a time.' };
  const groups = [];
  for (const its of byKey.values()) {
    const q = quote(its, listings, purchased, settings);
    if (q.error) return q;
    groups.push(q);
  }
  return { groups, total: groups.reduce((n, g) => n + g.total, 0), shipping: groups.some(g => g.shipping) };
}

// The transfers one paid cart order owes: the seller's share (community items) and the owner's cut.
export function transferPlan(order, ownerUid) {
  const sp = order.split || {};
  const out = {};
  if (!order.official && sp.seller > 0) out.seller = { uid: order.sellerId, amount: sp.seller, status: 'planned' };
  if (sp.owner > 0) out.owner = { uid: ownerUid || null, amount: sp.owner, status: 'planned' };
  return out;
}

export function quote(items, listings, purchased = new Set(), settings = DEFAULT_SETTINGS) {
  const lines = [];
  let seller = null;
  for (const it of Array.isArray(items) ? items.slice(0, 30) : []) {
    const l = listings[it?.id];
    if (!l || !l.active) return { error: 'Something in your cart isn’t for sale anymore. Remove it and try again.' };
    const key = l.official ? 'official' : l.sellerId;
    if (seller && seller !== key) return { error: 'Check out one seller at a time.' };
    seller = key;
    if (l.type === 'bundle') {
      const b = bundleLine(l, it, listings, purchased, key);
      if (b.error) return b;
      const same = lines.find(x => x.id === l.id && x.size === b.line.size);
      if (same) { if (b.line.parts.some(p => DIGITAL.has(p.type))) continue; same.qty += b.line.qty; }
      else lines.push(b.line);
      continue;
    }
    const digital = DIGITAL.has(l.type);
    if (digital && purchased.has(l.id)) return { error: `You already own “${l.title}”. It’s in your library.` };
    const qty = digital ? 1 : Math.floor(Number(it.qty) || 1);
    if (qty < 1 || qty > 20) return { error: 'Quantity must be between 1 and 20.' };
    let size = '';
    if (l.type === 'merch' && l.sizes?.length) {
      size = String(it.size || '');
      if (!l.sizes.includes(size)) return { error: `Pick a size for “${l.title}”.` };
    }
    if (l.unavailable?.includes(size)) return { error: `“${l.title}”${size ? ` in ${size}` : ''} is sold out.` };
    const unit = l.prices?.[size] ?? l.price;
    const same = lines.find(x => x.id === l.id && x.size === size);
    if (same) { if (digital) continue; same.qty += qty; }
    else lines.push({ id: l.id, type: l.type, title: l.title, unit, qty, size });
  }
  if (!lines.length) return { error: 'Your cart is empty.' };
  const flat = flatLines(lines);
  // a beat or song can only be bought once, even when it's also inside a bundle
  const seen = new Set();
  for (const x of flat) {
    if (!DIGITAL.has(x.type)) continue;
    if (seen.has(x.id)) return { error: `“${x.title}” is in your cart twice (once in a bundle). Remove one.` };
    seen.add(x.id);
  }
  // stock check after merging duplicate lines (items inside bundles count too)
  const want = {};
  for (const x of flat) if (x.type === 'merch') want[x.id] = (want[x.id] || 0) + x.qty;
  for (const [id, n] of Object.entries(want)) {
    const s = listings[id].stock;
    if (s != null && n > s) return { error: s ? `Only ${s} left of “${listings[id].title}”.` : `“${listings[id].title}” is sold out.` };
  }
  const first = listings[lines[0].id];
  const total = lines.reduce((n, x) => n + x.unit * x.qty, 0);
  const shipping = flat.some(x => x.type === 'merch');
  return {
    lines, total,
    official: !!first.official,
    sellerId: first.official ? null : first.sellerId,
    sellerName: first.official ? 'RichGXTH' : first.sellerName || '',
    shipping,
    ...(() => { const sp = splitFor(total, !!first.official, settings); return { fee: sp.fee, split: sp }; })(),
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

// An upcoming show, added by an admin: a name, when, where, and a link of their choosing for tickets
// or info (any http/https address).
export function cleanUrl(u) {
  const t = String(u ?? '').trim();
  if (!t) return '';
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) return null;
    return url.href.slice(0, 500);
  } catch { return null; }
}
export function checkShow(d = {}, now = Date.now()) {
  const title = clean(d.title, 80);
  if (!title) return { error: 'Give the show a name.' };
  const at = typeof d.at === 'number' ? d.at : Date.parse(d.at || '');
  if (!Number.isFinite(at)) return { error: 'Pick the date and time of the show.' };
  if (at < now - 864e5) return { error: 'That date has already passed.' };
  const url = cleanUrl(d.url);
  if (url === null) return { error: 'That link doesn’t look right. Paste the full web address, like https://tickets.example.com/show.' };
  return { show: { title, at: Math.round(at), venue: clean(d.venue, 80), city: clean(d.city, 60), url, linkLabel: clean(d.linkLabel, 24) || 'Tickets', note: clean(d.note, 140) } };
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

// A seller's Shopify store: the myshopify.com address plus the Admin API access token of a custom app
// they made in their Shopify admin (scopes: write_orders, read_products). The token can change the
// store, so it only ever lives on the server and is never sent back to a browser.
export const SHOPIFY_SCOPES = ['write_orders', 'read_products'];
export const cleanShopDomain = d => String(d || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
export function checkShopify(d = {}) {
  const domain = cleanShopDomain(d.domain);
  if (!domain) return { error: 'Enter your store address.' };
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(domain) || /(^|\.)(localhost|local|internal)$/.test(domain)) return { error: 'That doesn’t look like a store address. Try something like your-store.myshopify.com or yourbrand.com.' };
  const token = String(d.token || '').trim();
  const wantsApi = !!(token || d.clientId || d.clientSecret);
  // the simple setup: just the store address (products are read from the public storefront)
  if (!wantsApi) return { shop: { domain } };
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(domain)) return { error: 'Automatic Shopify orders need your store’s myshopify.com address, like your-store.myshopify.com.' };
  if (token) {
    // older apps made in the Shopify admin before 2026 show a permanent shpat_ token
    if (!/^shp(at|ca)_[A-Za-z0-9]{16,80}$/.test(token)) return { error: 'That isn’t an Admin API access token (it starts with shpat_). Apps made in Shopify’s Dev Dashboard use a Client ID and secret instead.' };
    return { shop: { domain, token } };
  }
  // apps made in Shopify's Dev Dashboard: Client ID + Client secret (exchanged for 24-hour tokens on the server)
  const clientId = String(d.clientId || '').trim(), clientSecret = String(d.clientSecret || '').trim();
  if (!clientId) return { error: 'Enter your app’s Client ID.' };
  if (!clientSecret) return { error: 'Enter your app’s Client secret.' };
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(clientId)) return { error: 'That doesn’t look like a Client ID. Copy it from your app’s Settings in the Dev Dashboard.' };
  if (!/^[A-Za-z0-9_-]{16,160}$/.test(clientSecret)) return { error: 'That doesn’t look like a Client secret. Copy it from your app’s Settings in the Dev Dashboard.' };
  if (clientId === clientSecret) return { error: 'The Client ID and Client secret are two different values.' };
  return { shop: { domain, clientId, clientSecret } };
}

// Which Shopify variant each size of a listing sells (so Shopify's inventory goes down). '' = no size.
export function checkVariantMap(m) {
  if (m == null || m === '') return null;
  if (typeof m !== 'object' || Array.isArray(m)) return { error: 'Shopify product link is invalid.' };
  const out = {};
  for (const [size, gid] of Object.entries(m).slice(0, 20)) {
    if (!gid) continue;
    if (!/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(String(gid))) return { error: 'Shopify product link is invalid.' };
    out[String(size).slice(0, 12)] = String(gid);
  }
  return Object.keys(out).length ? out : null;
}

// Stripe address + RichGXTH order -> Shopify orderCreate input.
export function shopifyOrderInput(order, variantFor) {
  order = { ...order, lines: flatLines(order.lines) };
  const usd = n => ({ shopMoney: { amount: (n / 100).toFixed(2), currencyCode: 'USD' } });
  const [firstName, ...rest] = String(order.shipping?.name || order.buyerName || '').trim().split(/\s+/);
  const a = order.shipping?.address || {};
  const input = {
    lineItems: order.lines.map(l => {
      const variantId = variantFor(l);
      const base = { quantity: l.qty, priceSet: usd(l.unit), requiresShipping: l.type === 'merch', taxable: false };
      return variantId ? { ...base, variantId } : { ...base, title: l.size ? `${l.title} (${l.size})` : l.title };
    }),
    financialStatus: 'PAID',
    transactions: [{ kind: 'SALE', status: 'SUCCESS', gateway: 'RichGXTH (Stripe)', amountSet: usd(order.total) }],
    currency: 'USD',
    email: order.buyerEmail || undefined,
    tags: ['RichGXTH'],
    sourceName: 'RichGXTH',
    sourceIdentifier: order.id,
    note: `Sold on RichGXTH (order ${order.id}). Paid by card through Stripe; payout comes from Stripe, not Shopify Payments.`,
  };
  if (order.needsShipping && order.shipping) {
    input.shippingAddress = {
      firstName: firstName || undefined, lastName: rest.join(' ') || undefined,
      address1: a.line1 || undefined, address2: a.line2 || undefined, city: a.city || undefined,
      provinceCode: a.state || undefined, zip: a.postal_code || undefined, countryCode: a.country || undefined,
    };
  }
  return input;
}

// A Shopify product (Admin API shape) -> the fields of a RichGXTH merch listing.
export const DIGITAL_TAGS = ['beat', 'song'];
export function digitalKind(p) {
  const tags = (p.tags || []).map(t => String(t).toLowerCase());
  const kind = String(p.productType || '').toLowerCase();
  return DIGITAL_TAGS.find(t => tags.includes(t) || kind === t) || null;
}
export function merchFromProduct(p) {
  const cents = v => Math.round(Number(v) * 100);
  const variants = (p.variants?.nodes || []).filter(v => cents(v.price) >= MIN_PRICE).slice(0, 10);
  if (!variants.length) return null;
  const single = variants.length === 1 && /^default title$/i.test(variants[0].title);
  const sizeOf = v => single ? '' : String(v.title).slice(0, 12);
  const prices = {}, shopifyVariants = {}, unavailable = [];
  for (const v of variants) {
    const k = sizeOf(v);
    prices[k] = cents(v.price);
    shopifyVariants[k] = v.id;
    if (!v.availableForSale) unavailable.push(k);
  }
  return {
    type: 'merch',
    title: String(p.title || '').slice(0, 80) || 'Untitled',
    description: String(p.description || '').replace(/\s+/g, ' ').trim().slice(0, 1000),
    price: Math.min(...Object.values(prices)),
    sizes: single ? [] : variants.map(sizeOf),
    prices, shopifyVariants, unavailable,
    stock: unavailable.length === variants.length ? 0 : null,
    imageUrl: p.featuredMedia?.preview?.image?.url || null,
    shopifyProductId: p.id,
    source: 'shopify',
  };
}

// a product from a storefront's public /products.json, in the same shape as the Admin API's
export function productFromStorefront(p = {}) {
  const tags = Array.isArray(p.tags) ? p.tags : String(p.tags || '').split(',');
  return {
    id: `gid://shopify/Product/${p.id}`,
    handle: p.handle || '',
    title: p.title || '',
    description: String(p.body_html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, '’').replace(/&quot;/g, '"'),
    productType: p.product_type || '',
    tags: tags.map(t => String(t).trim()).filter(Boolean),
    isGiftCard: /gift ?card/i.test(p.product_type || ''),
    featuredMedia: { preview: { image: { url: p.images?.[0]?.src || p.image?.src || null } } },
    variants: { nodes: (p.variants || []).map(v => ({ id: `gid://shopify/ProductVariant/${v.id}`, title: v.title || 'Default Title', price: String(v.price), availableForSale: v.available !== false })) },
  };
}

// ---------- artist and fan profiles (MySpace-style) ----------
export const RESERVED_HANDLES = new Set(['admin', 'api', 'sell', 'merch', 'beats', 'songs', 'drops', 'shows', 'cart', 'library', 'item', 'profile',
  'community', 'roster', 'richgxth', 'rich', 'gxth', 'official', 'support', 'help', 'settings', 'me', 'login', 'signin', 'stripe', 'shopify', 'null', 'undefined']);
export const FONTS = { hand: 'Hand-drawn', marker: 'Marker', type: 'Typewriter', gothic: 'Gothic', clean: 'Clean' };
export const PATTERNS = { graffiti: 'Graffiti', plain: 'Plain', checker: 'Checkerboard', stars: 'Stars', drips: 'Blood drips', grid: 'Grid paper' };
export const THEME_PRESETS = {
  grave: { bg: '#0b0707', panel: '#160c0d', accent: '#e0242f', text: '#e9e1d6', font: 'hand', pattern: 'graffiti' },
  emo: { bg: '#050505', panel: '#111111', accent: '#ff2a8a', text: '#f2f2f2', font: 'marker', pattern: 'checker' },
  y2k: { bg: '#0c0a1f', panel: '#18143a', accent: '#7cf2ff', text: '#f0ecff', font: 'clean', pattern: 'stars' },
  bloodmoon: { bg: '#1a0204', panel: '#2a0508', accent: '#ff4b2b', text: '#ffe7dc', font: 'gothic', pattern: 'drips' },
  notebook: { bg: '#ece6d6', panel: '#f8f4ea', accent: '#b3121c', text: '#1b1414', font: 'type', pattern: 'grid' },
};
export const DEFAULT_THEME = THEME_PRESETS.grave;
const HEX = /^#[0-9a-f]{6}$/;

export function cleanHandle(v) { return String(v || '').trim().toLowerCase().replace(/^@/, ''); }
export function checkHandle(v) {
  const h = cleanHandle(v);
  if (!h) return { error: 'Pick a handle for your profile link.' };
  if (h.length < 3 || h.length > 24) return { error: 'Handles are 3 to 24 characters.' };
  if (!/^[a-z0-9_.]+$/.test(h)) return { error: 'Handles can use letters, numbers, dots and underscores.' };
  if (/^[._]|[._]$|\.\./.test(h)) return { error: 'Handles can’t start or end with a dot or underscore.' };
  if (RESERVED_HANDLES.has(h)) return { error: `@${h} is taken.` };
  return { handle: h };
}

function parseLinks(raw, max) {
  const links = [];
  for (const r of (Array.isArray(raw) ? raw : String(raw || '').split(/[\s,]+/)).slice(0, max * 2)) {
    const t = String(r || '').trim();
    if (!t) continue;
    let u;
    try { u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`); } catch { return { error: `“${t.slice(0, 40)}” isn’t a link.` }; }
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return { error: `“${t.slice(0, 40)}” isn’t a link.` };
    if (u.href.length > 200) return { error: 'One of your links is too long.' };
    if (!links.includes(u.href)) links.push(u.href);
  }
  if (links.length > max) return { error: `Add up to ${max} links.` };
  return { links };
}

export function checkTheme(t = {}) {
  const out = { ...DEFAULT_THEME };
  for (const k of ['bg', 'panel', 'accent', 'text']) {
    if (t[k] === undefined) continue;
    const v = String(t[k]).toLowerCase();
    if (!HEX.test(v)) return { error: 'Colors must be picked from the color picker.' };
    out[k] = v;
  }
  if (t.font !== undefined) { if (!Object.hasOwn(FONTS, t.font)) return { error: 'Pick one of the fonts.' }; out.font = t.font; }
  if (t.pattern !== undefined) { if (!Object.hasOwn(PATTERNS, t.pattern)) return { error: 'Pick one of the backgrounds.' }; out.pattern = t.pattern; }
  return { theme: out };
}

export function checkProfile(d = {}) {
  const h = checkHandle(d.handle);
  if (h.error) return h;
  const name = clean(d.name, 40);
  if (!name) return { error: 'Enter your name.' };
  const headline = clean(d.headline, 80);
  const mood = clean(d.mood, 30);
  const bio = String(d.bio || '').replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1000);
  const l = parseLinks(d.links, 5);
  if (l.error) return l;
  const th = checkTheme(d.theme || {});
  if (th.error) return th;
  const top8 = [];
  for (const raw of (Array.isArray(d.top8) ? d.top8 : String(d.top8 || '').split(/[\s,]+/))) {
    const x = cleanHandle(raw);
    if (!x) continue;
    if (!/^[a-z0-9_.]{3,24}$/.test(x)) return { error: `@${x.slice(0, 24)} isn’t a handle.` };
    if (x === h.handle) continue;
    if (!top8.includes(x)) top8.push(x);
  }
  if (top8.length > 8) return { error: 'Your Top 8 can only have 8 people.' };
  const songId = d.songId ? String(d.songId).slice(0, 64) : null;
  return { profile: { handle: h.handle, name, headline, mood, bio, links: l.links, theme: th.theme, top8, songId, commentsOn: d.commentsOn !== false } };
}

export function checkComment(text) {
  const t = String(text || '').replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!t) return { error: 'Write something first.' };
  if (t.length > 500) return { error: 'Comments can be up to 500 characters.' };
  return { text: t };
}

// avatar and banner are small JPEG/PNG/WebP data URLs (the browser shrinks them first)
export const PROFILE_IMAGE_MAX = { avatar: 120_000, banner: 400_000 };
export function checkProfileImage(kind, dataUrl) {
  if (!Object.hasOwn(PROFILE_IMAGE_MAX, kind)) return { error: 'Unknown picture.' };
  const v = String(dataUrl || '');
  if (!v) return { image: null };
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(v)) return { error: 'That picture didn’t come through. Try a JPG or PNG.' };
  if (v.length > PROFILE_IMAGE_MAX[kind]) return { error: 'That picture is too big. Try a smaller one.' };
  return { image: v };
}

// ---------- sales stats ----------
export const dayKey = ms => new Date(ms).toISOString().slice(0, 10);
export const toMs = v => v == null ? 0 : typeof v === 'number' ? v : v.ms ?? v.toMillis?.() ?? (v instanceof Date ? v.getTime() : (Date.parse(v) || 0));
const SOLD = new Set(['paid', 'shipped', 'fulfilled', 'delivered']);
// orders: the seller's orders; hits: [{ day, views, plays }]. Returns daily series for the last `days` days.
export function salesStats(orders, hits = [], { now = Date.now(), days = 30 } = {}) {
  const end = Date.parse(dayKey(now));
  const series = [];
  for (let i = days - 1; i >= 0; i--) series.push({ day: dayKey(end - i * 864e5), revenue: 0, units: 0, orders: 0, views: 0, plays: 0 });
  const at = Object.fromEntries(series.map((x, i) => [x.day, i]));
  const best = {};
  const all = { revenue: 0, units: 0, orders: 0 };
  for (const o of orders) {
    if (!SOLD.has(o.status)) continue;
    const t = toMs(o.paidAt) || toMs(o.createdAt);
    const net = o.split?.seller ?? ((o.total || 0) - (o.fee || 0));
    const units = (o.lines || []).reduce((n, l) => n + (l.qty || 1), 0);
    all.revenue += net; all.units += units; all.orders++;
    const i = at[dayKey(t)];
    if (i !== undefined) { series[i].revenue += net; series[i].units += units; series[i].orders++; }
    for (const l of o.lines || []) {
      const b = best[l.id] ||= { id: l.id, title: l.title, type: l.type, units: 0, revenue: 0 };
      b.units += l.qty || 1;
      b.revenue += (l.price || 0) * (l.qty || 1);
    }
  }
  for (const h of hits) { const i = at[h.day]; if (i !== undefined) { series[i].views += h.views || 0; series[i].plays += h.plays || 0; } }
  const sum = k => series.reduce((n, x) => n + x[k], 0);
  const period = { revenue: sum('revenue'), units: sum('units'), orders: sum('orders'), views: sum('views'), plays: sum('plays') };
  period.conversion = period.views ? period.orders / period.views : null;
  return { days, series, period, allTime: all, best: Object.values(best).sort((a, b) => b.units - a.units || b.revenue - a.revenue).slice(0, 5) };
}

// ---------- home page: Artist of the Month, trending ----------
// months follow Chicago time, where RichGXTH is run from
const MONTH_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit' });
export const monthKey = ms => MONTH_FMT.format(new Date(ms)).slice(0, 7);
export function prevMonth(key) { const [y, m] = key.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; }
export function monthName(key) { const [y, m] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1, 15)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }); }

const soldOrders = orders => orders.filter(o => SOLD.has(o.status) && (toMs(o.paidAt) || toMs(o.createdAt)));
// most items sold by a community artist in a month (ties: more orders, then whoever got there first)
export function leaderboard(orders, month) {
  const by = {};
  for (const o of soldOrders(orders)) {
    if (o.official || !o.sellerId) continue;
    const t = toMs(o.paidAt) || toMs(o.createdAt);
    if (monthKey(t) !== month) continue;
    const r = by[o.sellerId] ||= { uid: o.sellerId, units: 0, orders: 0, first: t };
    r.units += (o.lines || []).reduce((n, l) => n + (l.qty || 1), 0);
    r.orders++;
    r.first = Math.min(r.first, t);
  }
  return Object.values(by).sort((a, b) => b.units - a.units || b.orders - a.orders || a.first - b.first);
}
// most units sold per item in the last `days` days
export function trending(orders, now, days = 7) {
  const since = now - days * 864e5, by = {};
  for (const o of soldOrders(orders)) {
    if ((toMs(o.paidAt) || toMs(o.createdAt)) < since) continue;
    for (const l of o.lines || []) (by[l.id] ||= { id: l.id, units: 0 }).units += l.qty || 1;
  }
  return Object.values(by).sort((a, b) => b.units - a.units);
}

// ---------- bundles: a seller's own items at one price ----------
// cart lines with bundles opened up into the items inside them (qty multiplied, each part's share of the price as unit)
export const flatLines = lines => lines.flatMap(l => l.parts ? l.parts.map(p => ({ ...p, qty: (p.qty || 1) * l.qty })) : [l]);

// splits a bundle price across its items in proportion to their regular prices (cents add up exactly)
export function allocate(price, regulars) {
  const sum = regulars.reduce((n, r) => n + r, 0) || 1;
  const out = regulars.map(r => Math.floor(price * r / sum));
  let left = price - out.reduce((n, x) => n + x, 0);
  for (let i = 0; left > 0; i = (i + 1) % out.length, left--) out[i]++;
  return out;
}

function bundleLine(l, it, listings, purchased, key) {
  const parts = [];
  for (const pid of l.items || []) {
    const p = listings[pid];
    if (!p || !p.active || p.type === 'bundle' || (p.official ? 'official' : p.sellerId) !== key) return { error: `Something in “${l.title}” isn’t for sale anymore. Remove it and try again.` };
    if (DIGITAL.has(p.type) && purchased.has(p.id)) return { error: `You already own “${p.title}”, which is in “${l.title}”.` };
    let size = '';
    if (p.type === 'merch' && p.sizes?.length) {
      size = String(it.sizes?.[pid] || '');
      if (!p.sizes.includes(size)) return { error: `Pick a size for “${p.title}” in “${l.title}”.` };
    }
    if (p.unavailable?.includes(size)) return { error: `“${p.title}”${size ? ` in ${size}` : ''} is sold out, so “${l.title}” can’t be bought right now.` };
    parts.push({ id: p.id, type: p.type, title: p.title, size, regular: p.prices?.[size] ?? p.price, qty: 1 });
  }
  if (parts.length < 2) return { error: `Something in “${l.title}” isn’t for sale anymore. Remove it and try again.` };
  const units = allocate(l.price, parts.map(p => p.regular));
  parts.forEach((p, i) => { p.unit = units[i]; });
  // bundles with a beat or song in them are one per order (you can only own a beat once)
  const merch = parts.some(p => p.type === 'merch') && !parts.some(p => DIGITAL.has(p.type));
  const qty = merch ? Math.floor(Number(it.qty) || 1) : 1;
  if (qty < 1 || qty > 20) return { error: 'Quantity must be between 1 and 20.' };
  const size = parts.filter(p => p.size).map(p => `${p.title} ${p.size}`).join(', ');
  return { line: { id: l.id, type: 'bundle', title: l.title, unit: l.price, qty, size, parts } };
}

// owner: 'official' or the seller's uid; comps: { id: listing }
export function checkBundle(d = {}, comps = {}, owner) {
  const title = clean(d.title, 80);
  if (!title) return { error: 'Give the bundle a name.' };
  const price = Math.round(Number(d.price));
  if (!Number.isFinite(price) || price < MIN_PRICE || price > MAX_PRICE) return { error: `Price must be between ${money(MIN_PRICE)} and ${money(MAX_PRICE)}.` };
  const ids = [...new Set((Array.isArray(d.items) ? d.items : []).map(String))];
  if (ids.length < 2) return { error: 'Pick at least 2 items for the bundle.' };
  if (ids.length > 8) return { error: 'A bundle can have up to 8 items.' };
  const parts = [];
  for (const id of ids) {
    const p = comps[id];
    if (!p || p.deleted) return { error: 'One of those items doesn’t exist anymore.' };
    if ((p.official ? 'official' : p.sellerId) !== owner) return { error: 'A bundle can only have your own items.' };
    if (p.type === 'bundle') return { error: 'A bundle can’t have another bundle in it.' };
    const regular = p.type === 'merch' && p.prices ? Math.min(...Object.values(p.prices)) : p.price;
    parts.push({ id, type: p.type, title: p.title, imageUrl: p.imageUrl || null, imageKey: p.imageKey || null, previewKey: p.previewKey || null, sizes: p.sizes || [], price: regular });
  }
  const worth = parts.reduce((n, p) => n + p.price, 0);
  if (price >= worth) return { error: `A bundle has to cost less than buying the items on their own (${money(worth)}).` };
  return { bundle: { type: 'bundle', title, price, description: clean(d.description, 1000), items: ids, parts, worth } };
}
