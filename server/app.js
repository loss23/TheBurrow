// RichGXTH's API for Cloudflare Workers (worker.js is the entry point).
//   POST /api/<action>          JSON body, header "Authorization: Bearer <Firebase ID token>"
//   POST /api/upload?kind=...   raw file body (image | preview | file), same sign-in header
//   GET  /api/shows             upcoming shows, with their ticket links
//   GET  /media/pub/...         public pictures and audio previews (from R2)
//   GET  /dl/<listingId>?...    a buyer's download, through a short-lived signed link
//   POST /stripe-webhook        Stripe events
// Settings (wrangler.toml [vars] + `wrangler secret put`):
//   FIREBASE_PROJECT_ID, APP_URL, ALLOWED_ORIGINS, ADMIN_EMAILS
//   FIREBASE_SERVICE_ACCOUNT, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, DOWNLOAD_SECRET (secrets)
//   RICHGXTH_STRIPE_SECRET_KEY, RICHGXTH_STRIPE_WEBHOOK_SECRET (secrets, optional): RichGXTH's own Stripe
//     account, for single-cart checkout; its webhook goes to POST /stripe-webhook/cart
//   MEDIA (R2 bucket binding)
import { makeHandlers } from './handlers.js';
import { makeFirestore, FieldValue } from './lib/firestore-rest.js';
import { makeServiceAccountAuth, makeIdTokenVerifier } from './lib/google-auth.js';
import { makeStripe, verifyWebhook } from './lib/stripe-lite.js';

const ACTIONS = {
  me: (h, u) => h.me(u),
  saveBundle: (h, u, d) => h.saveBundle(u, d),
  adminEarnings: (h, u) => h.adminEarnings(u),
  saveShow: (h, u, d) => h.saveShow(u, d),
  deleteShow: (h, u, d) => h.deleteShow(u, d),
  setCheckoutMode: (h, u, d) => h.setCheckoutMode(u, d),
  setOwnerPayout: (h, u) => h.setOwnerPayout(u),
  retryTransfers: (h, u, d) => h.retryTransfers(u, d),
  adminHome: (h, u) => h.adminHome(u),
  setArtistOfMonth: (h, u, d) => h.setArtistOfMonth(u, d),
  setRoster: (h, u, d) => h.setRoster(u, d),
  myProfile: (h, u) => h.myProfile(u),
  saveMyProfile: (h, u, d) => h.saveMyProfile(u, d),
  saveProfileImage: (h, u, d) => h.saveProfileImage(u, d),
  postComment: (h, u, d) => h.postComment(u, d),
  deleteComment: (h, u, d) => h.deleteComment(u, d),
  myStats: (h, u, d) => h.myStats(u, d),
  applySeller: (h, u, d) => h.applySeller(u, d),
  sellerApplications: (h, u, d) => h.sellerApplications(u, d),
  reviewSeller: (h, u, d) => h.reviewSeller(u, d),
  saveSettings: (h, u, d) => h.saveSettings(u, d),
  saveProfile: (h, u, d) => h.saveProfile(u, d),
  connectOnboard: (h, u) => h.connectOnboard(u),
  payoutStatus: (h, u) => h.payoutStatus(u),
  saveListing: (h, u, d) => h.saveListing(u, d),
  saveDrop: (h, u, d) => h.saveDrop(u, d),
  connectShopify: (h, u, d) => h.connectShopify(u, d),
  disconnectShopify: (h, u, d) => h.disconnectShopify(u, d),
  syncShopify: (h, u, d) => h.syncShopify(u, d),
  shopifyProducts: (h, u, d) => h.shopifyProducts(u, d),
  resendToShopify: (h, u, d) => h.resendToShopify(u, d),
  setListed: (h, u, d) => h.setListed(u, d),
  deleteDrop: (h, u, d) => h.deleteDrop(u, d),
  deleteListing: (h, u, d) => h.deleteListing(u, d),
  checkout: (h, u, d) => h.checkout(u, d),
  markShipped: (h, u, d) => h.markShipped(u, d),
  officialOrders: (h, u) => h.officialOrders(u),
  downloadLink: (h, u, d) => h.downloadLink(u, d),
};

const STATUS = { 'invalid-argument': 400, 'failed-precondition': 409, 'not-found': 404, 'permission-denied': 403, unauthenticated: 401, 'resource-exhausted': 429 };

export const UPLOADS = {
  image: { max: 8e6, prefix: 'pub', types: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' } },
  preview: { max: 20e6, prefix: 'pub', types: { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav' } },
  file: { max: 95e6, prefix: 'priv', types: { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/flac': 'flac', 'audio/x-flac': 'flac', 'application/zip': 'zip', 'application/x-zip-compressed': 'zip' } },
};

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
function makeSigner(secret) {
  let keyP;
  return async text => {
    if (!secret) throw Object.assign(new Error('Downloads aren’t set up on the server yet (DOWNLOAD_SECRET).'), { code: 'failed-precondition' });
    keyP ||= crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return hex(await crypto.subtle.sign('HMAC', await keyP, new TextEncoder().encode(text))).slice(0, 40);
  };
}

let cached = null;
export function setup(env, deps = {}) {
  const key = [env.FIREBASE_PROJECT_ID, env.APP_URL, env.STRIPE_SECRET_KEY?.slice(-6), env.RICHGXTH_STRIPE_SECRET_KEY?.slice(-6), env.ADMIN_EMAILS, env.DOWNLOAD_SECRET?.slice(-6), !!env.MEDIA].join('|');
  if (cached?.key === key && !deps.fetch) return cached;
  const f = deps.fetch || fetch;
  const getToken = makeServiceAccountAuth(env.FIREBASE_SERVICE_ACCOUNT, { fetch: f });
  const db = makeFirestore({ projectId: env.FIREBASE_PROJECT_ID, getToken, fetch: f });
  const stripe = makeStripe(env.STRIPE_SECRET_KEY, { fetch: f, apiBase: deps.stripeBase });
  const media = env.MEDIA ? { head: k => env.MEDIA.head(k) } : null;
  const cartStripe = env.RICHGXTH_STRIPE_SECRET_KEY ? makeStripe(env.RICHGXTH_STRIPE_SECRET_KEY, { fetch: f, apiBase: deps.cartStripeBase || deps.stripeBase }) : null;
  const handlers = makeHandlers({ db, stripe, cartStripe, FieldValue, appUrl: String(env.APP_URL || '').replace(/\/$/, ''), adminEmails: env.ADMIN_EMAILS || '', now: deps.now, media, sign: makeSigner(env.DOWNLOAD_SECRET), fetch: f });
  const verify = makeIdTokenVerifier(env.FIREBASE_PROJECT_ID, { fetch: f, now: deps.now, jwksUrl: deps.jwksUrl });
  cached = { key, handlers, verify, db, stripe };
  return cached;
}

function corsHeaders(req, env) {
  const origin = req.headers.get('Origin') || '';
  const allowed = [env.APP_URL, ...(env.ALLOWED_ORIGINS || '').split(',')].map(s => { try { return new URL(s.trim()).origin; } catch { return null; } }).filter(Boolean);
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return {
    'Access-Control-Allow-Origin': allowed.includes(origin) || local ? origin : allowed[0] || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
const json = (body, status, headers) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const randomId = () => hex(crypto.getRandomValues(new Uint8Array(12)));

// Serves an R2 object, with Range support so audio can seek.
async function serveObject(env, key, req, extra = {}) {
  const range = req.headers.get('Range');
  const obj = await env.MEDIA.get(key, range ? { range: req.headers } : undefined);
  if (!obj) return new Response('Not found', { status: 404 });
  const h = new Headers(extra);
  obj.writeHttpMetadata(h);
  // uploaded files are only ever pictures and audio: never let a browser run one as a page
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Content-Security-Policy', "default-src 'none'; sandbox");
  h.set('ETag', obj.httpEtag);
  h.set('Accept-Ranges', 'bytes');
  if (range && obj.range) {
    const { offset = 0, length = obj.size - offset } = obj.range;
    h.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${obj.size}`);
    h.set('Content-Length', String(length));
    return new Response(obj.body, { status: 206, headers: h });
  }
  h.set('Content-Length', String(obj.size));
  return new Response(obj.body, { headers: h });
}

export async function handleRequest(req, env, deps) {
  const url = new URL(req.url);
  const cors = corsHeaders(req, env);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

  if (req.method === 'GET' && url.pathname === '/api/health') {
    const has = k => !!String(env[k] || '').trim();
    return json({
      ok: true, service: 'richgxth-api', project: env.FIREBASE_PROJECT_ID || null,
      configured: { firebaseServiceAccount: has('FIREBASE_SERVICE_ACCOUNT'), stripeSecretKey: has('STRIPE_SECRET_KEY'), stripeWebhookSecret: has('STRIPE_WEBHOOK_SECRET'), cartStripeKey: has('RICHGXTH_STRIPE_SECRET_KEY'), cartWebhookSecret: has('RICHGXTH_STRIPE_WEBHOOK_SECRET'), downloadSecret: has('DOWNLOAD_SECRET'), mediaBucket: !!env.MEDIA },
      stripeMode: /^sk_live_/.test(env.STRIPE_SECRET_KEY || '') ? 'live' : /^sk_test_/.test(env.STRIPE_SECRET_KEY || '') ? 'test' : null,
    }, 200, cors);
  }

  if (req.method === 'GET' && url.pathname.startsWith('/media/pub/')) {
    if (!env.MEDIA) return new Response('File storage isn’t set up yet.', { status: 503, headers: cors });
    const key = decodeURIComponent(url.pathname.slice('/media/'.length));
    if (key.includes('..')) return new Response('Not found', { status: 404 });
    return serveObject(env, key, req, { ...cors, 'Cache-Control': 'public, max-age=31536000, immutable' });
  }

  let app;
  const getApp = () => app ||= setup(env, deps);

  if (req.method === 'GET' && url.pathname === '/api/fees') {
    try { return json(await getApp().handlers.publicSettings(), 200, { ...cors, 'Cache-Control': 'public, max-age=60' }); }
    catch { return json({ communityFee: null }, 200, cors); }
  }

  // public profile pages (no sign-in)
  if (req.method === 'GET' && (url.pathname === '/api/home' || url.pathname === '/api/artists' || url.pathname === '/api/shows')) {
    try {
      const h = getApp().handlers;
      return json(url.pathname === '/api/home' ? await h.publicHome() : url.pathname === '/api/shows' ? await h.publicShows() : await h.publicArtists(), 200, { ...cors, 'Cache-Control': 'public, max-age=60' });
    } catch (e) { console.error('Public page failed', e.message); return json({ error: { code: 'internal', message: 'That didn’t load. Try again.' } }, 500, cors); }
  }
  if (req.method === 'GET' && url.pathname === '/api/profile') {
    try {
      const p = await getApp().handlers.publicProfile(url.searchParams.get('handle') || '');
      return p ? json(p, 200, { ...cors, 'Cache-Control': 'public, max-age=15' }) : json({ error: { code: 'not-found', message: 'No profile here.' } }, 404, cors);
    } catch (e) { console.error('Profile failed', e.message); return json({ error: { code: 'internal', message: 'The profile didn’t load. Try again.' } }, 500, cors); }
  }
  const pim = req.method === 'GET' && url.pathname.match(/^\/api\/pimg\/([A-Za-z0-9_-]{1,128})\/(avatar|banner)$/);
  if (pim) {
    try {
      const img = await getApp().handlers.profileImage(pim[1], pim[2]);
      if (!img) return new Response('Not found', { status: 404, headers: cors });
      const bytes = Uint8Array.from(atob(img.base64), c => c.charCodeAt(0));
      return new Response(bytes, { headers: { ...cors, 'Content-Type': img.type, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
    } catch { return new Response('Not found', { status: 404, headers: cors }); }
  }
  if (req.method === 'POST' && url.pathname === '/api/hit') {
    try { const d = await req.json(); await getApp().handlers.hit(d.uid, d.kind); } catch (e) { console.warn('hit not counted', e.message); }
    return new Response(null, { status: 204, headers: cors });
  }

  if (req.method === 'GET' && url.pathname.startsWith('/dl/')) {
    if (!env.MEDIA) return new Response('File storage isn’t set up yet.', { status: 503 });
    try {
      const id = decodeURIComponent(url.pathname.slice(4));
      const d = await getApp().handlers.resolveDownload(id, url.searchParams.get('u') || '', url.searchParams.get('e') || '', url.searchParams.get('s') || '');
      if (!d) return new Response('This download link has expired. Go back to your library and press Download again.', { status: 403 });
      return serveObject(env, d.key, req, { 'Content-Disposition': `attachment; filename="${d.filename}"`, 'Cache-Control': 'private, no-store' });
    } catch (e) {
      console.error('Download failed', e.message);
      return new Response('The download didn’t work. Try again.', { status: 500 });
    }
  }

  if (req.method !== 'POST') return json({ error: { message: 'Not found' } }, 404, cors);

  try { getApp(); }
  catch (e) { console.error('Setup failed:', e.message); return json({ error: { code: 'internal', message: `Selling isn’t set up on the server yet: ${e.message}` } }, 500, cors); }

  if (url.pathname === '/stripe-webhook' || url.pathname === '/stripe-webhook/cart') {
    const which = url.pathname.endsWith('/cart') ? 'cart' : 'direct';
    const raw = await req.text();
    const secrets = String((which === 'cart' ? env.RICHGXTH_STRIPE_WEBHOOK_SECRET : env.STRIPE_WEBHOOK_SECRET) || '').split(',').map(s => s.trim()).filter(Boolean);
    const event = await verifyWebhook(raw, req.headers.get('Stripe-Signature'), secrets, { now: deps?.now });
    if (!event) return new Response('Invalid signature', { status: 400 });
    try { await app.handlers.handleEvent(event, which); return json({ received: true }, 200); }
    catch (e) { console.error('Webhook failed', event.type, e.message); return new Response('Webhook handler failed', { status: 500 }); } // Stripe retries
  }

  if (url.pathname === '/api/upload') {
    try {
      const user = await app.verify((req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, ''));
      if (!env.MEDIA) return json({ error: { code: 'failed-precondition', message: 'File uploads aren’t switched on yet (the R2 bucket isn’t connected).' } }, 503, cors);
      const kind = UPLOADS[url.searchParams.get('kind')];
      if (!kind) return json({ error: { message: 'Unknown upload kind.' } }, 400, cors);
      const type = (req.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
      const ext = kind.types[type];
      if (!ext) return json({ error: { code: 'invalid-argument', message: `That file type (${type || 'unknown'}) isn’t allowed here.` } }, 400, cors);
      const size = Number(req.headers.get('Content-Length'));
      if (!size) return json({ error: { code: 'invalid-argument', message: 'The file is empty.' } }, 400, cors);
      if (size > kind.max) return json({ error: { code: 'invalid-argument', message: `That file is too big (max ${Math.round(kind.max / 1e6)} MB).` } }, 413, cors);
      await app.handlers.allowUpload(user, size);
      const key = `${kind.prefix}/${user.uid}/${randomId()}.${ext}`;
      await env.MEDIA.put(key, req.body, { httpMetadata: { contentType: type } });
      return json({ key }, 200, cors);
    } catch (e) {
      if (STATUS[e.code]) return json({ error: { code: e.code, message: e.message } }, STATUS[e.code], cors);
      console.error('Upload failed', e.stack || e.message);
      return json({ error: { code: 'internal', message: 'The upload failed. Try again.' } }, 500, cors);
    }
  }

  const m = url.pathname.match(/^\/api\/([A-Za-z]+)$/);
  const action = m && ACTIONS[m[1]];
  if (!action) return json({ error: { message: 'Not found' } }, 404, cors);
  try {
    const user = await app.verify((req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, ''));
    const data = await req.json().catch(() => ({}));
    return json(await action(app.handlers, user, data || {}) ?? {}, 200, cors);
  } catch (e) {
    if (STATUS[e.code]) return json({ error: { code: e.code, message: e.message } }, STATUS[e.code], cors);
    if (e.type === 'StripeError') {
      console.error('Stripe error:', m[1], e.message);
      const seller = m[1] === 'connectOnboard' || m[1] === 'payoutStatus';
      return json({ error: { code: 'internal', message: seller ? `Stripe couldn’t set up payouts: ${e.message}` : 'The payment service had a problem. Try again in a minute.' } }, 502, cors);
    }
    console.error(e.stack || e.message);
    return json({ error: { code: 'internal', message: 'Something went wrong. Try again.' } }, 500, cors);
  }
}

// hourly cron: pull merch from every connected Shopify store
export async function handleScheduled(env, deps) {
  const app = setup(env, deps);
  const r = await app.handlers.syncAll();
  console.log('Shopify sync', JSON.stringify(r));
  try { const h = await app.handlers.computeHome(); console.log('Home', JSON.stringify({ winner: h.winner, trending: h.trending.length })); }
  catch (e) { console.error('Home failed', e.message); }
  return r;
}
