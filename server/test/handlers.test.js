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

function setup() {
  const db = makeDb(), stripe = makeStripe();
  const media = { head: async k => !k.includes('missing') };
  const sign = async t => 'sig' + t.length;
  // fake Shopify Storefront API: good-token works, anything else is refused
  const shopFetch = async (url, opts) => {
    const tok = opts.headers['X-Shopify-Storefront-Access-Token'];
    if (url.includes('nostore')) return { ok: false, status: 404, json: async () => ({}) };
    if (tok !== 'goodtoken1234567890') return { ok: false, status: 401, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ data: { shop: { name: 'Grave Goods' } } }) };
  };
  const h = makeHandlers({ db, stripe, FieldValue, appUrl: 'https://burrow.test', adminEmails: 'boss@x.test', media, sign, fetch: shopFetch });
  return { db, stripe, h };
}
const SHOP = { domain: 'grave-goods.myshopify.com', token: 'goodtoken1234567890' };
const beat = { type: 'beat', title: 'Coffin Bounce', price: 3000, bpm: 140, musicKey: 'F#m', previewKey: 'pub/sel/a.mp3', fileKey: 'priv/sel/a.wav' };
const tee = { type: 'merch', title: 'Burrow Tee', price: 2500, sizes: 'S,M,L', stock: 2 };

test('fee is 5% on community items and 0 on official drops', () => {
  assert.equal(L.feeFor(3000, false), 150);
  assert.equal(L.feeFor(3333, false), 167);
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
  assert.deepEqual(stripe.calls.accounts[0].metadata, { burrow_uid: 'sel', app: 'burrow' });
  assert.equal(stripe.calls.accounts[0].controller.losses.payments, 'stripe');
  const s = await h.saveListing(seller, beat);
  assert.equal(s.active, false);
  assert.equal(s.needsPayouts, true);
  assert.equal(db.read(`listingsPrivate/${s.id}`).fileKey, 'priv/sel/a.wav');
  await h.handleEvent({ type: 'account.updated', data: { object: { id: 'acct_1', details_submitted: true, charges_enabled: true, metadata: { burrow_uid: 'sel' } } } });
  assert.equal(db.read(`listings/${s.id}`).active, true);
  assert.equal(db.read('users/sel').payoutsReady, true);
});

test('Nightdrive account updates on the shared Stripe account are ignored', async () => {
  const { db, h } = setup();
  assert.equal(await h.handleEvent({ type: 'account.updated', data: { object: { id: 'acct_9', metadata: { uid: 'sel' } } } }), 'ignored');
  assert.equal(db.read('users/sel'), undefined);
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
  await t.h.connectShopify(admin, { ...SHOP, official: true });
  await t.h.connectOnboard(seller);
  await t.h.syncAccount({ id: 'acct_1', details_submitted: true, charges_enabled: true, metadata: { burrow_uid: 'sel' } });
}

test('community checkout: charged on the seller account with a 5% fee, then download unlocks', async () => {
  const t = setup();
  await liveSeller(t);
  const { id } = await t.h.saveListing(seller, beat);
  const r = await t.h.checkout(buyer, { items: [{ id }] });
  const s = t.stripe.calls.sessions[0];
  assert.equal(s._account, 'acct_1');
  assert.equal(s.payment_intent_data.application_fee_amount, 150);
  assert.equal(s.metadata.app, 'burrow');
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

test('official drop: platform account, no fee, shipping collected, stock goes down', async () => {
  const t = setup();
  await t.h.connectShopify(admin, { ...SHOP, official: true });
  const { id } = await t.h.saveListing(admin, { ...tee, official: true });
  assert.equal(t.db.read(`listings/${id}`).active, true);
  await assert.rejects(t.h.checkout(buyer, { items: [{ id, qty: 1 }] }), /size/);
  await assert.rejects(t.h.checkout(buyer, { items: [{ id, qty: 3, size: 'M' }] }), /Only 2 left/);
  await t.h.checkout(buyer, { items: [{ id, qty: 2, size: 'M' }] });
  const s = t.stripe.calls.sessions[0];
  assert.equal(s._account, undefined);
  assert.equal(s.payment_intent_data.application_fee_amount, undefined);
  assert.deepEqual(s.shipping_address_collection.allowed_countries, ['US', 'CA']);
  await t.h.handleEvent({ type: 'checkout.session.completed', data: { object: { id: s.id, payment_status: 'paid', amount_total: 5000, metadata: s.metadata, collected_information: { shipping_details: { name: 'Fan', address: { city: 'X' } } } } } });
  assert.equal(t.db.read(`listings/${id}`).stock, 0);
  const orders = await t.h.officialOrders(admin);
  assert.equal(orders.orders[0].shipStatus, 'to ship');
  await t.h.markShipped(admin, { orderId: orders.orders[0].id, tracking: '1Z' });
  await assert.rejects(t.h.officialOrders(buyer), /Admins/);
});

test('one seller per checkout, no buying your own stuff', async () => {
  const t = setup();
  await liveSeller(t);
  const a = await t.h.saveListing(seller, beat);
  const b = await t.h.saveListing(admin, { ...tee, official: true });
  await assert.rejects(t.h.checkout(buyer, { items: [{ id: a.id }, { id: b.id, size: 'S' }] }), /one seller/);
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
  const env = { FIREBASE_PROJECT_ID: 'p', APP_URL: 'https://burrow.test', STRIPE_WEBHOOK_SECRET: 'whsec_1' };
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

test('shopify: every listing needs a connected store; disconnecting takes listings down', async () => {
  const t = setup();
  await assert.rejects(t.h.saveListing(seller, beat), /Connect your Shopify store/);
  await assert.rejects(t.h.saveListing(admin, { ...tee, official: true }), /Connect The Burrow’s Shopify store/);
  await assert.rejects(t.h.connectShopify(seller, { domain: 'grave-goods.myshopify.com', token: 'shpat_abcdefghijklmnop1234' }), /Admin token/);
  await assert.rejects(t.h.connectShopify(seller, { domain: 'grave.com', token: 'goodtoken1234567890' }), /myshopify\.com/);
  await assert.rejects(t.h.connectShopify(seller, { ...SHOP, token: 'wrongtoken123456789' }), /didn’t accept/);
  await assert.rejects(t.h.connectShopify(seller, { domain: 'nostore.myshopify.com', token: 'goodtoken1234567890' }), /No Shopify store/);
  await assert.rejects(t.h.connectShopify(buyer, { ...SHOP, official: true }), /admins/);
  const info = await t.h.connectShopify(seller, { domain: 'https://Grave-Goods.myshopify.com/admin', token: 'goodtoken1234567890' });
  assert.equal(info.domain, 'grave-goods.myshopify.com');
  assert.equal(info.shopName, 'Grave Goods');
  assert.equal(t.db.read('usersPrivate/sel').shopifyToken, 'goodtoken1234567890');
  assert.equal((await t.h.me(seller)).shopify.shopName, 'Grave Goods');
  await t.h.connectOnboard(seller);
  await t.h.syncAccount({ id: 'acct_1', details_submitted: true, charges_enabled: true, metadata: { burrow_uid: 'sel' } });
  const { id } = await t.h.saveListing(seller, beat);
  assert.equal(t.db.read(`listings/${id}`).active, true);
  await t.h.disconnectShopify(seller);
  assert.equal(t.db.read(`listings/${id}`).active, false);
  await t.h.connectShopify(seller, SHOP);
  assert.equal(t.db.read(`listings/${id}`).active, true);
  await t.h.connectShopify(admin, { ...SHOP, official: true });
  const off = await t.h.saveListing(admin, { ...tee, official: true });
  assert.equal(t.db.read(`listings/${off.id}`).active, true);
  assert.equal((await t.h.me(admin)).officialShop.domain, 'grave-goods.myshopify.com');
  await t.h.disconnectShopify(admin, { official: true });
  assert.equal(t.db.read(`listings/${off.id}`).active, false);
});
