import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, makeStripe, FieldValue } from './mockdb.js';
import { makeHandlers } from '../handlers.js';
import * as L from '../logic.js';
import { handleRequest } from '../app.js';
import { signWebhook } from '../lib/stripe-lite.js';

const seller = { uid: 'sel', name: 'Grave Digger', email: 'sel@x.test', emailVerified: true };
const buyer = { uid: 'buy', name: 'Fan', email: 'fan@x.test', emailVerified: true };
const admin = { uid: 'adm', name: 'Boss', email: 'boss@x.test', emailVerified: true };

function setup(opts = {}) {
  const db = makeDb(), stripe = makeStripe();
  const media = { head: async k => !k.includes('missing') };
  const sign = async t => 'sig' + t.length;
  // fake Shopify Admin API: one store with a tee (S/M, M sold out), a hoodie, and a beat product
  const shop = { orders: [], products: [
    { id: 'gid://shopify/Product/1', title: 'Grave Tee', description: 'soft', productType: '', tags: [], isGiftCard: false, featuredMedia: { preview: { image: { url: 'https://cdn.shopify.com/tee.jpg' } } },
      variants: { nodes: [{ id: 'gid://shopify/ProductVariant/11', title: 'S', price: '25.00', availableForSale: true }, { id: 'gid://shopify/ProductVariant/12', title: 'M', price: '25.00', availableForSale: false }] } },
    { id: 'gid://shopify/Product/2', title: 'Bone Hoodie', description: '', productType: '', tags: [], isGiftCard: false, featuredMedia: null,
      variants: { nodes: [{ id: 'gid://shopify/ProductVariant/21', title: 'Default Title', price: '55.00', availableForSale: true }] } },
    { id: 'gid://shopify/Product/3', title: 'Coffin Bounce', description: '', productType: 'Beat', tags: ['beat'], isGiftCard: false, featuredMedia: null,
      variants: { nodes: [{ id: 'gid://shopify/ProductVariant/31', title: 'Default Title', price: '30.00', availableForSale: true }] } },
  ], scopes: ['write_orders', 'read_products'] };
  shop.grants = 0;
  const shopFetch = async (url, opts) => {
    const tok = opts.headers['X-Shopify-Access-Token'];
    const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
    if (url.includes('nostore')) return reply(404, {});
    if (url.includes('/products.json')) {
      if (url.includes('locked')) return { ok: false, status: 401, url, json: async () => ({}) };
      const num = gid => Number(gid.split('/').pop());
      return reply(200, { products: shop.products.map(p => ({ id: num(p.id), title: p.title, handle: p.title.toLowerCase().replace(/\s+/g, '-'), body_html: '<p>' + (p.description || '') + '</p>', product_type: p.productType, tags: p.tags,
        images: p.featuredMedia ? [{ src: p.featuredMedia.preview.image.url }] : [], variants: p.variants.nodes.map(v => ({ id: num(v.id), title: v.title, price: v.price, available: v.availableForSale })) })) });
    }
    if (url.endsWith('/meta.json')) return reply(200, { name: 'Grave Goods', currency: 'USD', myshopify_domain: 'grave-goods.myshopify.com' });
    if (url.endsWith('/admin/oauth/access_token')) {
      const f = new URLSearchParams(opts.body);
      if (url.includes('other-org')) return reply(400, { error: 'shop_not_permitted' });
      if (f.get('grant_type') !== 'client_credentials' || f.get('client_id') !== 'cid0123456789abcdef' || f.get('client_secret') !== 'shpss_secret0123456789') return reply(401, { error: 'invalid_client' });
      shop.grants++;
      return reply(200, { access_token: 'shpat_goodtoken1234567890', scope: 'write_orders,read_products', expires_in: 86399 });
    }
    if (tok !== 'shpat_goodtoken1234567890') return reply(401, {});
    const { query, variables } = JSON.parse(opts.body);
    if (query.includes('currentAppInstallation')) return reply(200, { data: { shop: { name: 'Grave Goods', currencyCode: 'USD' }, currentAppInstallation: { accessScopes: shop.scopes.map(handle => ({ handle })) } } });
    if (query.includes('products(')) return reply(200, { data: { products: { nodes: shop.products, pageInfo: { hasNextPage: false, endCursor: null } } } });
    if (query.includes('nodes(ids')) { const all = shop.products.flatMap(p => p.variants.nodes); return reply(200, { data: { nodes: variables.ids.map(id => all.find(v => v.id === id) || null) } }); }
    if (query.includes('orderCreate')) { shop.orders.push(variables); return reply(200, { data: { orderCreate: { order: { id: 'gid://shopify/Order/9' + shop.orders.length, name: '#100' + shop.orders.length }, userErrors: [] } } }); }
    return reply(400, { errors: [{ message: 'unexpected query' }] });
  };
  const h = makeHandlers({ db, stripe, FieldValue, appUrl: 'https://richgxth.test', adminEmails: 'boss@x.test', media, sign, fetch: shopFetch, ...opts });
  // the test seller is an approved account (applying and approval are tested on their own below)
  db.put('users/sel', { seller: { status: 'approved', type: 'artist', position: 'Rapper', with: 'Independent' } });
  return { db, stripe, h, shop };
}
const SHOP = { domain: 'grave-goods.myshopify.com', token: 'shpat_goodtoken1234567890' };
const OFFICIAL_SHOP = { domain: 'richgxth-store.myshopify.com', token: 'shpat_goodtoken1234567890', official: true };
const LINK = { shopifyVariants: { '': 'gid://shopify/ProductVariant/31' }, shopifyTitle: 'Coffin Bounce' };
const beat = { type: 'beat', title: 'Coffin Bounce', price: 3000, bpm: 140, musicKey: 'F#m', previewKey: 'pub/sel/a.mp3', fileKey: 'priv/sel/a.wav', shopifyVariants: { '': 'gid://shopify/ProductVariant/31' } };
const tee = { type: 'merch', title: 'RichGXTH Tee', price: 2500, sizes: 'S,M,L', stock: 2 };

test('fee is 15% on community items and 0 on official drops', () => {
  assert.equal(L.feeFor(3000, false), 450);
  assert.equal(L.feeFor(3333, false), 500);
  assert.equal(L.feeFor(3000, true), 0);
});

test('listing checks', () => {
  assert.match(L.checkListing({ type: 'beat', title: '', price: 1000 }).error, /title/);
  assert.match(L.checkListing({ type: 'beat', title: 'x', price: 50 }).error, /Price/);
  assert.deepEqual(L.checkListing({ type: 'merch', title: 'T', price: 1000, sizes: 'S, M ,S', stock: '' }).listing.sizes, ['S', 'M']);
});

test('seller onboards, listing stays hidden until payouts are ready, then goes live', async () => {
  const { db, stripe, h } = setup();
  await h.connectShopify(seller, SHOP);
  const r = await h.connectOnboard(seller);
  assert.match(r.url, /onboard\/acct_1/);
  assert.deepEqual(stripe.calls.accounts[0].metadata, { richgxth_uid: 'sel', app: 'richgxth' });
  assert.equal(stripe.calls.accounts[0].controller.losses.payments, 'stripe');
  const s = await h.saveListing(seller, beat);
  assert.equal(s.active, false);
  assert.equal(s.needsPayouts, true);
  assert.equal(db.read(`listingsPrivate/${s.id}`).fileKey, 'priv/sel/a.wav');
  await h.handleEvent({ type: 'account.updated', data: { object: { id: 'acct_1', details_submitted: true, charges_enabled: true, metadata: { richgxth_uid: 'sel' } } } });
  assert.equal(db.read(`listings/${s.id}`).active, true);
  assert.equal(db.read('users/sel').payoutsReady, true);
});

test('Nightdrive account updates on the shared Stripe account are ignored', async () => {
  const { db, h } = setup();
  assert.equal(await h.handleEvent({ type: 'account.updated', data: { object: { id: 'acct_9', metadata: { uid: 'sel' } } } }), 'ignored');
  assert.equal(db.read('users/sel').stripeAccountId, undefined);
  assert.equal(await h.handleEvent({ type: 'checkout.session.completed', data: { object: { id: 'cs_x', payment_status: 'paid', metadata: { kind: 'merch', orderId: 'o1' } } } }), 'ignored');
});

test('uploads must belong to the seller; digital needs preview and file', async () => {
  const { h } = setup();
  await h.connectShopify(seller, SHOP);
  await assert.rejects(h.saveListing(seller, { ...beat, fileKey: 'priv/other/a.wav' }), /isn’t one of your uploads/);
  await assert.rejects(h.saveListing(seller, { ...beat, previewKey: null }), /preview/);
  await assert.rejects(h.saveListing(seller, { ...beat, fileKey: 'priv/sel/missing.wav' }), /didn’t finish/);
  await assert.rejects(h.saveListing(seller, { ...beat, official: true }), /admins/);
});

async function liveSeller(t) {
  await t.h.connectShopify(seller, SHOP);
  await t.h.connectShopify(admin, OFFICIAL_SHOP);
  await t.h.connectOnboard(seller);
  await t.h.syncAccount({ id: 'acct_1', details_submitted: true, charges_enabled: true, metadata: { richgxth_uid: 'sel' } });
}

test('community checkout: charged on the seller account with a 15% fee, then download unlocks', async () => {
  const t = setup();
  await liveSeller(t);
  const { id } = await t.h.saveListing(seller, beat);
  const r = await t.h.checkout(buyer, { items: [{ id }] });
  const s = t.stripe.calls.sessions[0];
  assert.equal(s._account, 'acct_1');
  assert.equal(s.payment_intent_data.application_fee_amount, 450);
  assert.equal(s.metadata.app, 'richgxth');
  assert.equal(s.shipping_address_collection, undefined);
  await assert.rejects(t.h.downloadLink(buyer, { listingId: id }), /Buy it first/);
  const ev = { type: 'checkout.session.completed', account: 'acct_1', data: { object: { id: s.id, payment_status: 'paid', amount_total: 3000, payment_intent: 'pi_1', metadata: s.metadata } } };
  assert.equal(await t.h.handleEvent(ev), 'paid');
  assert.equal(await t.h.handleEvent(ev), 'duplicate');
  assert.equal(t.db.read(`orders/${r.orderId}`).status, 'paid');
  assert.equal(t.db.read(`listings/${id}`).sold, 1);
  const dl = await t.h.downloadLink(buyer, { listingId: id });
  assert.match(dl.path, new RegExp(`^/dl/${id}\\?u=buy&e=\\d+&s=`));
  await assert.rejects(t.h.checkout(buyer, { items: [{ id }] }), /already own/);
});

test('official merch comes from Shopify: platform account, no fee, shipping, order lands in Shopify', async () => {
  const t = setup();
  const c = await t.h.connectShopify(admin, OFFICIAL_SHOP);
  assert.equal(c.synced, 2);
  const id = 'shp_official_1';
  const tee = t.db.read(`listings/${id}`);
  assert.equal(tee.active, true);
  assert.deepEqual(tee.sizes, ['S', 'M']);
  assert.deepEqual(tee.unavailable, ['M']);
  assert.equal(tee.imageUrl, 'https://cdn.shopify.com/tee.jpg');
  assert.equal(t.db.read('listings/shp_official_3'), undefined); // beat-tagged products aren't merch
  await assert.rejects(t.h.checkout(buyer, { items: [{ id, qty: 1 }] }), /size/);
  await assert.rejects(t.h.checkout(buyer, { items: [{ id, qty: 1, size: 'M' }] }), /sold out/);
  await t.h.checkout(buyer, { items: [{ id, qty: 2, size: 'S' }] });
  const s = t.stripe.calls.sessions[0];
  assert.equal(s._account, undefined);
  assert.equal(s.payment_intent_data.application_fee_amount, undefined);
  assert.deepEqual(s.shipping_address_collection.allowed_countries, ['US', 'CA']);
  await t.h.handleEvent({ type: 'checkout.session.completed', data: { object: { id: s.id, payment_status: 'paid', amount_total: 5000, metadata: s.metadata, collected_information: { shipping_details: { name: 'Fan Club', address: { line1: '1 Grave St', city: 'X', state: 'IL', postal_code: '60601', country: 'US' } } } } } });
  assert.equal(t.shop.orders.length, 1);
  const o = t.shop.orders[0];
  assert.equal(o.order.lineItems[0].variantId, 'gid://shopify/ProductVariant/11');
  assert.equal(o.order.lineItems[0].quantity, 2);
  assert.equal(o.order.financialStatus, 'PAID');
  assert.equal(o.order.shippingAddress.lastName, 'Club');
  assert.equal(o.options.inventoryBehaviour, 'DECREMENT_OBEYING_POLICY');
  const orders = await t.h.officialOrders(admin);
  assert.equal(orders.orders[0].shopify.name, '#1001');
  assert.equal(await t.h.pushToShopify(orders.orders[0].id), 'skipped'); // never sent twice
  await t.h.markShipped(admin, { orderId: orders.orders[0].id, tracking: '1Z' });
  await assert.rejects(t.h.officialOrders(buyer), /Admins/);
});

test('one seller per checkout, no buying your own stuff', async () => {
  const t = setup();
  await liveSeller(t);
  const a = await t.h.saveListing(seller, beat);
  await assert.rejects(t.h.checkout(buyer, { items: [{ id: a.id }, { id: 'shp_official_1', size: 'S' }] }), /one seller/);
  await assert.rejects(t.h.checkout(seller, { items: [{ id: a.id }] }), /your own/);
});

test('deleted listings can’t be bought but buyers keep downloads', async () => {
  const t = setup();
  await liveSeller(t);
  const { id } = await t.h.saveListing(seller, beat);
  t.db.put(`purchases/buy_${id}`, { uid: 'buy', listingId: id });
  await t.h.deleteListing(seller, { id });
  await assert.rejects(t.h.checkout({ ...buyer, uid: 'other' }, { items: [{ id }] }), /isn’t for sale/);
  assert.ok((await t.h.downloadLink(buyer, { listingId: id })).path);
});

test('worker: health, upload validation, webhook signature', async () => {
  const env = { FIREBASE_PROJECT_ID: 'p', APP_URL: 'https://richgxth.test', STRIPE_WEBHOOK_SECRET: 'whsec_1' };
  const health = await (await handleRequest(new Request('https://w.test/api/health'), env)).json();
  assert.equal(health.configured.mediaBucket, false);
  const bad = await handleRequest(new Request('https://w.test/stripe-webhook', { method: 'POST', body: '{}', headers: { 'Stripe-Signature': 't=1,v1=x' } }), {
    ...env, FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'a@b', private_key: 'x' }), STRIPE_SECRET_KEY: 'sk_test_1',
  });
  assert.equal(bad.status, 400);
  assert.ok(await signWebhook('{}', 'whsec_1', 1));
});

test('drops: admins only, dates checked, countdown text', async () => {
  const t = setup();
  const at = Date.now() + 2 * 864e5;
  await assert.rejects(t.h.saveDrop(buyer, { title: 'X', dropAt: at }), /admins/);
  await assert.rejects(t.h.saveDrop(admin, { title: 'X', dropAt: '2001-01-01' }), /passed/);
  const { id } = await t.h.saveDrop(admin, { title: 'Grave Tee v2', type: 'merch', dropAt: at, note: 'limited' });
  assert.equal(t.db.read(`drops/${id}`).type, 'merch');
  assert.equal(L.countdown(at, at - 90061000), '1D 01H 01M 01S');
  assert.equal(L.countdown(at, at + 1), null);
  await t.h.deleteDrop(admin, { id });
  assert.equal(t.db.read(`drops/${id}`), undefined);
});

test('shopify: connect needs an admin token with the right permissions; everything links to Shopify', async () => {
  const t = setup();
  await assert.rejects(t.h.saveListing(seller, beat), /Connect your Shopify store/);
  await assert.rejects(t.h.connectShopify(seller, { domain: 'grave-goods.myshopify.com', token: 'storefronttoken12345678' }), /Admin API access token/);
  await assert.rejects(t.h.connectShopify(seller, { domain: 'grave-goods.myshopify.com', clientId: 'cid0123456789abcdef' }), /Client secret/);
  await assert.rejects(t.h.connectShopify(seller, { domain: 'grave.com', token: SHOP.token }), /myshopify\.com/);
  await assert.rejects(t.h.connectShopify(seller, { ...SHOP, token: 'shpat_wrongtoken123456789' }), /didn’t accept/);
  await assert.rejects(t.h.connectShopify(seller, { domain: 'nostore.myshopify.com', token: SHOP.token }), /No Shopify store/);
  await assert.rejects(t.h.connectShopify(buyer, { ...SHOP, official: true }), /admins/);
  t.shop.scopes = ['read_orders'];
  await assert.rejects(t.h.connectShopify(seller, SHOP), /missing these permissions: write_orders, read_products/);
  t.shop.scopes = ['write_orders', 'write_products'];
  const info = await t.h.connectShopify(seller, { domain: 'https://Grave-Goods.myshopify.com/admin', token: SHOP.token });
  assert.equal(info.domain, 'grave-goods.myshopify.com');
  assert.equal(info.synced, 2);
  assert.equal(t.db.read('usersPrivate/sel').shopify.token, SHOP.token);
  const me = await t.h.me(seller);
  assert.equal(me.shopify.shopName, 'Grave Goods');
  assert.equal(JSON.stringify(me).includes('shpat_'), false); // token never leaves the server
  assert.equal(t.db.read('listings/shp_sel_1').active, false); // waiting on payouts
  await t.h.connectOnboard(seller);
  await t.h.syncAccount({ id: 'acct_1', details_submitted: true, charges_enabled: true, metadata: { burrow_uid: 'sel' } });
  assert.equal(t.db.read('listings/shp_sel_1').active, true);
  // merch can't be made by hand, and Shopify items can't be edited here
  await assert.rejects(t.h.saveListing(seller, { type: 'merch', title: 'x', price: 1000 }), /straight from your Shopify/);
  // beats must link to a Shopify product
  await assert.rejects(t.h.saveListing(seller, { ...beat, shopifyVariants: null }), /Link this to its product/);
  await assert.rejects(t.h.saveListing(seller, { ...beat, shopifyVariants: { '': 'nope' } }), /invalid/);
  const { id } = await t.h.saveListing(seller, beat);
  assert.equal(t.db.read(`listings/${id}`).active, true);
  const prods = await t.h.shopifyProducts(seller, {});
  assert.equal(prods.products[0].kind, 'beat');
  // hide/show
  await t.h.setListed(seller, { id: 'shp_sel_2', listed: false });
  assert.equal(t.db.read('listings/shp_sel_2').active, false);
  // a product removed from Shopify comes down on the next sync
  t.shop.products = t.shop.products.filter(p => p.id !== 'gid://shopify/Product/2');
  const r = await t.h.syncShopify(seller, {});
  assert.equal(r.removed, 1);
  assert.equal(t.db.read('listings/shp_sel_2').deleted, true);
  // live price check before taking payment
  t.shop.products[0].variants.nodes[0].price = '30.00';
  await assert.rejects(t.h.checkout(buyer, { items: [{ id: 'shp_sel_1', size: 'S' }] }), /price of “Grave Tee” changed/);
  // disconnect takes everything down
  await t.h.disconnectShopify(seller);
  assert.equal(t.db.read(`listings/${id}`).active, false);
  assert.equal(t.db.read('listings/shp_sel_1').active, false);
  const all = await t.h.syncAll();
  assert.ok(Array.isArray(all));
});

test('shopify Dev Dashboard apps: Client ID + secret become 24-hour tokens that refresh on their own', async () => {

  const t = setup();


  const APP = { domain: 'grave-goods.myshopify.com', clientId: 'cid0123456789abcdef', clientSecret: 'shpss_secret0123456789' };
  await assert.rejects(t.h.connectShopify(seller, { ...APP, clientSecret: 'shpss_wrongsecret0000000' }), /didn’t accept that Client ID/);
  await assert.rejects(t.h.connectShopify(seller, { ...APP, domain: 'other-org.myshopify.com' }), /same Shopify organization/);
  const info = await t.h.connectShopify(seller, APP);
  assert.equal(info.shopName, 'Grave Goods');
  assert.equal(info.synced, 2);
  const cred = t.db.read('usersPrivate/sel').shopify;
  assert.equal(cred.clientId, APP.clientId);
  assert.equal(cred.accessToken, 'shpat_goodtoken1234567890');
  assert.ok(cred.tokenExp > Date.now());
  const grants = t.shop.grants;
  await t.h.syncShopify(seller, {});
  assert.equal(t.shop.grants, grants); // cached token reused
  t.db.put('usersPrivate/sel', { shopify: { ...cred, tokenExp: Date.now() - 1 } });
  await t.h.syncShopify(seller, {});
  assert.equal(t.shop.grants, grants + 1); // expired token refreshed
  assert.ok(t.db.read('usersPrivate/sel').shopify.tokenExp > Date.now());
  assert.equal(JSON.stringify(await t.h.me(seller)).includes('shpss_'), false);
});

test('shopify simple setup: just the store address; merch imports, Stripe takes payment, seller fulfils', async () => {
  const t = setup();
  await assert.rejects(t.h.connectShopify(seller, { domain: 'not a store' }), /store address/);
  await assert.rejects(t.h.connectShopify(seller, { domain: 'localhost' }), /store address/);
  await assert.rejects(t.h.connectShopify(seller, { domain: 'nostore.com' }), /No Shopify store/);
  await assert.rejects(t.h.connectShopify(seller, { domain: 'locked.com' }), /won’t share its products/);
  const info = await t.h.connectShopify(seller, { domain: 'https://www.GraveGoods.com/collections/all' });
  assert.equal(info.domain, 'www.gravegoods.com');
  assert.equal(info.shopName, 'Grave Goods');
  assert.equal(info.autoOrders, false);
  assert.equal(info.synced, 2);
  const tee = t.db.read('listings/shp_sel_1');
  assert.equal(tee.title, 'Grave Tee');
  assert.equal(tee.description, 'soft');
  assert.deepEqual(tee.unavailable, ['M']);
  assert.equal(tee.shopifyVariants.S, 'gid://shopify/ProductVariant/11');
  await t.h.connectOnboard(seller);
  await t.h.syncAccount({ id: 'acct_1', details_submitted: true, charges_enabled: true, metadata: { burrow_uid: 'sel' } });
  const { id } = await t.h.saveListing(seller, beat);
  assert.equal(t.db.read(`listings/${id}`).active, true);
  // live stock is checked against the public store
  await assert.rejects(t.h.checkout(buyer, { items: [{ id: 'shp_sel_1', size: 'M' }] }), /sold out/);
  const r = await t.h.checkout(buyer, { items: [{ id: 'shp_sel_1', size: 'S' }] });
  const s = t.stripe.calls.sessions.at(-1);
  assert.equal(s.payment_intent_data.application_fee_amount, 375); // 15%
  assert.equal(await t.h.handleEvent({ type: 'checkout.session.completed', account: 'acct_1', data: { object: { id: s.id, payment_status: 'paid', amount_total: 2500, metadata: s.metadata } } }), 'paid');
  assert.equal(t.shop.orders.length, 0);
  assert.equal(t.db.read(`orders/${r.orderId}`).shopify.status, 'manual');
  // a price change in Shopify blocks checkout until the next sync
  t.shop.products[0].variants.nodes[0].price = '26.00';
  await assert.rejects(t.h.checkout(buyer, { items: [{ id: 'shp_sel_1', size: 'S' }] }), /price of “Grave Tee” changed/);
});

test('selling is for approved accounts: apply, review, approve, suspend', async () => {
  const t = setup();
  const newbie = { uid: 'new', name: 'Ghost', email: 'ghost@x.test', emailVerified: true };
  // fans can do everything but sell
  assert.equal((await t.h.me(newbie)).canSell, false);
  await assert.rejects(t.h.connectOnboard(newbie), /Apply to sell first/);
  await assert.rejects(t.h.connectShopify(newbie, { domain: 'grave-goods.myshopify.com' }), /Apply to sell first/);
  await assert.rejects(t.h.saveListing(newbie, beat), /Apply to sell first/);
  // applying
  const app = { name: 'Ghost', type: 'producer', position: 'Producer', with: 'Grave Gang', links: 'soundcloud.com/ghost', about: 'dark trap', rights: true };
  await assert.rejects(t.h.applySeller(newbie, { ...app, rights: false }), /rights/);
  await assert.rejects(t.h.applySeller(newbie, { ...app, links: '' }), /at least one link/);
  await assert.rejects(t.h.applySeller(newbie, { ...app, type: 'label' }), /artist, producer or merch brand/);
  const m = await t.h.applySeller(newbie, app);
  assert.equal(m.seller.status, 'pending');
  assert.equal(m.canSell, false);
  await assert.rejects(t.h.connectOnboard(newbie), /still being reviewed/);
  // only admins review
  await assert.rejects(t.h.sellerApplications(newbie, {}), /Admins only/);
  await assert.rejects(t.h.reviewSeller(seller, { uid: 'new', action: 'approve' }), /Admins only/);
  const q = await t.h.sellerApplications(admin, {});
  assert.deepEqual(q.applications.map(a => [a.uid, a.with, a.links[0]]), [['new', 'Grave Gang', 'https://soundcloud.com/ghost']]);
  // rejected, with a note; they can apply again
  await t.h.reviewSeller(admin, { uid: 'new', action: 'reject', note: 'Add your music links' });
  const r = await t.h.me(newbie);
  assert.equal(r.seller.status, 'rejected');
  assert.equal(r.seller.note, 'Add your music links');
  await t.h.applySeller(newbie, { ...app, links: 'soundcloud.com/ghost, instagram.com/ghost' });
  // approved, with a role change
  const ok = await t.h.reviewSeller(admin, { uid: 'new', action: 'approve', position: 'Producer / Engineer' });
  assert.equal(ok.status, 'approved');
  const me = await t.h.me(newbie);
  assert.equal(me.canSell, true);
  assert.equal(me.seller.position, 'Producer / Engineer');
  assert.equal(me.seller.with, 'Grave Gang');
  assert.equal(me.displayName, 'Ghost');
  assert.ok((await t.h.connectOnboard(newbie)).url);
  // suspending takes their listings down; restoring puts them back
  t.db.put('users/new', { ...t.db.read('users/new'), payoutsReady: true, shopify: { domain: 'x.myshopify.com' } });
  t.db.put('listings/L1', { sellerId: 'new', listed: true, deleted: false, active: true, type: 'beat', title: 'x', price: 1000 });
  await t.h.reviewSeller(admin, { uid: 'new', action: 'suspend', note: 'stolen beat reported' });
  assert.equal(t.db.read('listings/L1').active, false);
  await assert.rejects(t.h.saveListing(newbie, beat), /suspended/);
  await assert.rejects(t.h.applySeller(newbie, app), /suspended/);
  await t.h.reviewSeller(admin, { uid: 'new', action: 'restore' });
  assert.equal(t.db.read('listings/L1').active, true);
  // admins are approved as soon as they apply
  assert.equal((await t.h.applySeller(admin, app)).seller.status, 'approved');
});

test('money settings: admin-only, checked, and used at checkout with the split recorded', async () => {
  const t = setup();
  assert.deepEqual(await t.h.loadSettings(), { communityFee: 0.15, ownerShareOfFee: 0.1, ownerOfficialRate: 0.1 });
  assert.deepEqual(await t.h.publicSettings(), { communityFee: 0.15, checkoutMode: 'direct' });
  await assert.rejects(t.h.saveSettings(seller, { communityFeePct: 1, ownerShareOfFeePct: 1, ownerOfficialRatePct: 1 }), /Admins only/);
  await assert.rejects(t.h.saveSettings(admin, { communityFeePct: 60, ownerShareOfFeePct: 10, ownerOfficialRatePct: 10 }), /between 0% and 50%/);
  await assert.rejects(t.h.saveSettings(admin, { communityFeePct: '', ownerShareOfFeePct: 10, ownerOfficialRatePct: 10 }), /needs a number/);
  await t.h.saveSettings(admin, { communityFeePct: '20', ownerShareOfFeePct: '25%', ownerOfficialRatePct: 12.5 });
  assert.deepEqual(await t.h.loadSettings(), { communityFee: 0.2, ownerShareOfFee: 0.25, ownerOfficialRate: 0.125 });
  assert.equal((await t.h.me(admin)).settings.communityFee, 0.2);
  assert.equal((await t.h.me(seller)).settings, undefined);
  // a $30 beat: 20% fee = $6, owner gets 25% of it = $1.50, RichGXTH $4.50, seller $24
  await t.h.connectShopify(seller, SHOP);
  await t.h.connectOnboard(seller);
  await t.h.syncAccount({ id: 'acct_1', details_submitted: true, charges_enabled: true, metadata: { richgxth_uid: 'sel' } });
  const { id } = await t.h.saveListing(seller, beat);
  const r = await t.h.checkout(buyer, { items: [{ id }] });
  assert.equal(t.stripe.calls.sessions.at(-1).payment_intent_data.application_fee_amount, 600);
  const o = t.db.read(`orders/${r.orderId}`);
  assert.deepEqual(o.split, { fee: 600, seller: 2400, owner: 150, richgxth: 450 });
  assert.equal(o.rates.communityFee, 0.2);
});

test('profiles: handles, Top 8, themes, profile song, pictures and the public page', async () => {
  const t = setup();
  const fan = { uid: 'fan', name: 'Fan', email: 'fan@x.test', emailVerified: true };
  await assert.rejects(t.h.saveMyProfile(seller, { handle: 'admin', name: 'x' }), /taken/);
  await assert.rejects(t.h.saveMyProfile(seller, { handle: 'a', name: 'x' }), /3 to 24/);
  await assert.rejects(t.h.saveMyProfile(seller, { handle: 'grave.kid', name: 'Grave Kid', theme: { accent: 'red; background:url(x)' } }), /color picker/);
  const base = { handle: '@Grave.Kid', name: 'Grave Kid', headline: 'sad boy hours', mood: 'cold', bio: 'line one\n\n\n\nline two', links: 'soundcloud.com/gravekid', theme: { accent: '#ff2a8a', font: 'gothic', pattern: 'drips' } };
  const r = await t.h.saveMyProfile(seller, base);
  assert.equal(r.profile.handle, 'grave.kid');
  assert.equal(r.profile.bio, 'line one\n\nline two');
  assert.equal(t.db.read('handles/grave.kid').uid, 'sel');
  // fans get profiles too; a taken handle is refused
  await assert.rejects(t.h.saveMyProfile(fan, { handle: 'grave.kid', name: 'Fan' }), /taken/);
  await t.h.saveMyProfile(fan, { handle: 'fanboy', name: 'Fan Boy' });
  // Top 8 by handle; unknown handles are refused; changing a handle frees the old one
  await assert.rejects(t.h.saveMyProfile(seller, { ...base, top8: 'fanboy nobodyhere' }), /no one called @nobodyhere/);
  await t.h.saveMyProfile(seller, { ...base, handle: 'gravekid', top8: '@fanboy, @gravekid' });
  assert.equal(t.db.read('handles/grave.kid'), undefined);
  assert.deepEqual(t.db.read('profiles/sel').top8, ['fan']);
  assert.deepEqual((await t.h.myProfile(seller)).profile.top8, ['fanboy']);
  // profile song must be the seller's own beat or song
  await assert.rejects(t.h.saveMyProfile(seller, { ...base, handle: 'gravekid', songId: 'nope' }), /own beats or songs/);
  await t.h.connectShopify(seller, SHOP);
  await t.h.connectOnboard(seller);
  await t.h.syncAccount({ id: 'acct_1', details_submitted: true, charges_enabled: true, metadata: { richgxth_uid: 'sel' } });
  const { id } = await t.h.saveListing(seller, beat);
  assert.equal(t.db.read(`listings/${id}`).sellerHandle, 'gravekid');
  assert.equal(t.db.read('listings/shp_sel_1').sellerHandle, 'gravekid');
  await t.h.saveMyProfile(seller, { ...base, handle: 'gravekid', songId: id, top8: 'fanboy' });
  // pictures
  await assert.rejects(t.h.saveProfileImage(seller, { kind: 'avatar', dataUrl: 'data:text/html;base64,PGI+' }), /didn’t come through/);
  await assert.rejects(t.h.saveProfileImage(seller, { kind: 'avatar', dataUrl: 'data:image/png;base64,' + 'A'.repeat(130000) }), /too big/);
  await t.h.saveProfileImage(seller, { kind: 'avatar', dataUrl: 'data:image/png;base64,iVBORw0KGgo=' });
  assert.deepEqual(await t.h.profileImage('sel', 'avatar'), { type: 'image/png', base64: 'iVBORw0KGgo=' });
  assert.equal(await t.h.profileImage('sel', 'banner'), null);
  // the public page
  const pub = await t.h.publicProfile('@GraveKid');
  assert.equal(pub.name, 'Grave Kid');
  assert.equal(pub.seller.position, 'Rapper');
  assert.equal(pub.song.id, id);
  assert.ok(pub.avatarV);
  assert.deepEqual(pub.top8.map(x => [x.handle, x.position]), [['fanboy', null]]);
  assert.ok(pub.listings.some(l => l.id === id));
  assert.equal(JSON.stringify(pub).includes('fileKey'), false);
  assert.equal(JSON.stringify(pub).includes('stripeAccountId'), false);
  assert.equal(await t.h.publicProfile('nobody'), null);
  const fanPage = await t.h.publicProfile('fanboy');
  assert.equal(fanPage.seller, null);
  // me() carries the handle
  assert.equal((await t.h.me(seller)).profile.handle, 'gravekid');
});

test('comment walls: post, slow down, turn off, delete by owner/writer/admin', async () => {
  let clock = Date.parse('2026-12-16T12:00:00Z');
  const t = setup({ now: () => clock });
  const fan = { uid: 'fan', name: 'Fan', email: 'fan@x.test', emailVerified: true };
  const other = { uid: 'oth', name: 'Other', email: 'o@x.test', emailVerified: true };
  await t.h.saveMyProfile(seller, { handle: 'gravekid', name: 'Grave Kid' });
  await t.h.saveMyProfile(fan, { handle: 'fanboy', name: 'Fan Boy' });
  await assert.rejects(t.h.postComment(fan, { handle: 'gravekid', text: '   ' }), /Write something/);
  await assert.rejects(t.h.postComment(fan, { handle: 'gravekid', text: 'x'.repeat(501) }), /500/);
  await assert.rejects(t.h.postComment(fan, { handle: 'ghost', text: 'hi' }), /doesn’t exist/);
  const c1 = await t.h.postComment(fan, { handle: 'gravekid', text: 'thanks for the add <3' });
  assert.equal(c1.authorHandle, 'fanboy');
  await assert.rejects(t.h.postComment(fan, { handle: 'gravekid', text: 'again' }), /Slow down/);
  clock += 30e3;
  const c2 = await t.h.postComment(other, { handle: 'gravekid', text: 'first!' });
  assert.equal(c2.authorName, 'Other');
  const page = await t.h.publicProfile('gravekid');
  assert.deepEqual(page.comments.map(c => c.text), ['first!', 'thanks for the add <3']);
  // only the owner, the writer or an admin can delete
  await assert.rejects(t.h.deleteComment(other, { id: c1.id }), /Only the profile owner/);
  await t.h.deleteComment(fan, { id: c1.id });
  await t.h.deleteComment(seller, { id: c2.id });
  assert.equal((await t.h.publicProfile('gravekid')).comments.length, 0);
  // the owner can turn comments off
  await t.h.saveMyProfile(seller, { handle: 'gravekid', name: 'Grave Kid', commentsOn: false });
  clock += 30e3;
  await assert.rejects(t.h.postComment(fan, { handle: 'gravekid', text: 'hello?' }), /turned off/);
});

test('stats: views, plays and sales by day, best sellers and conversion', async () => {
  const clock = Date.parse('2026-12-16T12:00:00Z');
  const t = setup({ now: () => clock });
  await t.h.saveMyProfile(seller, { handle: 'gravekid', name: 'Grave Kid' });
  assert.equal(await t.h.hit('sel', 'view'), true);
  await t.h.hit('sel', 'view'); await t.h.hit('sel', 'play');
  assert.equal(await t.h.hit('nobody', 'view'), false);
  assert.equal(await t.h.hit('sel', 'hack'), false);
  t.db.put('orders/o1', { sellerId: 'sel', status: 'paid', paidAt: clock - 3600e3, total: 3000, fee: 450, split: { seller: 2550 }, lines: [{ id: 'b1', title: 'Coffin Bounce', type: 'beat', qty: 1, price: 3000 }] });
  t.db.put('orders/o2', { sellerId: 'sel', status: 'shipped', paidAt: clock - 3 * 864e5, total: 5000, fee: 750, lines: [{ id: 't1', title: 'Grave Tee', type: 'merch', qty: 2, price: 2500 }] });
  t.db.put('orders/o3', { sellerId: 'sel', status: 'pending', createdAt: clock, total: 999, fee: 0, lines: [{ id: 'x', qty: 1, price: 999 }] });
  t.db.put('orders/o4', { sellerId: 'other', status: 'paid', paidAt: clock, total: 100, fee: 0, lines: [] });
  const s = await t.h.myStats(seller, { days: 7 });
  assert.equal(s.series.length, 7);
  assert.equal(s.series.at(-1).day, '2026-12-16');
  assert.deepEqual([s.series.at(-1).views, s.series.at(-1).plays, s.series.at(-1).revenue], [2, 1, 2550]);
  assert.deepEqual(s.period, { revenue: 2550 + 4250, units: 3, orders: 2, views: 2, plays: 1, conversion: 1 });
  assert.deepEqual(s.best.map(b => [b.title, b.units]), [['Grave Tee', 2], ['Coffin Bounce', 1]]);
});

test('home: Artist of the Month by items sold last month, the race, trending, admin pick and roster', async () => {
  const clock = Date.parse('2026-12-17T16:00:00Z');
  const t = setup({ now: () => clock });
  const fan = { uid: 'fan', name: 'Fan', email: 'fan@x.test', emailVerified: true };
  const p2 = { uid: 'p2', name: 'Two', email: 'two@x.test', emailVerified: true };
  await t.h.saveMyProfile(seller, { handle: 'gravekid', name: 'Grave Kid' });
  await t.h.saveMyProfile(p2, { handle: 'ghost', name: 'Ghost' });
  await t.h.saveMyProfile(fan, { handle: 'fanboy', name: 'Fan Boy' });
  t.db.put('users/p2', { seller: { status: 'approved', type: 'producer', position: 'Producer', with: 'Grave Gang', approvedAt: 1 } });
  t.db.put('applications/sel', { status: 'approved' });
  t.db.put('applications/p2', { status: 'approved' });
  const order = (id, sellerId, when, units, extra = {}) => t.db.put(`orders/${id}`, { sellerId, status: 'paid', paidAt: Date.parse(when), total: 1000, fee: 150, lines: [{ id: `${sellerId}-item`, qty: units }], ...extra });
  // November (last month, Chicago time): Ghost sells 3 items in 2 orders, Grave Kid 4 items in 1 order
  order('n1', 'p2', '2026-11-03T12:00:00Z', 1);
  order('n2', 'p2', '2026-11-20T12:00:00Z', 2);
  order('n3', 'sel', '2026-11-10T12:00:00Z', 4);
  order('n4', 'official', '2026-11-11T12:00:00Z', 50, { official: true });
  // just after midnight Dec 1 UTC is still Nov 30 in Chicago, so Ghost ties at 4 items and wins on more orders
  order('n5', 'p2', '2026-12-01T03:00:00Z', 1);
  // December so far
  order('d1', 'sel', '2026-12-15T12:00:00Z', 4);
  order('d2', 'p2', '2026-12-16T12:00:00Z', 1);
  t.db.put('orders/d3', { sellerId: 'p2', status: 'pending', createdAt: clock, lines: [{ id: 'x', qty: 9 }] });
  const home = await t.h.publicHome();
  assert.equal(home.lastMonth, '2026-11');
  assert.equal(home.artistOfMonth.handle, 'ghost');
  assert.equal(home.artistOfMonth.units, 4);
  assert.equal(home.artistOfMonth.position, 'Producer');
  assert.deepEqual(home.race.map(r => [r.handle, r.units]), [['gravekid', 4], ['ghost', 1]]);
  assert.deepEqual(home.trending.map(x => [x.id, x.units]), [['sel-item', 4], ['p2-item', 1]]);
  assert.deepEqual(home.roster, []);
  // admins can pick someone else for last month, and clear it
  await assert.rejects(t.h.setArtistOfMonth(seller, { handle: 'gravekid' }), /Admins only/);
  await assert.rejects(t.h.setArtistOfMonth(admin, { handle: 'nobody' }), /no one called/);
  await t.h.setArtistOfMonth(admin, { handle: '@gravekid' });
  const picked = await t.h.publicHome();
  assert.equal(picked.artistOfMonth.handle, 'gravekid');
  assert.equal(picked.artistOfMonth.picked, true);
  await t.h.setArtistOfMonth(admin, { handle: '' });
  assert.equal((await t.h.publicHome()).artistOfMonth.handle, 'ghost');
  const info = await t.h.adminHome(admin);
  assert.deepEqual(info.lastBoard.map(x => x.handle), ['ghost', 'gravekid']);
  // the roster, in order, by handle
  await assert.rejects(t.h.setRoster(seller, { handles: ['ghost'] }), /Admins only/);
  await assert.rejects(t.h.setRoster(admin, { handles: ['ghost', 'nobody'] }), /no one called @nobody/);
  const ro = await t.h.setRoster(admin, { handles: ['@ghost', 'gravekid', 'ghost'] });
  assert.deepEqual(ro.roster.map(x => x.handle), ['ghost', 'gravekid']);
  const r2 = (await t.h.publicHome()).roster;
  assert.deepEqual(r2.map(x => [x.handle, x.with, x.position]), [['ghost', 'Grave Gang', 'Producer'], ['gravekid', 'Independent', 'Rapper']]);
  // the artist directory: approved sellers with profiles only (fans aren't listed)
  const dir = await t.h.publicArtists();
  assert.deepEqual(dir.artists.map(a => a.handle).sort(), ['ghost', 'gravekid']);
  assert.equal(JSON.stringify(dir).includes('@x.test'), false);
});

test('bundles: own items only, cheaper than apart, sizes per item, library and Shopify get the items inside', async () => {
  const t = setup();
  await t.h.connectShopify(seller, SHOP);
  await t.h.connectOnboard(seller);
  await t.h.syncAccount({ id: 'acct_1', details_submitted: true, charges_enabled: true, metadata: { richgxth_uid: 'sel' } });
  const { id: beatId } = await t.h.saveListing(seller, beat);
  const tee = t.db.read('listings/shp_sel_1');
  const teePrice = tee.prices?.S ?? tee.price;
  const pack = { title: 'Starter Pack', price: 4500, description: 'tee + beat', items: ['shp_sel_1', beatId] };
  const fan = { uid: 'fan', name: 'Fan', email: 'fan@x.test', emailVerified: true };
  await assert.rejects(t.h.saveBundle(fan, pack), /Apply to sell first/);
  await assert.rejects(t.h.saveBundle(seller, { ...pack, items: [beatId] }), /at least 2/);
  await assert.rejects(t.h.saveBundle(seller, { ...pack, price: teePrice + 3000 }), /cost less/);
  t.db.put('listings/other', { type: 'beat', title: 'Not mine', price: 1000, sellerId: 'p2', active: true });
  await assert.rejects(t.h.saveBundle(seller, { ...pack, items: ['shp_sel_1', 'other'] }), /your own items/);
  const { id, active } = await t.h.saveBundle(seller, pack);
  assert.equal(active, true);
  const b = t.db.read(`listings/${id}`);
  assert.equal(b.type, 'bundle');
  assert.equal(b.worth, teePrice + 3000);
  assert.equal(b.sellerHandle, null);
  await assert.rejects(t.h.saveBundle(seller, { ...pack, items: [id, beatId] }), /another bundle/);
  // checkout: a size for the tee, the bundle price, the fee on the bundle price
  await assert.rejects(t.h.checkout(buyer, { items: [{ id }] }), /Pick a size for “Grave Tee” in “Starter Pack”/);
  await assert.rejects(t.h.checkout(buyer, { items: [{ id, sizes: { shp_sel_1: 'M' } }] }), /sold out/);
  await assert.rejects(t.h.checkout(buyer, { items: [{ id, sizes: { shp_sel_1: 'S' } }, { id: beatId }] }), /in your cart twice/);
  const r = await t.h.checkout(buyer, { items: [{ id, sizes: { shp_sel_1: 'S' }, qty: 3 }] });
  const s = t.stripe.calls.sessions.at(-1);
  assert.equal(s.line_items.length, 1);
  assert.equal(s.line_items[0].quantity, 1); // has a beat in it, so one per order
  assert.equal(s.line_items[0].price_data.unit_amount, 4500);
  assert.match(s.line_items[0].price_data.product_data.name, /Starter Pack \(Grave Tee S\)/);
  assert.equal(s.payment_intent_data.application_fee_amount, 675);
  assert.ok(s.shipping_address_collection);
  // paid: the beat lands in the library, sold counts go up, Shopify gets the tee and the beat
  await t.h.handleEvent({ type: 'checkout.session.completed', account: 'acct_1', data: { object: { id: s.id, payment_status: 'paid', amount_total: 4500, metadata: s.metadata, collected_information: { shipping_details: { name: 'Fan Club', address: { line1: '1 Grave St', city: 'X', state: 'IL', postal_code: '60601', country: 'US' } } } } } });
  assert.ok(t.db.read(`purchases/buyer_${beatId}`) || t.db.read(`purchases/${buyer.uid}_${beatId}`));
  assert.equal(t.db.read(`listings/${id}`).sold, 1);
  assert.equal(t.db.read(`listings/${beatId}`).sold, 1);
  assert.equal(t.db.read('listings/shp_sel_1').sold, 1);
  const so = t.shop.orders.at(-1).order;
  assert.deepEqual(so.lineItems.map(x => x.variantId), ['gid://shopify/ProductVariant/11', 'gid://shopify/ProductVariant/31']);
  assert.equal(so.lineItems.reduce((n, x) => n + Math.round(Number(x.priceSet.shopMoney.amount) * 100) * x.quantity, 0), 4500);
  assert.equal(t.db.read(`orders/${r.orderId}`).shopify.status, 'sent');
  // buying the bundle again: the beat is already owned
  await assert.rejects(t.h.checkout(buyer, { items: [{ id, sizes: { shp_sel_1: 'S' } }] }), /already own “Coffin Bounce”, which is in “Starter Pack”/);
  // a bundle whose item comes down can't be bought
  await t.h.setListed(seller, { id: beatId, listed: false });
  await assert.rejects(t.h.checkout(fan, { items: [{ id, sizes: { shp_sel_1: 'S' } }] }), /Something in “Starter Pack” isn’t for sale/);
});

test('earnings: every paid sale split into artist, owner and RichGXTH, with older orders estimated', async () => {
  const t = setup();
  t.db.put('orders/a', { status: 'paid', paidAt: Date.parse('2026-12-20T12:00:00Z'), sellerId: 'sel', sellerName: 'Grave Kid', total: 10000, fee: 1500, split: { fee: 1500, seller: 8500, owner: 150, richgxth: 1350 }, lines: [{ title: 'Tee', qty: 2 }] });
  t.db.put('orders/b', { status: 'paid', paidAt: Date.parse('2026-12-21T12:00:00Z'), official: true, total: 10000, fee: 0, lines: [{ title: 'Crown Hoodie', qty: 1 }] });
  t.db.put('orders/c', { status: 'paid', paidAt: Date.parse('2026-12-01T12:00:00Z'), sellerId: 'sel', sellerName: 'Grave Kid', total: 2000, fee: 100, lines: [{ title: 'Old Beat', qty: 1 }] });
  t.db.put('orders/d', { status: 'pending', total: 999, lines: [] });
  await assert.rejects(t.h.adminEarnings(seller), /Admins only/);
  const e = await t.h.adminEarnings(admin);
  assert.deepEqual(e.rows.map(r => r.id), ['b', 'a', 'c']);
  assert.deepEqual(e.rows.map(r => [r.seller, r.owner, r.richgxth, r.estimated]), [[0, 1000, 9000, true], [8500, 150, 1350, false], [1900, 10, 90, true]]);
  assert.equal(e.rows[1].items, '2 × Tee');
});

test('single-cart checkout: switch over, one payment for several sellers, transfers out', async () => {
  // can't switch on without RichGXTH's own Stripe key
  await assert.rejects(setup().h.setCheckoutMode(admin, { mode: 'cart' }), /RICHGXTH_STRIPE_SECRET_KEY/);
  const cart = makeStripe();
  const t = setup({ cartStripe: cart });
  const sel2 = { uid: 'sel2', name: 'Bone Saw', email: 'b@x.test', emailVerified: true };
  t.db.put('users/sel2', { seller: { status: 'approved', type: 'producer' } });
  const live = async (u, n) => {
    await t.h.connectShopify(u, { ...SHOP, domain: n === 1 ? SHOP.domain : 'bone-saw.myshopify.com' });
    await t.h.connectOnboard(u);
    await t.h.syncAccount({ id: 'acct_' + n, details_submitted: true, charges_enabled: true, metadata: { richgxth_uid: u.uid } });
    return (await t.h.saveListing(u, { ...beat, title: 'Beat ' + n, previewKey: `pub/${u.uid}/a.mp3`, fileKey: `priv/${u.uid}/a.wav` })).id;
  };
  const a = await live(seller, 1), b = await live(sel2, 2);
  assert.equal(t.db.read(`listings/${a}`).active, true);
  await assert.rejects(t.h.setCheckoutMode(seller, { mode: 'cart' }), /Admins only/);
  const sw = await t.h.setCheckoutMode(admin, { mode: 'cart' });
  assert.deepEqual([sw.mode, sw.ready], ['cart', 0]);
  // sellers go offline until they set up payouts on RichGXTH's account
  assert.equal(t.db.read(`listings/${a}`).active, false);
  const m = await t.h.me(seller);
  assert.deepEqual([m.payoutsReady, m.payoutsMoved, m.hasPayouts, m.checkoutMode], [false, true, false, 'cart']);
  assert.equal((await t.h.publicSettings()).checkoutMode, 'cart');
  for (const [u, n] of [[seller, 11], [sel2, 12]]) {
    await t.h.connectOnboard(u);
    await t.h.syncAccount({ id: cart.calls.accounts.length && 'acct_c' + n, details_submitted: true, payouts_enabled: true, metadata: { richgxth_uid: u.uid } }, 'cart');
  }
  assert.deepEqual(cart.calls.accounts[0].capabilities, { transfers: { requested: true } });
  assert.equal(cart.calls.accounts[0].controller.losses.payments, 'application');
  assert.equal(t.db.read(`listings/${a}`).active, true);
  assert.equal(t.db.read('users/sel').stripeAccountId, 'acct_1'); // the old account is kept
  // the owner's cut goes to the admin's payout account, which isn't set up yet
  await t.h.setOwnerPayout(admin);
  // one payment for both sellers
  await assert.rejects(t.h.checkout(seller, { items: [{ id: a }, { id: b }] }), /your own listing/);
  const r = await t.h.checkout(buyer, { items: [{ id: a }, { id: b }] });
  const s = cart.calls.sessions.at(-1);
  assert.equal(s.line_items.length, 2);
  assert.equal(s.payment_intent_data.transfer_group, r.orderId);
  assert.equal(s.payment_intent_data.application_fee_amount, undefined);
  assert.equal(s._account, undefined);
  assert.equal(t.stripe.calls.sessions.length, 0); // nothing on the old account
  const c = t.db.read(`carts/${r.orderId}`);
  assert.equal(c.orderIds.length, 2);
  assert.equal(c.total, 6000);
  const o1 = t.db.read(`orders/${c.orderIds[0]}`);
  assert.deepEqual(o1.transfers, { seller: { uid: 'sel', amount: 2550, status: 'planned' }, owner: { uid: 'adm', amount: 45, status: 'planned' } });
  // paid: the old account's webhook ignores it; RichGXTH's handles it once
  const ev = { type: 'checkout.session.completed', data: { object: { id: s.id, payment_status: 'paid', payment_intent: 'pi_9', amount_total: 6000, metadata: s.metadata } } };
  assert.equal(await t.h.handleEvent(ev), 'ignored');
  assert.equal(await t.h.handleEvent(ev, 'cart'), 'paid');
  assert.equal(await t.h.handleEvent(ev, 'cart'), 'duplicate');
  assert.equal(t.db.read(`orders/${c.orderIds[1]}`).status, 'paid');
  assert.ok(t.db.read(`purchases/buy_${b}`));
  assert.equal(cart.calls.transfers.length, 2);
  assert.deepEqual(cart.calls.transfers.map(x => [x.amount, x.destination, x.source_transaction, x._key]),
    [[2550, 'acct_c11', 'ch_pi_9', `tr_${c.orderIds[0]}_seller`], [2550, 'acct_c12', 'ch_pi_9', `tr_${c.orderIds[1]}_seller`]]);
  let o = t.db.read(`orders/${c.orderIds[0]}`);
  assert.deepEqual([o.transfers.seller.status, o.transfers.owner.status, o.transfersDone], ['sent', 'waiting', false]);
  // the admin sets up their payout account: the owner's cut goes out
  await t.h.connectOnboard(admin);
  cart.calls.failTransfers = true;
  await t.h.syncAccount({ id: 'acct_cadm', details_submitted: true, payouts_enabled: true, metadata: { richgxth_uid: 'adm' } }, 'cart');
  o = t.db.read(`orders/${c.orderIds[0]}`);
  assert.equal(o.transfers.owner.status, 'failed');
  assert.match(o.transfers.owner.note, /Insufficient/);
  cart.calls.failTransfers = false;
  await assert.rejects(t.h.retryTransfers(seller, {}), /Admins only/);
  const rt = await t.h.retryTransfers(admin, {});
  assert.equal(rt.tried, 2);
  assert.equal(cart.calls.transfers.length, 4);
  o = t.db.read(`orders/${c.orderIds[0]}`);
  assert.deepEqual([o.transfers.owner.status, o.transfers.owner.destination, o.transfersDone], ['sent', 'acct_cadm', true]);
  const e = await t.h.adminEarnings(admin);
  assert.equal(e.rows[0].transfers.seller.status, 'sent');
  // switching back puts the old accounts back in charge
  await t.h.setCheckoutMode(admin, { mode: 'direct' });
  assert.equal(t.db.read('users/sel').payoutsReady, true);
  assert.equal(t.db.read(`listings/${a}`).active, true);
});

test('single-cart checkout: a seller who isn’t set up blocks checkout; an expired cart expires its orders', async () => {
  const cart = makeStripe();
  const t = setup({ cartStripe: cart });
  await t.h.connectShopify(seller, SHOP);
  await t.h.connectOnboard(seller);
  await t.h.syncAccount({ id: 'acct_1', details_submitted: true, charges_enabled: true, metadata: { richgxth_uid: 'sel' } });
  const { id } = await t.h.saveListing(seller, beat);
  await t.h.setCheckoutMode(admin, { mode: 'cart' });
  t.db.put(`listings/${id}`, { ...t.db.read(`listings/${id}`), active: true }); // a stale live listing
  await assert.rejects(t.h.checkout(buyer, { items: [{ id }] }), /can’t take payments/);
  await t.h.syncAccount({ id: 'acct_c', details_submitted: true, payouts_enabled: true, metadata: { richgxth_uid: 'sel' } }, 'cart');
  const r = await t.h.checkout(buyer, { items: [{ id }] });
  const s = cart.calls.sessions.at(-1);
  assert.equal(await t.h.handleEvent({ type: 'checkout.session.expired', data: { object: { id: s.id, metadata: s.metadata } } }, 'cart'), 'expired');
  const c = t.db.read(`carts/${r.orderId}`);
  assert.equal(c.status, 'expired');
  assert.equal(t.db.read(`orders/${c.orderIds[0]}`).status, 'expired');
  // no owner chosen: the owner's cut waits
  const r2 = await t.h.checkout(buyer, { items: [{ id }] });
  const s2 = cart.calls.sessions.at(-1);
  await t.h.handleEvent({ type: 'checkout.session.completed', data: { object: { id: s2.id, payment_status: 'paid', payment_intent: 'pi_2', metadata: s2.metadata } } }, 'cart');
  const o = t.db.read(`orders/${t.db.read(`carts/${r2.orderId}`).orderIds[0]}`);
  assert.deepEqual([o.transfers.seller.status, o.transfers.owner.status, o.transfers.owner.note], ['sent', 'waiting', 'no owner payout account chosen yet']);
});

test('upcoming shows: admins add them with their own links; everyone sees what’s coming', async () => {
  const t = setup({ now: () => Date.UTC(2026, 11, 24) });
  const at = Date.UTC(2027, 0, 10, 2);
  await assert.rejects(t.h.saveShow(seller, { title: 'X', at }), /admins/);
  await assert.rejects(t.h.saveShow(admin, { title: '', at }), /name/);
  await assert.rejects(t.h.saveShow(admin, { title: 'Old', at: Date.UTC(2026, 11, 1) }), /passed/);
  await assert.rejects(t.h.saveShow(admin, { title: 'Bad', at, url: 'javascript:alert(1)' }), /link/);
  const { id } = await t.h.saveShow(admin, { title: 'Dead Bunnies live', at, venue: 'The Basement', city: 'Austin, TX', url: 'tix.example.com/db', linkLabel: 'RSVP' });
  await t.h.saveShow(admin, { title: 'Earlier one', at: at - 864e5 * 3 });
  t.db.put('shows/gone', { title: 'Last month', at: Date.UTC(2026, 10, 1) });
  const list = await t.h.publicShows();
  assert.deepEqual(list.map(s => s.title), ['Earlier one', 'Dead Bunnies live']);
  assert.deepEqual([list[1].url, list[1].linkLabel, list[1].venue, list[0].url, list[0].linkLabel], ['https://tix.example.com/db', 'RSVP', 'The Basement', '', 'Tickets']);
  await t.h.saveShow(admin, { id, title: 'Dead Bunnies live', at, url: 'https://new.example.com' });
  assert.equal(t.db.read(`shows/${id}`).url, 'https://new.example.com/');
  await t.h.deleteShow(admin, { id });
  assert.equal((await t.h.publicShows()).length, 1);
});

test('security: one account per store, upload limits, safe ids, official stays official, odd keys', async () => {
  const t = setup({ now: () => Date.UTC(2026, 11, 24, 12) });
  const sel2 = { uid: 'sel2', name: 'Bone Saw', email: 'b@x.test', emailVerified: true };
  t.db.put('users/sel2', { seller: { status: 'approved', type: 'producer' } });
  // someone else's store can't be connected
  await t.h.connectShopify(seller, SHOP);
  await assert.rejects(t.h.connectShopify(sel2, SHOP), /already connected to another RichGXTH account/);
  await assert.rejects(t.h.connectShopify(admin, { ...SHOP, official: true }), /already connected/);
  await t.h.connectShopify(seller, SHOP); // reconnecting your own is fine
  await t.h.disconnectShopify(seller);
  await t.h.connectShopify(sel2, SHOP); // released on disconnect
  // switching stores frees the old one
  await t.h.connectShopify(sel2, { ...SHOP, domain: 'bone-saw.myshopify.com' });
  await t.h.connectShopify(seller, SHOP);
  // uploads: approved sellers only, with a daily limit
  await assert.rejects(t.h.allowUpload(buyer, 1000), /Apply to sell first/);
  assert.equal(await t.h.allowUpload(seller, 1000), true);
  await assert.rejects(t.h.allowUpload(seller, 3e9), /upload limit/);
  // ids from requests can't point into other collections
  await assert.rejects(t.h.downloadLink(buyer, { listingId: 'x/../../users/sel' }), /doesn’t exist/);
  await assert.rejects(t.h.markShipped(seller, { orderId: 'a/b' }), /doesn’t exist/);
  await assert.rejects(t.h.deleteComment(buyer, { id: '' }), /doesn’t exist/);
  // editing an official beat keeps it official even if the form leaves the flag off
  await t.h.connectShopify(admin, OFFICIAL_SHOP);
  t.db.put('media/pub/adm/a.mp3', {}); t.db.put('media/priv/adm/a.wav', {});
  const { id } = await t.h.saveListing(admin, { ...beat, official: true, previewKey: 'pub/adm/a.mp3', fileKey: 'priv/adm/a.wav' });
  await t.h.saveListing(admin, { ...beat, id, title: 'Renamed', previewKey: undefined, fileKey: undefined });
  assert.equal(t.db.read(`listings/${id}`).official, true);
  // a seller can't sneak the official flag onto their own listing by editing
  const mine = await t.h.saveListing(seller, beat);
  await t.h.saveListing(seller, { ...beat, id: mine.id, official: true });
  assert.equal(t.db.read(`listings/${mine.id}`).official, false);
  // built-in object names aren't valid choices
  assert.match(L.checkTheme({ font: 'constructor' }).error, /fonts/);
  assert.match(L.checkTheme({ pattern: '__proto__' }).error, /backgrounds/);
  assert.match(L.checkProfileImage('toString', 'data:image/png;base64,AAAA').error, /Unknown/);
  assert.ok(L.checkApplication({ type: 'constructor', position: 'rapper', name: 'X' }).error);
});
