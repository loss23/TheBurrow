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
  if (!SELLER_TYPES[type]) return { error: 'Pick what you are: artist, producer or merch brand.' };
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
  if (d.type !== undefined) { if (!SELLER_TYPES[d.type]) return { error: 'Pick artist, producer or merch brand.' }; out.type = d.type; }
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
export function quote(items, listings, purchased = new Set(), settings = DEFAULT_SETTINGS) {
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
    if (l.unavailable?.includes(size)) return { error: `“${l.title}”${size ? ` in ${size}` : ''} is sold out.` };
    const unit = l.prices?.[size] ?? l.price;
    const same = lines.find(x => x.id === l.id && x.size === size);
    if (same) { if (digital) continue; same.qty += qty; }
    else lines.push({ id: l.id, type: l.type, title: l.title, unit, qty, size });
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
    sellerName: first.official ? 'RichGXTH' : first.sellerName || '',
    shipping: lines.some(x => x.type === 'merch'),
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
