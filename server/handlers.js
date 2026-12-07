// The Burrow's server logic (money and anything sellers can't be trusted to write themselves).
// Called by app.js. Browsers never write listings, orders or purchases directly: only this code does,
// with a service account, and firestore.rules blocks browsers from those collections.
//
// Payments use Stripe Connect on the shared Nightdrive Stripe account:
//  - community items are charged on the seller's own Express account (Stripe covers losses there),
//    with the 5% platform fee taken automatically as an application fee;
//  - official Burrow drops are charged on the platform account itself, with no fee.
// The same Stripe account also serves Nightdrive, so everything here is tagged app=burrow and
// events without that tag are ignored (and Nightdrive ignores ours).
import * as L from './logic.js';

const err = (code, message) => Object.assign(new Error(message), { code });
const fail = (code, message) => { throw err(code, message); };

export function makeHandlers({ db, stripe, FieldValue, appUrl, adminEmails = '', now = () => Date.now(), media = null, sign, fetch: fetchFn = (...a) => fetch(...a) }) {
  const ts = () => FieldValue.serverTimestamp();
  const inc = n => FieldValue.increment(n);
  const get = async path => { const s = await db.doc(path).get(); return s.exists ? { id: s.id, ...s.data() } : null; };
  const admins = String(adminEmails).split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  const isAdmin = user => !!(user.emailVerified && user.email && admins.includes(user.email.toLowerCase()));
  const displayName = (u, user) => (u?.displayName || user.name || (user.email || '').split('@')[0] || 'Someone').slice(0, 40);

  // ---------- account ----------
  async function me(user) {
    const u = await get(`users/${user.uid}`);
    const out = { uid: user.uid, displayName: displayName(u, user), hasPayouts: !!u?.stripeAccountId, payoutsReady: !!u?.payoutsReady, isAdmin: isAdmin(user), shopify: u?.shopify || null };
    if (out.isAdmin) out.officialShop = (await get('config/officialShop')) || null;
    return out;
  }

  // ---------- Shopify: every listing needs a connected store (sellers: their own; official drops: The Burrow's) ----------
  // A listing is live only when it's listed, not deleted, its store is connected and (for sellers) payouts are ready.
  const liveFor = (l, { shop, payoutsReady }) => !!(l.listed && !l.deleted && shop && (l.official || payoutsReady));

  async function refreshListings(filter, state) {
    const r = await db.collection('listings').where(...filter).get();
    for (const d of r.docs) {
      const l = d.data();
      if (filter[0] === 'sellerId' && l.official) continue;
      const active = liveFor(l, state);
      if (active !== !!l.active) await d.ref.update({ active });
    }
  }

  async function verifyShop(domain, token) {
    let res;
    try {
      res = await fetchFn(`https://${domain}/api/2026-10/graphql.json`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shopify-Storefront-Access-Token': token },
        body: JSON.stringify({ query: '{ shop { name } }' }),
      });
    } catch { fail('failed-precondition', 'Couldn’t reach that Shopify store. Check the address.'); }
    if (res.status === 401 || res.status === 403) fail('invalid-argument', 'Shopify didn’t accept that token. Copy the Storefront access token again.');
    if (res.status === 404) fail('invalid-argument', 'No Shopify store at that address.');
    if (!res.ok) fail('failed-precondition', `Shopify answered ${res.status}. Try again in a minute.`);
    const body = await res.json().catch(() => ({}));
    if (body.errors?.length || !body.data?.shop?.name) fail('invalid-argument', body.errors?.[0]?.message || 'That store didn’t answer like a Shopify store.');
    return body.data.shop.name;
  }

  async function connectShopify(user, data = {}) {
    const official = !!data.official;
    if (official && !isAdmin(user)) fail('permission-denied', 'Only The Burrow’s admins can connect the official store.');
    const c = L.checkShopify(data);
    if (c.error) fail('invalid-argument', c.error);
    const shopName = await verifyShop(c.shop.domain, c.shop.token);
    const info = { domain: c.shop.domain, shopName: String(shopName).slice(0, 80), connectedAt: now() };
    if (official) {
      await db.doc('config/officialShop').set({ ...info, by: user.uid });
      await db.doc('configPrivate/officialShop').set({ token: c.shop.token });
      await refreshListings(['official', '==', true], { shop: true, payoutsReady: true });
    } else {
      await db.doc(`users/${user.uid}`).set({ shopify: info, updatedAt: ts() }, { merge: true });
      await db.doc(`usersPrivate/${user.uid}`).set({ shopifyToken: c.shop.token }, { merge: true });
      const u = await get(`users/${user.uid}`);
      await refreshListings(['sellerId', '==', user.uid], { shop: true, payoutsReady: !!u?.payoutsReady });
    }
    return info;
  }

  async function disconnectShopify(user, data = {}) {
    const official = !!data.official;
    if (official && !isAdmin(user)) fail('permission-denied', 'Only The Burrow’s admins can disconnect the official store.');
    if (official) {
      await db.doc('config/officialShop').delete();
      await db.doc('configPrivate/officialShop').delete();
      await refreshListings(['official', '==', true], { shop: false });
    } else {
      await db.doc(`users/${user.uid}`).set({ shopify: null, updatedAt: ts() }, { merge: true });
      await db.doc(`usersPrivate/${user.uid}`).set({ shopifyToken: null }, { merge: true });
      await refreshListings(['sellerId', '==', user.uid], { shop: false });
    }
    return { ok: true };
  }

  async function saveProfile(user, data = {}) {
    const name = String(data.displayName || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40);
    if (!name) fail('invalid-argument', 'Pick a name to sell under.');
    await db.doc(`users/${user.uid}`).set({ displayName: name, updatedAt: ts() }, { merge: true });
    // keep the seller name on their listings in step
    const mine = await db.collection('listings').where('sellerId', '==', user.uid).get();
    for (const d of mine.docs) if (!d.data().official) await d.ref.update({ sellerName: name });
    return me(user);
  }

  // ---------- payouts (Stripe Connect Express, Stripe covers losses) ----------
  async function connectOnboard(user) {
    const ref = db.doc(`users/${user.uid}`);
    let u = await get(`users/${user.uid}`);
    if (!u?.stripeAccountId) {
      const acct = await stripe.accounts.create({
        controller: { fees: { payer: 'account' }, losses: { payments: 'stripe' }, stripe_dashboard: { type: 'express' }, requirement_collection: 'stripe' },
        email: user.email || undefined,
        // burrow_uid, not uid: Nightdrive's webhook reads metadata.uid on the same Stripe account
        metadata: { burrow_uid: user.uid, app: 'burrow' },
        capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
        business_profile: { product_description: 'Beats, songs and merch sold on The Burrow' },
      });
      u = { ...u, stripeAccountId: acct.id, payoutsReady: false };
      await ref.set({ stripeAccountId: acct.id, payoutsReady: false, displayName: displayName(u, user), createdAt: ts() }, { merge: true });
    }
    if (u.payoutsReady) return { url: (await stripe.accounts.createLoginLink(u.stripeAccountId)).url, dashboard: true };
    const link = await stripe.accountLinks.create({
      account: u.stripeAccountId,
      refresh_url: `${appUrl}/#/sell?payouts=refresh`,
      return_url: `${appUrl}/#/sell?payouts=done`,
      type: 'account_onboarding',
    });
    return { url: link.url };
  }

  async function syncAccount(acct) {
    const uid = acct.metadata?.burrow_uid;
    if (!uid) return 'ignored';
    const ready = !!(acct.details_submitted && (acct.charges_enabled || acct.capabilities?.card_payments === 'active'));
    await db.doc(`users/${uid}`).set({ stripeAccountId: acct.id, payoutsReady: ready, updatedAt: ts() }, { merge: true });
    // listings go live (or come down) with the payout account
    const u = await get(`users/${uid}`);
    await refreshListings(['sellerId', '==', uid], { shop: !!u?.shopify, payoutsReady: ready });
    return ready;
  }

  async function payoutStatus(user) {
    const u = await get(`users/${user.uid}`);
    if (!u?.stripeAccountId) return { hasPayouts: false, payoutsReady: false };
    const acct = await stripe.accounts.retrieve(u.stripeAccountId);
    return { hasPayouts: true, payoutsReady: await syncAccount({ ...acct, metadata: { ...acct.metadata, burrow_uid: user.uid } }) };
  }

  // ---------- listings ----------
  async function checkMedia(key, prefix, label) {
    if (key == null || key === '') return null;
    key = String(key);
    if (!key.startsWith(prefix) || key.includes('..')) fail('invalid-argument', `That ${label} isn’t one of your uploads.`);
    if (media && !(await media.head(key))) fail('invalid-argument', `The ${label} didn’t finish uploading. Upload it again.`);
    return key;
  }

  async function saveListing(user, data = {}) {
    const c = L.checkListing(data);
    if (c.error) fail('invalid-argument', c.error);
    const official = !!data.official;
    if (official && !isAdmin(user)) fail('permission-denied', 'Only The Burrow’s admins can post official drops.');
    const id = data.id ? String(data.id) : null;
    const old = id ? await get(`listings/${id}`) : null;
    if (id && !old) fail('not-found', 'That listing doesn’t exist.');
    if (old && old.sellerId !== user.uid && !isAdmin(user)) fail('permission-denied', 'That isn’t your listing.');
    if (old && old.type !== c.listing.type) fail('invalid-argument', 'A listing can’t change type. Make a new one instead.');
    const owner = old ? old.sellerId : user.uid;
    const imageKey = data.imageKey !== undefined ? await checkMedia(data.imageKey, `pub/${owner}/`, 'picture') : old?.imageKey ?? null;
    const previewKey = data.previewKey !== undefined ? await checkMedia(data.previewKey, `pub/${owner}/`, 'preview') : old?.previewKey ?? null;
    const oldPriv = id ? await get(`listingsPrivate/${id}`) : null;
    const fileKey = data.fileKey !== undefined ? await checkMedia(data.fileKey, `priv/${owner}/`, 'file') : oldPriv?.fileKey ?? null;
    if (L.DIGITAL.has(c.listing.type)) {
      if (!previewKey) fail('invalid-argument', 'Upload a preview so people can listen before they buy.');
      if (!fileKey) fail('invalid-argument', 'Upload the file buyers will download.');
    }
    const u = await get(`users/${owner}`);
    const shop = official ? await get('config/officialShop') : u?.shopify;
    if (!shop) fail('failed-precondition', official ? 'Connect The Burrow’s Shopify store before posting official drops.' : 'Connect your Shopify store before you list anything.');
    const listed = data.listed !== false;
    const doc = {
      ...c.listing, official, imageKey, previewKey, listed, deleted: false,
      sellerId: owner,
      sellerName: official ? 'The Burrow' : displayName(u, owner === user.uid ? user : {}),
      active: liveFor({ listed, deleted: false, official }, { shop: true, payoutsReady: !!u?.payoutsReady }),
      updatedAt: ts(),
    };
    const ref = id ? db.doc(`listings/${id}`) : db.collection('listings').doc();
    if (old) await ref.update(doc);
    else await ref.set({ ...doc, sold: 0, createdAt: ts() });
    await db.doc(`listingsPrivate/${ref.id}`).set({ fileKey, sellerId: owner }, { merge: true });
    return { id: ref.id, active: doc.active, needsPayouts: listed && !doc.active };
  }

  async function deleteListing(user, data = {}) {
    const l = await get(`listings/${String(data.id || '')}`);
    if (!l) fail('not-found', 'That listing doesn’t exist.');
    if (l.sellerId !== user.uid && !isAdmin(user)) fail('permission-denied', 'That isn’t your listing.');
    // kept, not erased: past buyers still need their downloads
    await db.doc(`listings/${l.id}`).update({ deleted: true, listed: false, active: false, updatedAt: ts() });
    return { ok: true };
  }

  // ---------- checkout ----------
  async function checkout(user, data = {}) {
    const items = Array.isArray(data.items) ? data.items.slice(0, 30) : [];
    const ids = [...new Set(items.map(i => String(i?.id || '')).filter(Boolean))];
    const listings = {}, purchased = new Set();
    for (const id of ids) {
      const l = await get(`listings/${id}`);
      if (!l) continue;
      listings[id] = l;
      if (L.DIGITAL.has(l.type) && await get(`purchases/${user.uid}_${id}`)) purchased.add(id);
    }
    const q = L.quote(items, listings, purchased);
    if (q.error) fail('failed-precondition', q.error);
    let account = null;
    if (!q.official) {
      if (q.sellerId === user.uid) fail('failed-precondition', 'You can’t buy your own listing.');
      const seller = await get(`users/${q.sellerId}`);
      if (!seller?.stripeAccountId || !seller.payoutsReady) fail('failed-precondition', `${q.sellerName || 'This seller'} can’t take payments right now.`);
      account = seller.stripeAccountId;
    }
    const orderRef = db.collection('orders').doc();
    await orderRef.set({
      buyerId: user.uid, buyerName: user.name || '', buyerEmail: user.email || '',
      sellerId: q.sellerId, sellerName: q.sellerName, official: q.official,
      lines: q.lines, total: q.total, fee: q.fee, shipping: null, needsShipping: q.shipping,
      status: 'pending', createdAt: ts(),
    });
    const meta = { app: 'burrow', kind: 'burrow', orderId: orderRef.id, uid: user.uid, m_no: '1' };
    try {
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        line_items: q.lines.map(x => ({ quantity: x.qty, price_data: { currency: 'usd', unit_amount: x.unit, product_data: { name: x.size ? `${x.title} (${x.size})` : x.title } } })),
        ...(q.shipping ? { shipping_address_collection: { allowed_countries: ['US', 'CA'] } } : {}),
        payment_intent_data: { ...(q.official ? {} : { application_fee_amount: q.fee }), metadata: meta },
        customer_email: user.email || undefined,
        metadata: meta,
        success_url: `${appUrl}/#/library?paid=${orderRef.id}`,
        cancel_url: `${appUrl}/#/cart`,
      }, account ? { stripeAccount: account } : undefined);
      await orderRef.update({ sessionId: session.id, stripeAccount: account });
      return { url: session.url, orderId: orderRef.id };
    } catch (e) {
      await orderRef.update({ status: 'failed' });
      throw e;
    }
  }

  // ---------- Stripe webhook ----------
  async function handleEvent(event) {
    const o = event.data?.object || {};
    if (event.type === 'account.updated') return syncAccount(o);
    if (o.metadata?.app !== 'burrow') return 'ignored'; // a Nightdrive payment on the shared account
    if (event.type === 'checkout.session.expired') {
      const ord = await get(`orders/${o.metadata.orderId}`);
      if (ord?.status === 'pending') await db.doc(`orders/${ord.id}`).update({ status: 'expired' });
      return 'expired';
    }
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      if (o.payment_status !== 'paid') return 'unpaid';
      const marker = db.doc(`burrowPayments/${o.id}`);
      const first = await db.runTransaction(async tx => {
        if ((await tx.get(marker)).exists) return false;
        tx.set(marker, { orderId: o.metadata.orderId, amount: o.amount_total, paymentIntent: o.payment_intent || null, at: ts() });
        return true;
      });
      if (!first) return 'duplicate';
      return orderPaid(o, event.account || null);
    }
    return 'ignored';
  }

  async function orderPaid(o, account) {
    const ref = db.doc(`orders/${o.metadata.orderId}`);
    const ship = o.collected_information?.shipping_details || o.shipping_details || null;
    return db.runTransaction(async tx => {
      const s = await tx.get(ref);
      if (!s.exists) return 'missing';
      const order = s.data();
      const ids = [...new Set(order.lines.map(l => l.id))];
      const snaps = {};
      for (const id of ids) snaps[id] = await tx.get(db.doc(`listings/${id}`));
      for (const id of ids) {
        const snap = snaps[id];
        if (!snap.exists) continue;
        const qty = order.lines.filter(l => l.id === id).reduce((n, l) => n + l.qty, 0);
        const l = snap.data();
        const upd = { sold: inc(qty) };
        if (l.type === 'merch' && l.stock != null) upd.stock = Math.max(0, Number(l.stock) - qty);
        tx.update(db.doc(`listings/${id}`), upd);
      }
      for (const line of order.lines) {
        if (!L.DIGITAL.has(line.type)) continue;
        tx.set(db.doc(`purchases/${order.buyerId}_${line.id}`), { uid: order.buyerId, listingId: line.id, orderId: ref.id, title: line.title, type: line.type, at: ts() });
      }
      tx.update(ref, {
        status: 'paid', paidAt: ts(), paymentIntent: o.payment_intent || null, buyerEmail: o.customer_details?.email || order.buyerEmail || '',
        ...(account ? { stripeAccount: account } : {}),
        shipping: ship ? { name: ship.name || '', address: ship.address || {} } : null,
        shipStatus: order.needsShipping ? 'to ship' : null,
      });
      return 'paid';
    });
  }

  async function markShipped(user, data = {}) {
    const o = await get(`orders/${String(data.orderId || '')}`);
    if (!o) fail('not-found', 'That order doesn’t exist.');
    const mine = o.official ? isAdmin(user) : o.sellerId === user.uid;
    if (!mine) fail('permission-denied', 'That isn’t your order.');
    if (o.status !== 'paid' || !o.needsShipping) fail('failed-precondition', 'That order has nothing to ship.');
    await db.doc(`orders/${o.id}`).update({ shipStatus: 'shipped', tracking: String(data.tracking || '').trim().slice(0, 80), shippedAt: ts() });
    return { ok: true };
  }

  // Official orders are read by admins through the Worker (security rules can't see the admin list).
  async function officialOrders(user) {
    if (!isAdmin(user)) fail('permission-denied', 'Admins only.');
    const r = await db.collection('orders').where('official', '==', true).get();
    return { orders: r.docs.map(d => ({ id: d.id, ...d.data() })).filter(o => o.status === 'paid') };
  }

  // ---------- downloads ----------
  async function downloadLink(user, data = {}) {
    const id = String(data.listingId || '');
    const l = await get(`listings/${id}`);
    if (!l || !L.DIGITAL.has(l.type)) fail('not-found', 'That file doesn’t exist.');
    const owns = l.sellerId === user.uid || isAdmin(user) || !!(await get(`purchases/${user.uid}_${id}`));
    if (!owns) fail('permission-denied', 'Buy it first to download it.');
    const exp = Math.floor(now() / 1000) + 600;
    const s = await sign(`${id}.${user.uid}.${exp}`);
    return { path: `/dl/${encodeURIComponent(id)}?u=${encodeURIComponent(user.uid)}&e=${exp}&s=${s}` };
  }

  // checks a /dl link made above and returns { key, filename } for the private file
  async function resolveDownload(id, uid, exp, s) {
    if (!(Number(exp) > now() / 1000)) return null;
    if (s !== await sign(`${id}.${uid}.${exp}`)) return null;
    const [l, p] = await Promise.all([get(`listings/${id}`), get(`listingsPrivate/${id}`)]);
    if (!l || !p?.fileKey) return null;
    const ext = (p.fileKey.match(/\.([a-z0-9]{1,5})$/i) || [, 'bin'])[1];
    return { key: p.fileKey, filename: `${l.title.replace(/[^\w\- ]+/g, '').trim() || 'download'}.${ext}` };
  }

  // ---------- upcoming drops (admins announce them; shown on the Drops page) ----------
  async function saveDrop(user, data = {}) {
    if (!isAdmin(user)) fail('permission-denied', 'Only The Burrow’s admins can announce drops.');
    const c = L.checkDrop(data, now());
    if (c.error) fail('invalid-argument', c.error);
    const ref = data.id ? db.doc(`drops/${String(data.id)}`) : db.collection('drops').doc();
    await ref.set({ ...c.drop, updatedAt: ts() }, { merge: true });
    return { id: ref.id };
  }

  async function deleteDrop(user, data = {}) {
    if (!isAdmin(user)) fail('permission-denied', 'Only The Burrow’s admins can remove drops.');
    await db.doc(`drops/${String(data.id || '')}`).delete();
    return { ok: true };
  }

  return { connectShopify, disconnectShopify, saveDrop, deleteDrop, me, saveProfile, connectOnboard, payoutStatus, syncAccount, saveListing, deleteListing, checkout, handleEvent, markShipped, officialOrders, downloadLink, resolveDownload, isAdmin };
}
