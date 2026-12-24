// RichGXTH's server logic (money and anything sellers can't be trusted to write themselves).
// Called by app.js. Browsers never write listings, orders or purchases directly: only this code does,
// with a service account, and firestore.rules blocks browsers from those collections.
//
// Payments use Stripe Connect on the shared Nightdrive Stripe account:
//  - community items are charged on the seller's own Express account (Stripe covers losses there),
//    with the 15% platform fee taken automatically as an application fee;
//  - official RichGXTH drops are charged on the platform account itself, with no fee.
// The same Stripe account also serves Nightdrive, so everything here is tagged app=richgxth and
// events without that tag are ignored (and Nightdrive ignores ours).
//
// Single-cart checkout (config/checkout.mode = 'cart') uses RichGXTH's own Stripe account instead
// (cartStripe): the buyer pays RichGXTH once for the whole cart, there's one order per seller, and
// each seller's share and the owner's cut are sent out as transfers (separate charges and transfers).
// Sellers need a payout account on that platform too (cartAccountId); users.payoutsReady always
// means "ready for the checkout that's switched on now".
import * as L from './logic.js';

const err = (code, message) => Object.assign(new Error(message), { code });
const fail = (code, message) => { throw err(code, message); };

export function makeHandlers({ db, stripe, cartStripe = null, FieldValue, appUrl, adminEmails = '', now = () => Date.now(), media = null, sign, fetch: fetchFn = (...a) => fetch(...a) }) {
  const ts = () => FieldValue.serverTimestamp();
  const inc = n => FieldValue.increment(n);
  const get = async path => { const s = await db.doc(path).get(); return s.exists ? { id: s.id, ...s.data() } : null; };
  // a document id from a request: letters, digits, _ and - only, so it can't reach another collection
  const idOf = (v, optional = false) => {
    const s = String(v ?? '');
    if (!s && optional) return null;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(s)) fail('not-found', 'That doesn’t exist.');
    return s;
  };
  const admins = String(adminEmails).split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  const isAdmin = user => !!(user.emailVerified && user.email && admins.includes(user.email.toLowerCase()));
  const displayName = (u, user) => (u?.displayName || user.name || (user.email || '').split('@')[0] || 'Someone').slice(0, 40);

  // ---------- account ----------
  async function me(user) {
    const u = await get(`users/${user.uid}`);
    const co = await loadCheckout();
    const cart = co.mode === 'cart';
    const out = { uid: user.uid, displayName: displayName(u, user), hasPayouts: !!(cart ? u?.cartAccountId : u?.stripeAccountId), payoutsReady: !!u?.payoutsReady,
      checkoutMode: co.mode, payoutsMoved: cart && !!u?.stripeAccountId && !u?.cartReady, isAdmin: isAdmin(user), shopify: u?.shopify || null,
      seller: u?.seller || { status: 'none' }, canSell: isAdmin(user) || sellerOk(u) };
    const prof = await get(`profiles/${user.uid}`);
    out.profile = prof ? { handle: prof.handle, name: prof.name } : null;
    if (out.seller.status === 'rejected' || out.seller.status === 'suspended') out.seller.note = (await get(`applications/${user.uid}`))?.note || '';
    if (out.isAdmin) {
      out.officialShop = (await get('config/officialShop')) || null;
      out.settings = await loadSettings();
      out.checkout = { mode: co.mode, cartAvailable: !!cartStripe, ownerUid: co.ownerUid || null, ownerIsMe: co.ownerUid === user.uid, ownerReady: co.ownerUid ? !!(await get(`users/${co.ownerUid}`))?.cartReady : false };
    }
    return out;
  }

  // ---------- selling is for approved accounts ----------
  const sellerOk = u => u?.seller?.status === 'approved';
  async function requireSeller(user) {
    if (isAdmin(user)) return;
    const st = (await get(`users/${user.uid}`))?.seller?.status || 'none';
    if (st === 'approved') return;
    fail('permission-denied', {
      pending: 'Your seller application is still being reviewed.',
      rejected: 'Your seller application wasn’t approved.',
      suspended: 'Your selling account is suspended. Contact RichGXTH.',
    }[st] || 'Apply to sell first. Selling on RichGXTH is for approved accounts.');
  }

  async function applySeller(user, data = {}) {
    const c = L.checkApplication(data);
    if (c.error) fail('invalid-argument', c.error);
    const u = await get(`users/${user.uid}`);
    const st = u?.seller?.status || 'none';
    if (st === 'approved') fail('failed-precondition', 'You’re already approved to sell.');
    if (st === 'suspended') fail('permission-denied', 'Your selling account is suspended. Contact RichGXTH.');
    const a = c.application;
    // admins approve themselves
    const status = isAdmin(user) ? 'approved' : 'pending';
    await db.doc(`applications/${user.uid}`).set({ ...a, uid: user.uid, email: user.email || '', status, note: '', createdAt: now(), reviewedAt: status === 'approved' ? now() : null, reviewedBy: status === 'approved' ? user.email : null });
    await db.doc(`users/${user.uid}`).set({ seller: { status, type: a.type, position: a.position, with: a.with, ...(status === 'approved' ? { approvedAt: now() } : {}) }, displayName: u?.displayName || a.name, updatedAt: ts() }, { merge: true });
    return me(user);
  }

  async function sellerApplications(user, data = {}) {
    if (!isAdmin(user)) fail('permission-denied', 'Admins only.');
    const status = L.SELLER_STATUS.includes(data.status) && data.status !== 'none' ? data.status : 'pending';
    const r = await db.collection('applications').where('status', '==', status).get();
    return { status, applications: r.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)) };
  }

  async function reviewSeller(user, data = {}) {
    if (!isAdmin(user)) fail('permission-denied', 'Admins only.');
    const uid = String(data.uid || '');
    const app = uid && await get(`applications/${uid}`);
    if (!app) fail('not-found', 'That application doesn’t exist.');
    const r = L.checkRole(data);
    if (r.error) fail('invalid-argument', r.error);
    const action = String(data.action || '');
    const to = { approve: 'approved', reject: 'rejected', suspend: 'suspended', restore: 'approved', update: app.status }[action];
    if (!to) fail('invalid-argument', 'Unknown action.');
    if (action === 'update' && app.status !== 'approved') fail('failed-precondition', 'Only approved sellers can have their role changed.');
    const note = String(data.note || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300);
    const role = { type: app.type, position: app.position, with: app.with || 'Independent', ...r.role };
    await db.doc(`applications/${uid}`).update({ ...role, status: to, note: action === 'update' ? (app.note || '') : note, reviewedAt: now(), reviewedBy: user.email || '' });
    const u = await get(`users/${uid}`);
    await db.doc(`users/${uid}`).set({ seller: { ...(u?.seller || {}), ...role, status: to, ...(to === 'approved' && !u?.seller?.approvedAt ? { approvedAt: now() } : {}) }, updatedAt: ts() }, { merge: true });
    // their listings go live (or come down) with the decision
    await refreshListings(['sellerId', '==', uid], { shop: !!u?.shopify, payoutsReady: !!u?.payoutsReady, approved: to === 'approved' });
    return { uid, status: to, ...role };
  }

  // ---------- profiles (MySpace-style), public at #/@handle ----------
  // profiles/{uid}: the public profile; handles/{handle}: { uid }; profileMedia/{uid}: avatar + banner pictures;
  // comments/{id}: wall comments; statsDaily/{uid}_{day}: profile views and plays
  const handleUid = async h => (await get(`handles/${L.cleanHandle(h)}`))?.uid || null;

  async function myProfile(user) {
    const [p, u] = await Promise.all([get(`profiles/${user.uid}`), get(`users/${user.uid}`)]);
    const top8 = [];
    for (const uid of p?.top8 || []) { const x = await get(`profiles/${uid}`); if (x) top8.push(x.handle); }
    const mine = await db.collection('listings').where('sellerId', '==', user.uid).get();
    const songs = mine.docs.map(d => ({ id: d.id, ...d.data() })).filter(l => L.DIGITAL.has(l.type) && !l.deleted && l.previewKey).map(l => ({ id: l.id, title: l.title, type: l.type }));
    return {
      profile: p ? { ...p, top8 } : { handle: '', name: displayName(u, user), headline: '', mood: '', bio: '', links: [], theme: L.DEFAULT_THEME, top8: [], songId: null, commentsOn: true },
      exists: !!p, songs,
    };
  }

  async function saveMyProfile(user, data = {}) {
    const c = L.checkProfile(data);
    if (c.error) fail('invalid-argument', c.error);
    const p = c.profile;
    const old = await get(`profiles/${user.uid}`);
    // the handle is first come, first served
    if (old?.handle !== p.handle) {
      await db.runTransaction(async tx => {
        const ref = db.doc(`handles/${p.handle}`);
        const taken = await tx.get(ref);
        if (taken.exists && taken.data().uid !== user.uid) fail('already-exists', `@${p.handle} is taken. Try another handle.`);
        tx.set(ref, { uid: user.uid, at: now() });
      });
      if (old?.handle) await db.doc(`handles/${old.handle}`).delete();
    }
    const top8 = [];
    for (const h of p.top8) {
      const uid = await handleUid(h);
      if (!uid) fail('invalid-argument', `There’s no one called @${h} yet.`);
      if (uid !== user.uid) top8.push(uid);
    }
    if (p.songId) {
      const l = await get(`listings/${p.songId}`);
      if (!l || l.sellerId !== user.uid || l.deleted || !L.DIGITAL.has(l.type) || !l.previewKey) fail('invalid-argument', 'Your profile song has to be one of your own beats or songs.');
    }
    await db.doc(`profiles/${user.uid}`).set({ ...p, top8, uid: user.uid, createdAt: old?.createdAt || now(), updatedAt: now() }, { merge: true });
    // name and handle show on their listings too
    await db.doc(`users/${user.uid}`).set({ displayName: p.name, updatedAt: ts() }, { merge: true });
    const mine = await db.collection('listings').where('sellerId', '==', user.uid).get();
    for (const d of mine.docs) if (!d.data().official) await d.ref.update({ sellerName: p.name, sellerHandle: p.handle });
    return myProfile(user);
  }

  async function saveProfileImage(user, data = {}) {
    const kind = String(data.kind || '');
    const c = L.checkProfileImage(kind, data.dataUrl);
    if (c.error) fail('invalid-argument', c.error);
    if (!(await get(`profiles/${user.uid}`))) fail('failed-precondition', 'Save your profile first, then add pictures.');
    await db.doc(`profileMedia/${user.uid}`).set({ [kind]: c.image }, { merge: true });
    await db.doc(`profiles/${user.uid}`).update({ [`${kind}V`]: c.image ? now() : null });
    return { kind, version: c.image ? now() : null };
  }

  async function profileImage(uid, kind) {
    if (!L.PROFILE_IMAGE_MAX[kind] || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) return null;
    const m = await get(`profileMedia/${uid}`);
    const v = m?.[kind];
    const hit = v && /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(v);
    if (!hit) return null;
    return { type: hit[1], base64: hit[2] };
  }

  const card = (uid, p, u) => ({ uid, handle: p.handle, name: p.name, avatarV: p.avatarV || null, position: u?.seller?.status === 'approved' ? u.seller.position : null });
  async function publicProfile(handle) {
    const uid = await handleUid(handle);
    const p = uid && await get(`profiles/${uid}`);
    if (!p) return null;
    const u = await get(`users/${uid}`);
    const seller = u?.seller?.status === 'approved' ? { type: u.seller.type, position: u.seller.position, with: u.seller.with || 'Independent', since: u.seller.approvedAt || null } : null;
    const ls = await db.collection('listings').where('sellerId', '==', uid).get();
    const listings = ls.docs.map(d => ({ id: d.id, ...d.data() })).filter(l => l.active && !l.official)
      .map(({ id, title, type, price, prices, imageUrl, imageKey, previewKey, sizes, unavailable, bpm, key, genre, createdAt }) => ({ id, title, type, price, prices, imageUrl, imageKey, previewKey, sizes, unavailable, bpm, key, genre, createdAt }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const top8 = [];
    for (const t of p.top8 || []) { const x = await get(`profiles/${t}`); if (x) top8.push(card(t, x, await get(`users/${t}`))); }
    const cs = await db.collection('comments').where('profileUid', '==', uid).get();
    const comments = cs.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => b.createdAt - a.createdAt).slice(0, 50)
      .map(({ id, authorUid, authorName, authorHandle, authorAvatarV, text, createdAt }) => ({ id, authorUid, authorName, authorHandle, authorAvatarV, text, createdAt }));
    const song = p.songId ? listings.find(l => l.id === p.songId) || null : null;
    const { handle: h, name, headline, mood, bio, links, theme, commentsOn, avatarV, bannerV, createdAt } = p;
    return { uid, handle: h, name, headline, mood, bio, links, theme: theme || L.DEFAULT_THEME, commentsOn: commentsOn !== false, avatarV: avatarV || null, bannerV: bannerV || null, createdAt,
      seller, listings, top8, comments, commentCount: cs.docs.length, song: song && { id: song.id, title: song.title, previewKey: song.previewKey } };
  }

  async function postComment(user, data = {}) {
    const c = L.checkComment(data.text);
    if (c.error) fail('invalid-argument', c.error);
    const uid = await handleUid(data.handle);
    const p = uid && await get(`profiles/${uid}`);
    if (!p) fail('not-found', 'That profile doesn’t exist.');
    if (p.commentsOn === false && uid !== user.uid) fail('failed-precondition', 'Comments are turned off on this profile.');
    const mine = await db.collection('comments').where('authorUid', '==', user.uid).get();
    const times = mine.docs.map(d => d.data().createdAt || 0);
    if (times.some(t => now() - t < 20e3)) fail('resource-exhausted', 'Slow down. Wait a few seconds before commenting again.');
    if (times.filter(t => now() - t < 864e5).length >= 50) fail('resource-exhausted', 'That’s enough comments for today.');
    const [ap, au] = await Promise.all([get(`profiles/${user.uid}`), get(`users/${user.uid}`)]);
    const ref = db.collection('comments').doc();
    const doc = { profileUid: uid, authorUid: user.uid, authorName: ap?.name || displayName(au, user), authorHandle: ap?.handle || null, authorAvatarV: ap?.avatarV || null, text: c.text, createdAt: now() };
    await ref.set(doc);
    return { id: ref.id, ...doc };
  }

  async function deleteComment(user, data = {}) {
    const id = idOf(data.id);
    const c = await get(`comments/${id}`);
    if (!c) fail('not-found', 'That comment is already gone.');
    if (c.authorUid !== user.uid && c.profileUid !== user.uid && !isAdmin(user)) fail('permission-denied', 'Only the profile owner, the writer or an admin can delete this.');
    await db.doc(`comments/${id}`).delete();
    return { id };
  }

  // a profile view or a song play; the browser sends at most one of each per visit
  async function hit(uid, kind) {
    if (!['view', 'play'].includes(kind) || !/^[A-Za-z0-9_-]{1,128}$/.test(String(uid || ''))) return false;
    if (!(await get(`profiles/${uid}`))) return false;
    const day = L.dayKey(now());
    await db.doc(`statsDaily/${uid}_${day}`).set({ uid, day, [kind + 's']: FieldValue.increment(1) }, { merge: true });
    return true;
  }

  async function myStats(user, data = {}) {
    const days = [7, 30, 90, 365].includes(Number(data.days)) ? Number(data.days) : 30;
    const [os, hs] = await Promise.all([db.collection('orders').where('sellerId', '==', user.uid).get(), db.collection('statsDaily').where('uid', '==', user.uid).get()]);
    return L.salesStats(os.docs.map(d => d.data()), hs.docs.map(d => d.data()), { now: now(), days });
  }

  // ---------- home page, roster, community ----------
  // config/home: worked out from paid orders every hour (and on demand by an admin)
  async function computeHome() {
    const r = await db.collection('orders').where('status', '==', 'paid').get();
    const orders = r.docs.map(d => d.data());
    const month = L.monthKey(now()), last = L.prevMonth(month);
    const home = {
      updatedAt: now(), month, lastMonth: last,
      winner: L.leaderboard(orders, last)[0] || null,
      race: L.leaderboard(orders, month).slice(0, 5),
      trending: L.trending(orders, now(), 7).slice(0, 12),
    };
    await db.doc('config/home').set(home);
    return home;
  }

  // a public card for an artist (only what their profile already shows)
  async function artistCard(uid) {
    const [p, u] = await Promise.all([get(`profiles/${uid}`), get(`users/${uid}`)]);
    if (!p) return null;
    const ok = u?.seller?.status === 'approved';
    return { uid, handle: p.handle, name: p.name, avatarV: p.avatarV || null, headline: p.headline || '',
      type: ok ? u.seller.type : null, position: ok ? u.seller.position : null, with: ok ? (u.seller.with || 'Independent') : null, since: ok ? u.seller.approvedAt || null : null };
  }

  async function publicHome() {
    let home = await get('config/home');
    if (!home || now() - (home.updatedAt || 0) > 2 * 3600e3 || home.month !== L.monthKey(now())) home = await computeHome();
    const [pick, roster] = await Promise.all([get('config/artistOfMonth'), get('config/roster')]);
    // an admin's pick for last month wins over the count
    const manual = pick?.month === home.lastMonth && pick.uid ? pick.uid : null;
    const winUid = manual || home.winner?.uid || null;
    const aotm = winUid ? await artistCard(winUid) : null;
    const race = [];
    for (const r of home.race) { const c = await artistCard(r.uid); if (c) race.push({ ...c, units: r.units }); }
    const rosterCards = [];
    for (const e of roster?.entries || []) { const c = await artistCard(e.uid); if (c) rosterCards.push(c); }
    return {
      month: home.month, lastMonth: home.lastMonth,
      artistOfMonth: aotm && { ...aotm, units: manual ? null : home.winner?.units ?? null, picked: !!manual },
      race, trending: home.trending, roster: rosterCards,
    };
  }

  // every approved artist with a profile, for the Community page
  async function publicArtists() {
    const r = await db.collection('applications').where('status', '==', 'approved').get();
    const out = [];
    for (const d of r.docs) { const c = await artistCard(d.id); if (c?.type) out.push(c); }
    return { artists: out.sort((a, b) => (b.since || 0) - (a.since || 0)) };
  }

  async function adminHome(user) {
    if (!isAdmin(user)) fail('permission-denied', 'Admins only.');
    const home = await computeHome();
    const [pick, roster] = await Promise.all([get('config/artistOfMonth'), get('config/roster')]);
    const lastBoard = [];
    const r = await db.collection('orders').where('status', '==', 'paid').get();
    for (const x of L.leaderboard(r.docs.map(d => d.data()), home.lastMonth).slice(0, 5)) { const c = await artistCard(x.uid); lastBoard.push({ uid: x.uid, handle: c?.handle || null, name: c?.name || '(no profile)', units: x.units }); }
    const pickCard = pick?.month === home.lastMonth && pick.uid ? await artistCard(pick.uid) : null;
    const rosterCards = [];
    for (const e of roster?.entries || []) { const c = await artistCard(e.uid); rosterCards.push(c ? { uid: e.uid, handle: c.handle, name: c.name, position: c.position, with: c.with } : { uid: e.uid, handle: null, name: '(profile deleted)' }); }
    return { month: home.month, lastMonth: home.lastMonth, lastBoard, pick: pickCard ? { handle: pickCard.handle, name: pickCard.name } : null, roster: rosterCards };
  }

  async function setArtistOfMonth(user, data = {}) {
    if (!isAdmin(user)) fail('permission-denied', 'Admins only.');
    const month = L.prevMonth(L.monthKey(now()));
    if (!data.handle) { await db.doc('config/artistOfMonth').set({ month, uid: null, by: user.email || '', at: now() }); return { month, pick: null }; }
    const uid = await handleUid(data.handle);
    if (!uid) fail('invalid-argument', `There’s no one called @${L.cleanHandle(data.handle)}.`);
    await db.doc('config/artistOfMonth').set({ month, uid, by: user.email || '', at: now() });
    return { month, pick: L.cleanHandle(data.handle) };
  }

  async function setRoster(user, data = {}) {
    if (!isAdmin(user)) fail('permission-denied', 'Admins only.');
    const handles = (Array.isArray(data.handles) ? data.handles : []).map(L.cleanHandle).filter(Boolean);
    if (handles.length > 60) fail('invalid-argument', 'The roster can have up to 60 people.');
    const entries = [];
    for (const h of handles) {
      const uid = await handleUid(h);
      if (!uid) fail('invalid-argument', `There’s no one called @${h}.`);
      if (!entries.some(e => e.uid === uid)) entries.push({ uid });
    }
    await db.doc('config/roster').set({ entries, updatedAt: now(), by: user.email || '' });
    return adminHome(user);
  }

  // ---------- earnings (admin): who got what from every sale ----------
  async function adminEarnings(user) {
    if (!isAdmin(user)) fail('permission-denied', 'Admins only.');
    const [r, settings] = await Promise.all([db.collection('orders').where('status', '==', 'paid').get(), loadSettings()]);
    const rows = r.docs.map(d => {
      const o = d.data();
      const at = L.toMs(o.paidAt) || L.toMs(o.createdAt);
      // orders from before the split was recorded: worked out from today's settings and the fee charged
      let split = o.split, estimated = false;
      if (!split) {
        estimated = true;
        split = o.official ? L.splitFor(o.total || 0, true, settings) : (() => { const fee = o.fee || 0, owner = Math.round(fee * settings.ownerShareOfFee); return { fee, seller: (o.total || 0) - fee, owner, richgxth: fee - owner }; })();
      }
      return { id: d.id, at, official: !!o.official, sellerId: o.sellerId || null, sellerName: o.official ? 'RichGXTH' : o.sellerName || '',
        items: (o.lines || []).map(l => `${l.qty > 1 ? `${l.qty} × ` : ''}${l.title}`).join(', '), total: o.total || 0,
        seller: split.seller || 0, owner: split.owner || 0, richgxth: split.richgxth || 0, fee: split.fee || 0, estimated, shipStatus: o.shipStatus || null,
        transfers: o.checkoutMode === 'cart' ? (o.transfers || {}) : null };
    }).sort((a, b) => b.at - a.at);
    return { rows: rows.slice(0, 5000), settings };
  }

  // ---------- money settings ----------
  async function loadSettings() { return L.settingsFrom(await get('config/fees')); }
  async function saveSettings(user, data = {}) {
    if (!isAdmin(user)) fail('permission-denied', 'Admins only.');
    const c = L.checkSettings(data);
    if (c.error) fail('invalid-argument', c.error);
    await db.doc('config/fees').set({ ...c.settings, updatedAt: now(), updatedBy: user.email || '' });
    return c.settings;
  }
  // what the public site shows ("you keep 85%")
  async function publicSettings() {
    const s = await loadSettings();
    return { communityFee: s.communityFee, checkoutMode: (await loadCheckout()).mode };
  }

  // ---------- Shopify: everything sold links to a Shopify product ----------
  // Each seller (and RichGXTH itself, for official drops) connects their store with the Admin API
  // token of a custom app. Merch is imported from the store automatically; beats and songs are linked
  // to a Shopify product by the seller; every paid sale is created as an order in that store.
  // A listing is live only when it's listed, not deleted, its store is connected and (for sellers)
  // payouts are ready.
  const liveFor = (l, { shop, payoutsReady, approved }) => !!(l.listed && !l.deleted && shop && (l.official || (payoutsReady && approved)));
  const SHOP_API = '2026-10';

  async function refreshListings(filter, state) {
    const r = await db.collection('listings').where(...filter).get();
    for (const d of r.docs) {
      const l = d.data();
      if (filter[0] === 'sellerId' && l.official) continue;
      const active = liveFor(l, state);
      if (active !== !!l.active) await d.ref.update({ active });
    }
  }

  // the store connection of an owner (uid) or of RichGXTH ('official'), with its private token
  // private credentials live in configPrivate/officialShop (RichGXTH) or usersPrivate/{uid} under shopify:
  // { token } for older admin-made apps, or { clientId, clientSecret, accessToken, tokenExp } for Dev Dashboard apps
  const credPath = owner => owner === 'official' ? 'configPrivate/officialShop' : `usersPrivate/${owner}`;
  async function storeOf(owner) {
    const [pub, priv] = await Promise.all([get(owner === 'official' ? 'config/officialShop' : `users/${owner}`), get(credPath(owner))]);
    const info = owner === 'official' ? pub : pub?.shopify;
    const cred = owner === 'official' ? priv : priv?.shopify;
    if (!info?.domain) return null;
    const api = cred?.token || (cred?.clientId && cred?.clientSecret) ? cred : null;
    return { ...info, cred: api, credOwner: owner, official: owner === 'official', owner };
  }

  // Dev Dashboard apps: swap Client ID + secret for an access token (lasts 24 hours)
  async function clientCredentials(domain, clientId, clientSecret) {
    let res;
    try {
      res = await fetchFn(`https://${domain}/admin/oauth/access_token`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }).toString(),
      });
    } catch { fail('failed-precondition', 'Couldn’t reach that Shopify store. Check the address.'); }
    const body = await res.json().catch(() => ({}));
    if (res.status === 404) fail('invalid-argument', 'No Shopify store at that address.');
    const code = String(body.error || body.errors || '');
    if (/shop_not_permitted/.test(code)) fail('invalid-argument', 'Shopify only allows this when the app was made in the same Shopify organization as the store. Create the app from your own store’s Dev Dashboard.');
    if (!res.ok || !body.access_token) {
      if (res.status === 400 || res.status === 401 || /invalid_client|unauthorized/i.test(code)) fail('invalid-argument', 'Shopify didn’t accept that Client ID and secret. Check both, and that the app is installed on this store.');
      fail('failed-precondition', `Shopify answered ${res.status}${code ? ` (${code})` : ''}. Try again in a minute.`);
    }
    return { accessToken: body.access_token, tokenExp: now() + (Number(body.expires_in) || 86399) * 1000, scope: body.scope || '' };
  }

  async function tokenFor(store) {
    const c = store.cred;
    if (c.token) return c.token;
    if (c.accessToken && c.tokenExp - 10 * 60e3 > now()) return c.accessToken;
    const t = await clientCredentials(store.domain, c.clientId, c.clientSecret);
    Object.assign(c, { accessToken: t.accessToken, tokenExp: t.tokenExp });
    if (store.credOwner) await db.doc(credPath(store.credOwner)).set(store.official ? { accessToken: t.accessToken, tokenExp: t.tokenExp } : { shopify: { ...c } }, { merge: true });
    return t.accessToken;
  }

  // the simple setup: read products from the store's public storefront (no Shopify app needed)
  // Shopify storefronts turn away requests without a user agent
  const UA = { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; RichGXTH/1.0; +https://loss23.github.io/richgxth)' };
  async function storefrontProducts(domain) {
    const out = [];
    for (let page = 1; page <= 4; page++) {
      let res;
      try { res = await fetchFn(`https://${domain}/products.json?limit=250&page=${page}`, { headers: UA, redirect: 'follow' }); }
      catch { fail('failed-precondition', 'Couldn’t reach that store. Check the address.'); }
      if (res.status === 401 || res.status === 403 || /\/password/.test(res.url || '')) fail('failed-precondition', 'That store won’t share its products. If it has a password page, turn it off in Shopify (Online Store → Preferences). Otherwise try your store’s main web address, like yourbrand.com.');
      if (res.status === 429) fail('resource-exhausted', 'Shopify is busy. Try again in a minute.');
      const body = res.ok ? await res.json().catch(() => null) : null;
      if (!body || !Array.isArray(body.products)) fail('invalid-argument', 'No Shopify store found at that address. Use the address of your online store, like your-store.myshopify.com.');
      out.push(...body.products.map(L.productFromStorefront).filter(p => !p.isGiftCard));
      if (body.products.length < 250) break;
    }
    return out;
  }
  async function storefrontInfo(domain) {
    try {
      const res = await fetchFn(`https://${domain}/meta.json`, { headers: UA });
      const m = res.ok ? await res.json() : {};
      return { name: m.name || null, currency: m.currency || null, myshopify: m.myshopify_domain || null };
    } catch { return {}; }
  }

  async function shopGraphQL(store, query, variables) {
    const domain = store.apiDomain || store.domain, token = store.token || await tokenFor(store);
    let res;
    try {
      res = await fetchFn(`https://${domain}/admin/api/${SHOP_API}/graphql.json`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
        body: JSON.stringify({ query, variables }),
      });
    } catch { fail('failed-precondition', 'Couldn’t reach that Shopify store. Check the address.'); }
    if (res.status === 401 || res.status === 403) fail('invalid-argument', 'Shopify didn’t accept that token. Copy the Admin API access token again (or reinstall the custom app).');
    if (res.status === 404) fail('invalid-argument', 'No Shopify store at that address.');
    if (res.status === 429) fail('resource-exhausted', 'Shopify is busy. Try again in a minute.');
    if (!res.ok) fail('failed-precondition', `Shopify answered ${res.status}. Try again in a minute.`);
    const body = await res.json().catch(() => ({}));
    if (body.errors?.length) fail('failed-precondition', 'Shopify said: ' + (body.errors[0].message || 'something went wrong'));
    return body.data;
  }

  const PRODUCT_FIELDS = 'id title description productType tags isGiftCard status featuredMedia { preview { image { url(transform: { maxWidth: 1000 }) } } } variants(first: 30) { nodes { id title price availableForSale } }';

  async function shopProducts(store) {
    if (!store.cred) return storefrontProducts(store.domain);
    const out = [];
    let after = null;
    for (let page = 0; page < 5; page++) {
      const d = await shopGraphQL(store, `query($after: String) { products(first: 50, after: $after, query: "status:active") { nodes { ${PRODUCT_FIELDS} } pageInfo { hasNextPage endCursor } } }`, { after });
      out.push(...d.products.nodes.filter(p => !p.isGiftCard));
      if (!d.products.pageInfo.hasNextPage) break;
      after = d.products.pageInfo.endCursor;
    }
    return out;
  }

  // Imports a store's merch (every active product not tagged beat/song) as RichGXTH listings.
  async function syncStore(owner) {
    const store = await storeOf(owner);
    if (!store) return { synced: 0, removed: 0 };
    const official = owner === 'official';
    const products = await shopProducts(store);
    const seller = official ? null : await get(`users/${owner}`);
    const state = { shop: true, payoutsReady: official || !!seller?.payoutsReady, approved: official || sellerOk(seller) };
    const sellerHandle = official ? null : (await get(`profiles/${owner}`))?.handle || null;
    const prefix = `shp_${official ? 'official' : owner}_`;
    const seen = new Set();
    let synced = 0;
    for (const p of products) {
      if (L.digitalKind(p)) continue;
      const m = L.merchFromProduct(p);
      if (!m) continue;
      const id = prefix + p.id.split('/').pop();
      seen.add(id);
      const old = await get(`listings/${id}`);
      const listed = old ? old.listed !== false : true;
      const doc = {
        ...m, official, listed, deleted: false,
        sellerId: official ? (store.by || null) : owner,
        sellerName: official ? 'RichGXTH' : displayName(seller, {}),
        sellerHandle: official ? null : sellerHandle,
        active: liveFor({ listed, deleted: false, official }, state),
        updatedAt: ts(),
      };
      if (old) await db.doc(`listings/${id}`).update(doc);
      else await db.doc(`listings/${id}`).set({ ...doc, sold: 0, createdAt: ts() });
      synced++;
    }
    // products that left the store (or became beats/songs) come down
    let removed = 0;
    const existing = await db.collection('listings').where('source', '==', 'shopify').get();
    for (const d of existing.docs) {
      if (!d.id.startsWith(prefix) || seen.has(d.id) || d.data().deleted) continue;
      await d.ref.update({ deleted: true, active: false, updatedAt: ts() });
      removed++;
    }
    const at = now();
    if (official) await db.doc('config/officialShop').set({ syncedAt: at, merchCount: synced }, { merge: true });
    else await db.doc(`users/${owner}`).set({ shopify: { ...seller.shopify, syncedAt: at, merchCount: synced } }, { merge: true });
    return { synced, removed, syncedAt: at };
  }

  // A store address belongs to one RichGXTH account, so nobody can connect someone else's store and
  // sell its merch. The first account to connect it keeps it until they disconnect.
  async function claimDomains(owner, domains) {
    const list = [...new Set(domains.filter(Boolean).map(d => String(d).toLowerCase()))];
    await db.runTransaction(async tx => {
      const refs = list.map(d => db.doc(`shopDomains/${d}`));
      const docs = await Promise.all(refs.map(r => tx.get(r)));
      docs.forEach((d, i) => { if (d.exists && d.data().owner !== owner) fail('failed-precondition', `${list[i]} is already connected to another RichGXTH account. If it’s your store, contact RichGXTH.`); });
      refs.forEach(r => tx.set(r, { owner, at: now() }));
    });
  }
  async function releaseDomains(owner, info) {
    for (const d of [info?.domain, info?.apiDomain]) {
      if (!d) continue;
      const c = await get(`shopDomains/${d}`);
      if (c?.owner === owner) await db.doc(`shopDomains/${d}`).delete();
    }
  }
  const shopOwnerKey = (user, official) => official ? 'official' : user.uid;
  async function previousShop(user, official) { return official ? await get('config/officialShop') : (await get(`users/${user.uid}`))?.shopify; }

  async function connectShopify(user, data = {}) {
    const official = !!data.official;
    if (official && !isAdmin(user)) fail('permission-denied', 'Only RichGXTH’s admins can connect the official store.');
    if (!official) await requireSeller(user);
    const c = L.checkShopify(data);
    if (c.error) fail('invalid-argument', c.error);
    if (!c.shop.token && !c.shop.clientId) return connectStorefront(user, official, c.shop.domain);
    let cred;
    if (c.shop.token) cred = { token: c.shop.token };
    else {
      const t = await clientCredentials(c.shop.domain, c.shop.clientId, c.shop.clientSecret);
      cred = { clientId: c.shop.clientId, clientSecret: c.shop.clientSecret, accessToken: t.accessToken, tokenExp: t.tokenExp };
    }
    const d = await shopGraphQL({ domain: c.shop.domain, cred }, '{ shop { name currencyCode } currentAppInstallation { accessScopes { handle } } }');
    const scopes = new Set((d.currentAppInstallation?.accessScopes || []).map(x => x.handle));
    const has = s => scopes.has(s) || (s.startsWith('read_') && scopes.has('write_' + s.slice(5)));
    const missing = L.SHOPIFY_SCOPES.filter(s => !has(s));
    if (missing.length) fail('invalid-argument', `Your Shopify app is missing these permissions: ${missing.join(', ')}. Add them to the app’s access scopes, release a new version, approve it on your store, then connect again.`);
    const info = { domain: c.shop.domain, apiDomain: c.shop.domain, autoOrders: true, shopName: String(d.shop?.name || c.shop.domain).slice(0, 80), currency: d.shop?.currencyCode || null, connectedAt: now() };
    const prev = await previousShop(user, official);
    await claimDomains(shopOwnerKey(user, official), [info.domain]);
    if (prev && prev.domain !== info.domain) await releaseDomains(shopOwnerKey(user, official), prev);
    if (official) {
      await db.doc('config/officialShop').set({ ...info, by: user.uid });
      await db.doc('configPrivate/officialShop').set(cred);
      await refreshListings(['official', '==', true], { shop: true, payoutsReady: true });
    } else {
      await db.doc(`users/${user.uid}`).set({ shopify: info, shopifyConnected: true, updatedAt: ts() }, { merge: true });
      await db.doc(`usersPrivate/${user.uid}`).set({ shopify: cred }, { merge: true });
      const u = await get(`users/${user.uid}`);
      await refreshListings(['sellerId', '==', user.uid], { shop: true, payoutsReady: !!u?.payoutsReady, approved: sellerOk(u) });
    }
    const sync = await syncStore(official ? 'official' : user.uid);
    return { ...info, ...sync };
  }

  async function connectStorefront(user, official, domain) {
    await storefrontProducts(domain); // checks the store is reachable and public
    const m = await storefrontInfo(domain);
    const info = { domain, apiDomain: m.myshopify || null, autoOrders: false, shopName: String(m.name || domain).slice(0, 80), currency: m.currency || null, connectedAt: now() };
    const prev = await previousShop(user, official);
    await claimDomains(shopOwnerKey(user, official), [info.domain, info.apiDomain]);
    if (prev && prev.domain !== info.domain) await releaseDomains(shopOwnerKey(user, official), prev);
    if (official) {
      await db.doc('config/officialShop').set({ ...info, by: user.uid });
      await db.doc('configPrivate/officialShop').set({});
      await refreshListings(['official', '==', true], { shop: true, payoutsReady: true });
    } else {
      await db.doc(`users/${user.uid}`).set({ shopify: info, shopifyConnected: true, updatedAt: ts() }, { merge: true });
      await db.doc(`usersPrivate/${user.uid}`).set({ shopify: null }, { merge: true });
      const u = await get(`users/${user.uid}`);
      await refreshListings(['sellerId', '==', user.uid], { shop: true, payoutsReady: !!u?.payoutsReady, approved: sellerOk(u) });
    }
    const sync = await syncStore(official ? 'official' : user.uid);
    return { ...info, ...sync };
  }

  async function disconnectShopify(user, data = {}) {
    const official = !!data.official;
    if (official && !isAdmin(user)) fail('permission-denied', 'Only RichGXTH’s admins can disconnect the official store.');
    await releaseDomains(shopOwnerKey(user, official), await previousShop(user, official));
    if (official) {
      await db.doc('config/officialShop').delete();
      await db.doc('configPrivate/officialShop').delete();
      await refreshListings(['official', '==', true], { shop: false });
    } else {
      await db.doc(`users/${user.uid}`).set({ shopify: null, shopifyConnected: false, updatedAt: ts() }, { merge: true });
      await db.doc(`usersPrivate/${user.uid}`).set({ shopify: null }, { merge: true });
      await refreshListings(['sellerId', '==', user.uid], { shop: false });
    }
    return { ok: true };
  }

  async function syncShopify(user, data = {}) {
    const official = !!data.official;
    if (official && !isAdmin(user)) fail('permission-denied', 'Admins only.');
    if (!official) await requireSeller(user);
    if (!(await storeOf(official ? 'official' : user.uid))) fail('failed-precondition', 'Connect a Shopify store first.');
    return syncStore(official ? 'official' : user.uid);
  }

  // every connected store, run hourly by the Worker's cron trigger
  async function syncAll() {
    const results = [];
    const run = async owner => { try { results.push({ owner, ...(await syncStore(owner)) }); } catch (e) { results.push({ owner, error: e.message }); } };
    if (await get('config/officialShop')) await run('official');
    const r = await db.collection('users').where('shopifyConnected', '==', true).get();
    for (const d of r.docs) await run(d.id);
    return results;
  }

  // products a seller can link a beat or song to (beat/song-tagged first)
  async function shopifyProducts(user, data = {}) {
    const official = !!data.official;
    if (official && !isAdmin(user)) fail('permission-denied', 'Admins only.');
    if (!official) await requireSeller(user);
    const store = await storeOf(official ? 'official' : user.uid);
    if (!store) fail('failed-precondition', 'Connect a Shopify store first.');
    const products = await shopProducts(store);
    const list = products.map(p => ({
      id: p.id, title: p.title, kind: L.digitalKind(p),
      variants: p.variants.nodes.map(v => ({ id: v.id, title: v.title, price: Math.round(Number(v.price) * 100) })),
    }));
    list.sort((a, b) => (b.kind ? 1 : 0) - (a.kind ? 1 : 0));
    return { products: list };
  }

  // Creates the paid order in the seller's (or RichGXTH's) Shopify store. Safe to call again:
  // an order already sent is never sent twice.
  async function pushToShopify(orderId) {
    const ref = db.doc(`orders/${orderId}`);
    const first = await get(`orders/${orderId}`);
    if (!first) return 'skipped';
    const store0 = await storeOf(first.official ? 'official' : first.sellerId);
    if (store0 && !store0.cred) {
      // simple setup: no Shopify app, so the seller fulfils from their Sales list
      if (!first.shopify) await ref.update({ shopify: { status: 'manual', at: now() } });
      return 'manual';
    }
    const claimed = await db.runTransaction(async tx => {
      const s = await tx.get(ref);
      if (!s.exists) return null;
      const o = s.data();
      if (o.status !== 'paid' || o.shopify?.status === 'sent' || (o.shopify?.status === 'sending' && now() - (o.shopify.at || 0) < 120e3)) return null;
      tx.update(ref, { shopify: { status: 'sending', at: now() } });
      return { id: s.id, ...o };
    });
    if (!claimed) return 'skipped';
    try {
      const store = await storeOf(claimed.official ? 'official' : claimed.sellerId);
      if (!store) throw new Error('The Shopify store isn’t connected.');
      const listings = {};
      for (const l of L.flatLines(claimed.lines)) listings[l.id] ||= await get(`listings/${l.id}`);
      const input = L.shopifyOrderInput(claimed, line => listings[line.id]?.shopifyVariants?.[line.size || ''] || null);
      const d = await shopGraphQL(store, 'mutation($order: OrderCreateOrderInput!, $options: OrderCreateOptionsInput) { orderCreate(order: $order, options: $options) { order { id name } userErrors { field message } } }',
        { order: input, options: { inventoryBehaviour: 'DECREMENT_OBEYING_POLICY', sendReceipt: false, sendFulfillmentReceipt: false } });
      const r = d.orderCreate;
      if (r.userErrors?.length || !r.order) throw new Error(r.userErrors?.map(e => e.message).join('; ') || 'Shopify didn’t create the order.');
      await ref.update({ shopify: { status: 'sent', orderId: r.order.id, name: r.order.name, domain: store.domain, at: now() } });
      return 'sent';
    } catch (e) {
      await ref.update({ shopify: { status: 'failed', error: String(e.message).slice(0, 300), at: now() } });
      return 'failed';
    }
  }

  async function resendToShopify(user, data = {}) {
    const o = await get(`orders/${idOf(data.orderId)}`);
    if (!o) fail('not-found', 'That order doesn’t exist.');
    const mine = o.official ? isAdmin(user) : o.sellerId === user.uid;
    if (!mine) fail('permission-denied', 'That isn’t your order.');
    const r = await pushToShopify(o.id);
    const after = await get(`orders/${o.id}`);
    return { result: r, shopify: after.shopify || null };
  }

  // show or hide a listing (Shopify merch can't be edited here; it follows the store)
  async function setListed(user, data = {}) {
    const l = await get(`listings/${idOf(data.id)}`);
    if (!l) fail('not-found', 'That listing doesn’t exist.');
    if (l.sellerId !== user.uid && !isAdmin(user)) fail('permission-denied', 'That isn’t your listing.');
    const listed = !!data.listed;
    const u = l.official ? null : await get(`users/${l.sellerId}`);
    const shop = l.official ? !!(await get('config/officialShop')) : !!u?.shopify;
    const active = liveFor({ ...l, listed }, { shop, payoutsReady: !!u?.payoutsReady, approved: sellerOk(u) });
    await db.doc(`listings/${l.id}`).update({ listed, active, updatedAt: ts() });
    return { listed, active };
  }

  // checks live price and stock in Shopify before taking payment
  async function checkLiveStock(q, listings, owner) {
    const flat = L.flatLines(q.lines);
    const ids = flat.map(l => listings[l.id]?.shopifyVariants?.[l.size || '']).filter(Boolean);
    if (!ids.length) return;
    const store = await storeOf(owner);
    if (!store) fail('failed-precondition', 'This seller’s Shopify store isn’t connected right now.');
    let nodes;
    if (store.cred) nodes = (await shopGraphQL(store, 'query($ids: [ID!]!) { nodes(ids: $ids) { ... on ProductVariant { id availableForSale price } } }', { ids })).nodes;
    else nodes = (await storefrontProducts(store.domain)).flatMap(p => p.variants.nodes);
    const live = Object.fromEntries((nodes || []).filter(Boolean).map(v => [v.id, v]));
    for (const line of flat) {
      const gid = listings[line.id]?.shopifyVariants?.[line.size || ''];
      if (!gid) continue;
      const v = live[gid];
      if (!v) fail('failed-precondition', `“${line.title}” isn’t in the Shopify store anymore.`);
      if (line.type === 'merch' && !v.availableForSale) fail('failed-precondition', `“${line.title}”${line.size ? ` in ${line.size}` : ''} just sold out.`);
      if (line.type === 'merch' && Math.round(Number(v.price) * 100) !== (line.regular ?? line.unit)) fail('failed-precondition', `The price of “${line.title}” changed. Refresh and try again.`);
    }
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
  // which Stripe platform payouts are on right now: Nightdrive's (direct charges) or RichGXTH's own (cart)
  async function platform() {
    const { mode } = await loadCheckout();
    if (mode === 'cart') {
      if (!cartStripe) fail('failed-precondition', 'Payouts are being moved to RichGXTH’s own Stripe account and aren’t ready yet. Check back soon.');
      return { cart: true, stripe: cartStripe, idField: 'cartAccountId', readyField: 'cartReady' };
    }
    return { cart: false, stripe, idField: 'stripeAccountId', readyField: 'directReady' };
  }
  // the account is set up for the platform it's on: taking card payments (direct) or receiving transfers (cart)
  const accountReady = (acct, cart) => !!(acct.details_submitted && (cart
    ? (acct.payouts_enabled || acct.capabilities?.transfers === 'active')
    : (acct.charges_enabled || acct.capabilities?.card_payments === 'active')));
  // readiness for the checkout that's on now (old docs only had payoutsReady, for direct charges)
  const readyNow = (u, mode) => mode === 'cart' ? !!u?.cartReady : !!(u?.directReady ?? u?.payoutsReady);

  // ---------- payouts (Stripe Connect Express) ----------
  async function connectOnboard(user) {
    await requireSeller(user);
    const P = await platform();
    const ref = db.doc(`users/${user.uid}`);
    let u = await get(`users/${user.uid}`);
    let id = u?.[P.idField];
    if (!id) {
      const acct = await P.stripe.accounts.create(P.cart ? {
        // RichGXTH takes the payment and sends the seller their share, so the account only receives transfers
        controller: { fees: { payer: 'application' }, losses: { payments: 'application' }, stripe_dashboard: { type: 'express' }, requirement_collection: 'stripe' },
        email: user.email || undefined,
        metadata: { richgxth_uid: user.uid, app: 'richgxth' },
        capabilities: { transfers: { requested: true } },
        business_profile: { product_description: 'Beats, songs and merch sold on RichGXTH' },
      } : {
        controller: { fees: { payer: 'account' }, losses: { payments: 'stripe' }, stripe_dashboard: { type: 'express' }, requirement_collection: 'stripe' },
        email: user.email || undefined,
        // richgxth_uid, not uid: Nightdrive's webhook reads metadata.uid on the same Stripe account
        metadata: { richgxth_uid: user.uid, app: 'richgxth' },
        capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
        business_profile: { product_description: 'Beats, songs and merch sold on RichGXTH' },
      });
      id = acct.id;
      u = { ...u, [P.idField]: id, [P.readyField]: false };
      await ref.set({ [P.idField]: id, [P.readyField]: false, payoutsReady: false, displayName: displayName(u, user), createdAt: ts() }, { merge: true });
    }
    if (u[P.readyField] ?? (!P.cart && u.payoutsReady)) return { url: (await P.stripe.accounts.createLoginLink(id)).url, dashboard: true };
    const link = await P.stripe.accountLinks.create({
      account: id,
      refresh_url: `${appUrl}/#/sell?payouts=refresh`,
      return_url: `${appUrl}/#/sell?payouts=done`,
      type: 'account_onboarding',
    });
    return { url: link.url };
  }

  // a payout account changed (from either platform's webhook, or a status check)
  async function syncAccount(acct, which = 'direct') {
    const uid = acct.metadata?.richgxth_uid || acct.metadata?.burrow_uid; // burrow_uid: accounts made before the rename
    if (!uid) return 'ignored';
    const cart = which === 'cart';
    const ready = accountReady(acct, cart);
    const { mode } = await loadCheckout();
    const before = await get(`users/${uid}`);
    const u = { ...before, [cart ? 'cartAccountId' : 'stripeAccountId']: acct.id, [cart ? 'cartReady' : 'directReady']: ready };
    const now_ = readyNow(u, mode);
    await db.doc(`users/${uid}`).set({ [cart ? 'cartAccountId' : 'stripeAccountId']: acct.id, [cart ? 'cartReady' : 'directReady']: ready, payoutsReady: now_, updatedAt: ts() }, { merge: true });
    // listings go live (or come down) with the payout account
    await refreshListings(['sellerId', '==', uid], { shop: !!u?.shopify, payoutsReady: now_, approved: sellerOk(u) });
    // money that was waiting for this account goes out now
    if (cart && ready && !before?.cartReady) await sendWaiting(uid);
    return ready;
  }

  async function payoutStatus(user) {
    const P = await platform();
    const u = await get(`users/${user.uid}`);
    const id = u?.[P.idField];
    if (!id) return { hasPayouts: false, payoutsReady: false };
    const acct = await P.stripe.accounts.retrieve(id);
    await syncAccount({ ...acct, metadata: { ...acct.metadata, richgxth_uid: user.uid } }, P.cart ? 'cart' : 'direct');
    return { hasPayouts: true, payoutsReady: accountReady(acct, P.cart) };
  }

  // ---------- checkout mode (admin) ----------
  async function loadCheckout() {
    const c = await get('config/checkout');
    return { mode: c?.mode === 'cart' ? 'cart' : 'direct', ownerUid: c?.ownerUid || null };
  }
  // Switching re-works out every seller's readiness for the new mode and takes listings down (or puts
  // them back up) to match. Sellers who haven't set up payouts on RichGXTH's account yet go offline.
  async function setCheckoutMode(user, data = {}) {
    if (!isAdmin(user)) fail('permission-denied', 'Admins only.');
    const mode = data.mode === 'cart' ? 'cart' : 'direct';
    if (mode === 'cart' && !cartStripe) fail('failed-precondition', 'Add RichGXTH’s Stripe secret key to the Worker first (RICHGXTH_STRIPE_SECRET_KEY).');
    await db.doc('config/checkout').set({ mode, updatedAt: now(), updatedBy: user.email || '' }, { merge: true });
    const users = await db.collection('users').get();
    let ready = 0, waiting = 0;
    for (const d of users.docs) {
      const u = d.data();
      if (!sellerOk(u)) continue;
      const r = readyNow(u, mode);
      r ? ready++ : waiting++;
      await d.ref.set({ payoutsReady: r, ...(u.directReady === undefined && u.stripeAccountId ? { directReady: !!u.payoutsReady } : {}) }, { merge: true });
      await refreshListings(['sellerId', '==', d.id], { shop: !!u.shopify, payoutsReady: r, approved: true });
    }
    return { mode, ready, waiting };
  }
  // the owner's cut is transferred to this admin's own payout account on RichGXTH's platform
  async function setOwnerPayout(user) {
    if (!isAdmin(user)) fail('permission-denied', 'Admins only.');
    await db.doc('config/checkout').set({ ownerUid: user.uid, updatedAt: now() }, { merge: true });
    const u = await get(`users/${user.uid}`);
    if (u?.cartReady) await sendWaiting(user.uid);
    return { ownerUid: user.uid, ownerReady: !!u?.cartReady };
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
    if (c.listing.type === 'merch') fail('invalid-argument', 'Merch comes straight from your Shopify store. Add it there and press Sync now.');
    const id = idOf(data.id, true);
    const old = id ? await get(`listings/${id}`) : null;
    if (id && !old) fail('not-found', 'That listing doesn’t exist.');
    // editing keeps the listing official (or not); only a new listing takes the flag from the form
    const official = old ? !!old.official : !!data.official;
    if (official && !isAdmin(user)) fail('permission-denied', 'Only RichGXTH’s admins can post official drops.');
    if (!official) await requireSeller(user);
    if (old?.source === 'shopify') fail('invalid-argument', 'This item comes from Shopify. Change it in your Shopify store.');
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
    if (!shop) fail('failed-precondition', official ? 'Connect RichGXTH’s Shopify store before posting official drops.' : 'Connect your Shopify store before you list anything.');
    const vm = L.checkVariantMap(data.shopifyVariants !== undefined ? data.shopifyVariants : old?.shopifyVariants);
    if (vm?.error) fail('invalid-argument', vm.error);
    if (!vm?.['']) fail('invalid-argument', 'Link this to its product in your Shopify store, so the sale is recorded there.');
    const listed = data.listed !== false;
    const doc = {
      ...c.listing, official, imageKey, previewKey, listed, deleted: false, shopifyVariants: vm, shopifyTitle: String(data.shopifyTitle || old?.shopifyTitle || '').slice(0, 120),
      sellerId: owner,
      sellerName: official ? 'RichGXTH' : displayName(u, owner === user.uid ? user : {}),
      sellerHandle: official ? null : (await get(`profiles/${owner}`))?.handle || null,
      active: liveFor({ listed, deleted: false, official }, { shop: true, payoutsReady: !!u?.payoutsReady, approved: sellerOk(u) }),
      updatedAt: ts(),
    };
    const ref = id ? db.doc(`listings/${id}`) : db.collection('listings').doc();
    if (old) await ref.update(doc);
    else await ref.set({ ...doc, sold: 0, createdAt: ts() });
    await db.doc(`listingsPrivate/${ref.id}`).set({ fileKey, sellerId: owner }, { merge: true });
    return { id: ref.id, active: doc.active, needsPayouts: listed && !doc.active };
  }

  async function saveBundle(user, data = {}) {
    const official = !!data.official;
    if (official && !isAdmin(user)) fail('permission-denied', 'Only RichGXTH’s admins can make official bundles.');
    if (!official) await requireSeller(user);
    const id = idOf(data.id, true);
    const old = id ? await get(`listings/${id}`) : null;
    if (id && (!old || old.type !== 'bundle' || old.deleted)) fail('not-found', 'That bundle doesn’t exist.');
    if (old && old.sellerId !== user.uid && !isAdmin(user)) fail('permission-denied', 'That isn’t your bundle.');
    const owner = old ? old.sellerId : user.uid;
    const ownerKey = (old ? old.official : official) ? 'official' : owner;
    const comps = {};
    for (const pid of [...new Set((Array.isArray(data.items) ? data.items : []).map(String))].slice(0, 9)) comps[pid] = await get(`listings/${pid}`);
    const c = L.checkBundle(data, comps, ownerKey);
    if (c.error) fail('invalid-argument', c.error);
    const isOfficial = ownerKey === 'official';
    const u = await get(`users/${owner}`);
    const shop = isOfficial ? await get('config/officialShop') : u?.shopify;
    if (!shop) fail('failed-precondition', isOfficial ? 'Connect RichGXTH’s Shopify store first.' : 'Connect your Shopify store before you list anything.');
    const listed = data.listed !== false;
    const first = c.bundle.parts.find(p => p.imageUrl || p.imageKey) || {};
    const doc = {
      ...c.bundle, official: isOfficial, listed, deleted: false, imageUrl: first.imageUrl || null, imageKey: first.imageKey || null,
      sellerId: owner,
      sellerName: isOfficial ? 'RichGXTH' : displayName(u, owner === user.uid ? user : {}),
      sellerHandle: isOfficial ? null : (await get(`profiles/${owner}`))?.handle || null,
      active: liveFor({ listed, deleted: false, official: isOfficial }, { shop: true, payoutsReady: !!u?.payoutsReady, approved: sellerOk(u) }),
      updatedAt: ts(),
    };
    const ref = id ? db.doc(`listings/${id}`) : db.collection('listings').doc();
    if (old) await ref.update(doc);
    else await ref.set({ ...doc, sold: 0, createdAt: ts() });
    return { id: ref.id, active: doc.active, needsPayouts: listed && !doc.active };
  }

  async function deleteListing(user, data = {}) {
    const l = await get(`listings/${idOf(data.id)}`);
    if (!l) fail('not-found', 'That listing doesn’t exist.');
    if (l.sellerId !== user.uid && !isAdmin(user)) fail('permission-denied', 'That isn’t your listing.');
    // kept, not erased: past buyers still need their downloads
    await db.doc(`listings/${l.id}`).update({ deleted: true, listed: false, active: false, updatedAt: ts() });
    return { ok: true };
  }

  // ---------- checkout ----------
  // the cart's listings (and the items inside bundles), and which beats/songs the buyer already owns
  async function loadCart(user, data) {
    const items = Array.isArray(data.items) ? data.items.slice(0, 30) : [];
    const ids = [...new Set(items.map(i => String(i?.id || '')).filter(Boolean))];
    const listings = {}, purchased = new Set();
    const load = async id => {
      if (id in listings) return listings[id];
      const l = await get(`listings/${id}`);
      listings[id] = l || undefined;
      if (l && L.DIGITAL.has(l.type) && await get(`purchases/${user.uid}_${id}`)) purchased.add(id);
      return l;
    };
    for (const id of ids) {
      const l = await load(id);
      if (l?.type === 'bundle') for (const pid of (l.items || []).slice(0, 8)) await load(String(pid));
    }
    for (const k of Object.keys(listings)) if (!listings[k]) delete listings[k];
    return { items, listings, purchased };
  }

  // Single-cart checkout on RichGXTH's own account: one payment, one order per seller.
  async function cartCheckout(user, data = {}) {
    if (!cartStripe) fail('failed-precondition', 'Checkout is being moved to RichGXTH’s own Stripe account and isn’t ready yet. Try again soon.');
    const { items, listings, purchased } = await loadCart(user, data);
    const settings = await loadSettings();
    const c = L.quoteCart(items, listings, purchased, settings);
    if (c.error) fail('failed-precondition', c.error);
    for (const q of c.groups) {
      if (q.official) continue;
      if (q.sellerId === user.uid) fail('failed-precondition', 'You can’t buy your own listing. Take it out of your cart.');
      const seller = await get(`users/${q.sellerId}`);
      if (!seller?.cartReady) fail('failed-precondition', `${q.sellerName || 'A seller in your cart'} can’t take payments right now. Remove their items and try again.`);
    }
    for (const q of c.groups) await checkLiveStock(q, listings, q.official ? 'official' : q.sellerId);
    const { ownerUid } = await loadCheckout();
    const cartRef = db.collection('carts').doc();
    const orderIds = [];
    for (const q of c.groups) {
      const ref = db.collection('orders').doc();
      orderIds.push(ref.id);
      const order = {
        buyerId: user.uid, buyerName: user.name || '', buyerEmail: user.email || '',
        sellerId: q.sellerId, sellerName: q.sellerName, official: q.official,
        lines: q.lines, total: q.total, fee: q.fee, shipping: null, needsShipping: q.shipping,
        split: q.split, rates: settings, checkoutMode: 'cart', cartId: cartRef.id,
        status: 'pending', createdAt: ts(),
      };
      order.transfers = L.transferPlan(order, ownerUid);
      await ref.set(order);
    }
    await cartRef.set({ buyerId: user.uid, orderIds, total: c.total, status: 'pending', createdAt: ts() });
    const meta = { app: 'richgxth', kind: 'richgxth-cart', cartId: cartRef.id, uid: user.uid };
    try {
      const lines = c.groups.flatMap(q => q.lines.map(x => ({ quantity: x.qty, price_data: { currency: 'usd', unit_amount: x.unit,
        product_data: { name: x.size ? `${x.title} (${x.size})` : x.title, description: `Sold by ${q.sellerName || 'RichGXTH'}` } } })));
      const session = await cartStripe.checkout.sessions.create({
        mode: 'payment',
        line_items: lines,
        ...(c.shipping ? { shipping_address_collection: { allowed_countries: ['US', 'CA'] } } : {}),
        payment_intent_data: { transfer_group: cartRef.id, metadata: meta },
        customer_email: user.email || undefined,
        metadata: meta,
        success_url: `${appUrl}/#/library?paid=${cartRef.id}`,
        cancel_url: `${appUrl}/#/cart`,
      }, { idempotencyKey: `cart_${cartRef.id}` });
      await cartRef.update({ sessionId: session.id });
      return { url: session.url, orderId: cartRef.id };
    } catch (e) {
      await cartRef.update({ status: 'failed' });
      for (const id of orderIds) await db.doc(`orders/${id}`).update({ status: 'failed' });
      throw e;
    }
  }

  // Sends one order's planned transfers. Each one is sent once (idempotency key per order and role);
  // a transfer whose payout account isn't ready yet waits, and goes out when that account is ready.
  async function sendTransfers(orderId) {
    const o = await get(`orders/${orderId}`);
    if (!o || o.status !== 'paid' || o.checkoutMode !== 'cart' || !cartStripe) return null;
    const { ownerUid } = await loadCheckout();
    const tr = { ...(o.transfers || {}) };
    let charge = o.chargeId || null;
    for (const role of Object.keys(tr)) {
      const t = { ...tr[role] };
      if (t.status === 'sent') continue;
      if (role === 'owner' && !t.uid) t.uid = ownerUid;
      const u = t.uid ? await get(`users/${t.uid}`) : null;
      if (!u?.cartAccountId || !u.cartReady) { tr[role] = { ...t, status: 'waiting', note: t.uid ? 'payout account not set up yet' : 'no owner payout account chosen yet' }; continue; }
      try {
        if (!charge && o.paymentIntent) charge = (await cartStripe.paymentIntents.retrieve(o.paymentIntent)).latest_charge || null;
        const x = await cartStripe.transfers.create({
          amount: t.amount, currency: 'usd', destination: u.cartAccountId, transfer_group: o.cartId,
          ...(charge ? { source_transaction: charge } : {}),
          description: role === 'owner' ? `Owner's cut, order ${orderId}` : `Your share, order ${orderId}`,
          metadata: { app: 'richgxth', orderId, role },
        }, { idempotencyKey: `tr_${orderId}_${role}` });
        tr[role] = { ...t, status: 'sent', transferId: x.id, destination: u.cartAccountId, sentAt: now(), note: null };
      } catch (e) {
        if (e.type !== 'StripeError') throw e;
        tr[role] = { ...t, status: 'failed', note: String(e.message || 'Stripe refused the transfer').slice(0, 200) };
      }
    }
    const done = Object.values(tr).every(t => t.status === 'sent');
    await db.doc(`orders/${orderId}`).update({ transfers: tr, transfersDone: done, ...(charge ? { chargeId: charge } : {}) });
    return tr;
  }
  // everything still owed to this person (their payout account just became ready)
  async function sendWaiting(uid) {
    const r = await db.collection('orders').where('transfersDone', '==', false).get();
    let n = 0;
    const { ownerUid } = await loadCheckout();
    for (const d of r.docs) {
      const t = d.data().transfers || {};
      if (Object.values(t).some(x => x.status !== 'sent' && (x.uid === uid || (!x.uid && ownerUid === uid)))) { await sendTransfers(d.id); n++; }
    }
    return n;
  }
  // admin: try again for one order, or every order with money still owed
  async function retryTransfers(user, data = {}) {
    if (!isAdmin(user)) fail('permission-denied', 'Admins only.');
    const ids = data.orderId ? [idOf(data.orderId)] : (await db.collection('orders').where('transfersDone', '==', false).get()).docs.map(d => d.id);
    const out = {};
    for (const id of ids.slice(0, 200)) out[id] = await sendTransfers(id);
    return { tried: Object.keys(out).length, orders: out };
  }

  async function checkout(user, data = {}) {
    if ((await loadCheckout()).mode === 'cart') return cartCheckout(user, data);
    const { items, listings, purchased } = await loadCart(user, data);
    const settings = await loadSettings();
    const q = L.quote(items, listings, purchased, settings);
    if (q.error) fail('failed-precondition', q.error);
    let account = null;
    if (!q.official) {
      if (q.sellerId === user.uid) fail('failed-precondition', 'You can’t buy your own listing.');
      const seller = await get(`users/${q.sellerId}`);
      if (!seller?.stripeAccountId || !seller.payoutsReady) fail('failed-precondition', `${q.sellerName || 'This seller'} can’t take payments right now.`);
      account = seller.stripeAccountId;
    }
    await checkLiveStock(q, listings, q.official ? 'official' : q.sellerId);
    const orderRef = db.collection('orders').doc();
    await orderRef.set({
      buyerId: user.uid, buyerName: user.name || '', buyerEmail: user.email || '',
      sellerId: q.sellerId, sellerName: q.sellerName, official: q.official,
      lines: q.lines, total: q.total, fee: q.fee, shipping: null, needsShipping: q.shipping,
      split: q.split, rates: settings,
      status: 'pending', createdAt: ts(),
    });
    const meta = { app: 'richgxth', kind: 'richgxth', orderId: orderRef.id, uid: user.uid, m_no: '1' };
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
  async function handleEvent(event, which = 'direct') {
    const o = event.data?.object || {};
    if (event.type === 'account.updated') return syncAccount(o, which);
    if (o.metadata?.kind === 'richgxth-cart') return which === 'cart' ? cartEvent(event, o) : 'ignored';
    if (!['richgxth', 'burrow'].includes(o.metadata?.app)) return 'ignored'; // a Nightdrive payment on the shared account
    if (event.type === 'checkout.session.expired') {
      const ord = await get(`orders/${o.metadata.orderId}`);
      if (ord?.status === 'pending') await db.doc(`orders/${ord.id}`).update({ status: 'expired' });
      return 'expired';
    }
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      if (o.payment_status !== 'paid') return 'unpaid';
      const marker = db.doc(`richgxthPayments/${o.id}`);
      const first = await db.runTransaction(async tx => {
        if ((await tx.get(marker)).exists) return false;
        tx.set(marker, { orderId: o.metadata.orderId, amount: o.amount_total, paymentIntent: o.payment_intent || null, at: ts() });
        return true;
      });
      if (!first) return 'duplicate';
      const r = await orderPaid(o, event.account || null);
      if (r === 'paid') await pushToShopify(o.metadata.orderId);
      return r;
    }
    return 'ignored';
  }

  async function cartEvent(event, o) {
    const cart = await get(`carts/${o.metadata.cartId}`);
    if (!cart) return 'missing';
    if (event.type === 'checkout.session.expired') {
      if (cart.status !== 'pending') return 'ignored';
      await db.doc(`carts/${cart.id}`).update({ status: 'expired' });
      for (const id of cart.orderIds) { const ord = await get(`orders/${id}`); if (ord?.status === 'pending') await db.doc(`orders/${id}`).update({ status: 'expired' }); }
      return 'expired';
    }
    if (event.type !== 'checkout.session.completed' && event.type !== 'checkout.session.async_payment_succeeded') return 'ignored';
    if (o.payment_status !== 'paid') return 'unpaid';
    const marker = db.doc(`richgxthPayments/${o.id}`);
    const first = await db.runTransaction(async tx => {
      if ((await tx.get(marker)).exists) return false;
      tx.set(marker, { cartId: cart.id, amount: o.amount_total, paymentIntent: o.payment_intent || null, at: ts() });
      return true;
    });
    if (!first) return 'duplicate';
    await db.doc(`carts/${cart.id}`).update({ status: 'paid', paidAt: ts(), paymentIntent: o.payment_intent || null });
    for (const id of cart.orderIds) {
      const r = await orderPaid({ ...o, metadata: { ...o.metadata, orderId: id } }, null);
      if (r !== 'paid') continue;
      await db.doc(`orders/${id}`).update({ transfersDone: false });
      await pushToShopify(id);
      await sendTransfers(id);
    }
    return 'paid';
  }

  async function orderPaid(o, account) {
    const ref = db.doc(`orders/${o.metadata.orderId}`);
    const ship = o.collected_information?.shipping_details || o.shipping_details || null;
    return db.runTransaction(async tx => {
      const s = await tx.get(ref);
      if (!s.exists) return 'missing';
      const order = s.data();
      const flat = L.flatLines(order.lines);
      const ids = [...new Set([...order.lines.map(l => l.id), ...flat.map(l => l.id)])];
      const snaps = {};
      for (const id of ids) snaps[id] = await tx.get(db.doc(`listings/${id}`));
      for (const id of ids) {
        const snap = snaps[id];
        if (!snap.exists) continue;
        const qty = [...order.lines.filter(l => l.parts && l.id === id), ...flat.filter(l => l.id === id)].reduce((n, l) => n + l.qty, 0);
        const l = snap.data();
        const upd = { sold: inc(qty) };
        if (l.type === 'merch' && l.stock != null) upd.stock = Math.max(0, Number(l.stock) - qty);
        tx.update(db.doc(`listings/${id}`), upd);
      }
      for (const line of flat) {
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
    const o = await get(`orders/${idOf(data.orderId)}`);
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
    const id = idOf(data.listingId);
    const l = await get(`listings/${id}`);
    if (!l || !L.DIGITAL.has(l.type)) fail('not-found', 'That file doesn’t exist.');
    const owns = l.sellerId === user.uid || isAdmin(user) || !!(await get(`purchases/${user.uid}_${id}`));
    if (!owns) fail('permission-denied', 'Buy it first to download it.');
    const exp = Math.floor(now() / 1000) + 600;
    const s = await sign(`${id}.${user.uid}.${exp}`);
    return { path: `/dl/${encodeURIComponent(id)}?u=${encodeURIComponent(user.uid)}&e=${exp}&s=${s}` };
  }

  // checks a /dl link made above and returns { key, filename } for the private file
  // compares without leaking how many characters matched
  const sameString = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
  async function resolveDownload(id, uid, exp, s) {
    if (!(Number(exp) > now() / 1000)) return null;
    if (!sameString(String(s), await sign(`${id}.${uid}.${exp}`))) return null;
    const [l, p] = await Promise.all([get(`listings/${id}`), get(`listingsPrivate/${id}`)]);
    if (!l || !p?.fileKey) return null;
    const ext = (p.fileKey.match(/\.([a-z0-9]{1,5})$/i) || [, 'bin'])[1];
    return { key: p.fileKey, filename: `${l.title.replace(/[^\w\- ]+/g, '').trim() || 'download'}.${ext}` };
  }

  // ---------- uploads ----------
  // Only approved sellers (and admins) can upload, with a daily limit so storage can't be run up.
  const UPLOAD_DAY = { files: 150, bytes: 3e9 };
  async function allowUpload(user, size) {
    await requireSeller(user);
    const ref = db.doc(`uploadQuota/${user.uid}_${L.dayKey(now())}`);
    await db.runTransaction(async tx => {
      const q = (await tx.get(ref)).data() || {};
      if ((q.files || 0) + 1 > UPLOAD_DAY.files || (q.bytes || 0) + size > UPLOAD_DAY.bytes) fail('resource-exhausted', 'You’ve hit today’s upload limit. Try again tomorrow, or ask RichGXTH to raise it.');
      tx.set(ref, { uid: user.uid, files: (q.files || 0) + 1, bytes: (q.bytes || 0) + size, at: now() });
    });
    return true;
  }

  // ---------- upcoming drops (admins announce them; shown on the Drops page) ----------
  async function saveDrop(user, data = {}) {
    if (!isAdmin(user)) fail('permission-denied', 'Only RichGXTH’s admins can announce drops.');
    const c = L.checkDrop(data, now());
    if (c.error) fail('invalid-argument', c.error);
    const ref = data.id ? db.doc(`drops/${idOf(data.id)}`) : db.collection('drops').doc();
    await ref.set({ ...c.drop, updatedAt: ts() }, { merge: true });
    return { id: ref.id };
  }

  // ---------- upcoming shows (admins add them, with their own ticket links) ----------
  async function saveShow(user, data = {}) {
    if (!isAdmin(user)) fail('permission-denied', 'Only RichGXTH’s admins can add shows.');
    const c = L.checkShow(data, now());
    if (c.error) fail('invalid-argument', c.error);
    const ref = data.id ? db.doc(`shows/${idOf(data.id)}`) : db.collection('shows').doc();
    await ref.set({ ...c.show, updatedAt: ts() }, { merge: true });
    return { id: ref.id };
  }
  async function deleteShow(user, data = {}) {
    if (!isAdmin(user)) fail('permission-denied', 'Only RichGXTH’s admins can remove shows.');
    await db.doc(`shows/${idOf(data.id)}`).delete();
    return { ok: true };
  }
  // shows from earlier today on (a show stays up until the next day), soonest first
  async function publicShows() {
    const r = await db.collection('shows').get(); // a short list; the client only does == queries
    const from = now() - 864e5;
    return r.docs.filter(d => d.data().at >= from).map(d => { const x = d.data(); return { id: d.id, title: x.title, at: x.at, venue: x.venue || '', city: x.city || '', url: x.url || '', linkLabel: x.linkLabel || 'Tickets', note: x.note || '' }; })
      .sort((a, b) => a.at - b.at).slice(0, 60);
  }

  async function deleteDrop(user, data = {}) {
    if (!isAdmin(user)) fail('permission-denied', 'Only RichGXTH’s admins can remove drops.');
    await db.doc(`drops/${idOf(data.id)}`).delete();
    return { ok: true };
  }

  return { allowUpload, saveShow, deleteShow, publicShows, setCheckoutMode, setOwnerPayout, retryTransfers, sendTransfers, loadCheckout, saveBundle, adminEarnings, computeHome, publicHome, publicArtists, adminHome, setArtistOfMonth, setRoster, myProfile, saveMyProfile, saveProfileImage, profileImage, publicProfile, postComment, deleteComment, hit, myStats, applySeller, sellerApplications, reviewSeller, saveSettings, publicSettings, loadSettings, syncShopify, syncAll, shopifyProducts, pushToShopify, resendToShopify, setListed, connectShopify, disconnectShopify, saveDrop, deleteDrop, me, saveProfile, connectOnboard, payoutStatus, syncAccount, saveListing, deleteListing, checkout, handleEvent, markShipped, officialOrders, downloadLink, resolveDownload, isAdmin };
}
