// Data layer: Firebase Auth + Firestore reads in the browser; anything involving money, uploads
// or downloads goes through the Cloudflare Worker, signed with the user's Firebase ID token.
import { firebaseConfig, apiUrl } from '../firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.4.0';
export const configured = !!firebaseConfig.apiKey;
const API = String(apiUrl || '').replace(/\/$/, '');
export const mediaUrl = key => key ? `${API}/media/${key.split('/').map(encodeURIComponent).join('/')}` : '';

let fb = null, current = null, profile = null;
const listeners = new Set();
const emit = () => listeners.forEach(cb => cb(current, profile));

const ready = (async () => {
  if (!configured) return;
  const [appM, authM, fsM] = await Promise.all([import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-auth.js`), import(`${SDK}/firebase-firestore.js`)]);
  const app = appM.initializeApp(firebaseConfig);
  fb = { ...authM, ...fsM, auth: authM.getAuth(app), db: fsM.getFirestore(app) };
  await new Promise(res => {
    let first = true;
    fb.onAuthStateChanged(fb.auth, async u => {
      current = u ? { uid: u.uid, name: u.displayName || '', email: u.email || '' } : null;
      profile = null;
      if (u) profile = await call('me').then(p => { api.profileError = null; return p; }).catch(e => { api.profileError = e.message; return null; });
      emit();
      if (first) { first = false; res(); }
    });
  });
})().catch(e => console.error('Firebase failed to start', e));

const nice = e => {
  const m = {
    'auth/invalid-credential': 'Wrong email or password.', 'auth/email-already-in-use': 'That email already has an account. Sign in instead.',
    'auth/weak-password': 'Use a password with at least 6 characters.', 'auth/popup-closed-by-user': 'The sign-in window was closed.',
    'auth/too-many-requests': 'Too many tries. Wait a minute and try again.', 'auth/invalid-email': 'That email doesn’t look right.',
    'permission-denied': 'You don’t have permission to see that.', unavailable: 'Can’t reach the server. Check your connection.',
  };
  return new Error(m[e?.code] || e?.message || 'Something went wrong.');
};

async function token() {
  if (!fb?.auth.currentUser) throw new Error('Sign in first.');
  return fb.auth.currentUser.getIdToken();
}

export async function call(name, data) {
  let res;
  try {
    res = await fetch(`${API}/api/${name}`, { method: 'POST', headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(data || {}) });
  } catch (e) { if (e.message === 'Sign in first.') throw e; throw new Error('Couldn’t reach the server. Check your connection and try again.'); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error?.message || 'Something went wrong. Try again.');
  return body;
}

// Uploads one file to the Worker (stored in R2). onProgress gets 0..1.
export async function upload(kind, file, onProgress) {
  const t = await token();
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `${API}/api/upload?kind=${kind}`);
    x.setRequestHeader('Authorization', `Bearer ${t}`);
    x.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    x.upload.onprogress = e => e.lengthComputable && onProgress?.(e.loaded / e.total);
    x.onload = () => {
      let b = {}; try { b = JSON.parse(x.responseText); } catch {}
      x.status === 200 && b.key ? resolve(b.key) : reject(new Error(b.error?.message || 'The upload failed. Try again.'));
    };
    x.onerror = () => reject(new Error('The upload failed. Check your connection.'));
    x.send(file);
  });
}

// Shrinks a picture in the browser before uploading (keeps uploads small and fast).
export async function shrinkImage(file, max = 1400) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.86));
  return blob && blob.size < file.size ? new File([blob], 'image.jpg', { type: 'image/jpeg' }) : file;
}

let shopCache = null;
const rows = snap => snap.docs.map(d => ({ id: d.id, ...d.data() }));
const ms = t => t?.toMillis ? t.toMillis() : Number(t) || 0;
const newest = (a, b) => ms(b.createdAt || b.at) - ms(a.createdAt || a.at);

export const api = {
  configured, ready,
  get user() { return current; },
  get profile() { return profile; },
  onAuth(cb) { listeners.add(cb); ready.then(() => cb(current, profile)); return () => listeners.delete(cb); },
  profileError: null,
  async refreshProfile() {
    if (!current) { profile = null; emit(); return null; }
    try { profile = await call('me'); api.profileError = null; } catch (e) { api.profileError = e.message; }
    emit(); return profile;
  },

  async signInGoogle() { try { await fb.signInWithPopup(fb.auth, new fb.GoogleAuthProvider()); } catch (e) { throw nice(e); } },
  async signInEmail(email, pass) { try { await fb.signInWithEmailAndPassword(fb.auth, email, pass); } catch (e) { throw nice(e); } },
  async signUpEmail(email, pass, name) {
    try {
      const c = await fb.createUserWithEmailAndPassword(fb.auth, email, pass);
      if (name) await fb.updateProfile(c.user, { displayName: name });
      fb.sendEmailVerification(c.user).catch(() => {});
    } catch (e) { throw nice(e); }
  },
  signOut: () => fb?.signOut(fb.auth),

  // public shop
  // the shop list is kept for a minute, so moving between sections and filters doesn't re-read it
  async listings({ fresh = false } = {}) {
    if (!fb) return [];
    if (!fresh && shopCache && Date.now() - shopCache.at < 60e3) return shopCache.rows;
    try {
      const list = rows(await fb.getDocs(fb.query(fb.collection(fb.db, 'listings'), fb.where('active', '==', true), fb.limit(300)))).sort(newest);
      shopCache = { at: Date.now(), rows: list };
      return list;
    } catch (e) { throw nice(e); }
  },
  async listing(id) {
    const hit = shopCache?.rows.find(l => l.id === id);
    if (hit && Date.now() - shopCache.at < 60e3) return hit;
    return api._listingFetch(id);
  },
  async _listingFetch(id) {
    if (!fb) return null;
    try { const s = await fb.getDoc(fb.doc(fb.db, 'listings', id)); return s.exists() ? { id: s.id, ...s.data() } : null; }
    catch (e) { if (e.code === 'permission-denied') return null; throw nice(e); }
  },
  async drops() {
    if (!fb) return [];
    try { return rows(await fb.getDocs(fb.query(fb.collection(fb.db, 'drops'), fb.limit(100)))); }
    catch (e) { throw nice(e); }
  },
  // signed-in
  async myListings() { return rows(await fb.getDocs(fb.query(fb.collection(fb.db, 'listings'), fb.where('sellerId', '==', current.uid)))).filter(l => !l.deleted).sort(newest); },
  async myPurchases() { return rows(await fb.getDocs(fb.query(fb.collection(fb.db, 'purchases'), fb.where('uid', '==', current.uid)))).sort(newest); },
  async myOrders() { return rows(await fb.getDocs(fb.query(fb.collection(fb.db, 'orders'), fb.where('buyerId', '==', current.uid)))).filter(o => o.status === 'paid').sort(newest); },
  async mySales() { return rows(await fb.getDocs(fb.query(fb.collection(fb.db, 'orders'), fb.where('sellerId', '==', current.uid)))).filter(o => o.status === 'paid').sort(newest); },
  async order(id) { const s = await fb.getDoc(fb.doc(fb.db, 'orders', id)); return s.exists() ? { id: s.id, ...s.data() } : null; },
};

// the community fee, for "you keep 85%" (public; no sign-in needed)
let feesP;
export const publicFees = () => feesP ||= fetch(`${API}/api/fees`).then(r => r.ok ? r.json() : {}).catch(() => ({}));

// ---------- public profiles ----------
export async function getProfile(handle) {
  const r = await fetch(`${API}/api/profile?handle=${encodeURIComponent(handle)}`);
  if (r.status === 404) return null;
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error?.message || 'The profile didn’t load. Try again.');
  return body;
}
export const profileImg = (uid, kind, v) => v ? `${API}/api/pimg/${encodeURIComponent(uid)}/${kind}?v=${v}` : '';
// one profile view / song play per visit; plain text so the browser doesn't preflight it
export function sendHit(uid, kind) {
  const k = `richgxth-hit:${uid}:${kind}`;
  try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); } catch { /* private mode */ }
  fetch(`${API}/api/hit`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ uid, kind }), keepalive: true }).catch(() => {});
}
// avatar: square crop; banner: wide. Returns a JPEG data URL small enough to store.
export async function pictureDataUrl(file, kind) {
  if (!/^image\//.test(file.type)) throw new Error('Pick a picture (JPG, PNG or WebP).');
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error('That picture couldn’t be opened. Try a JPG or PNG.');
  const c = document.createElement('canvas'), g = c.getContext('2d');
  if (kind === 'avatar') {
    const side = Math.min(bmp.width, bmp.height), out = Math.min(360, side);
    c.width = c.height = out;
    g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
  } else {
    const k = Math.min(1, 1400 / bmp.width);
    c.width = Math.round(bmp.width * k); c.height = Math.round(Math.min(bmp.height * k, c.width / 2));
    const srcH = c.height / k;
    g.drawImage(bmp, 0, (bmp.height - srcH) / 2, bmp.width, srcH, 0, 0, c.width, c.height);
  }
  const max = kind === 'avatar' ? 110_000 : 380_000;
  for (const q of [0.86, 0.76, 0.64, 0.5, 0.38]) {
    const url = c.toDataURL('image/jpeg', q);
    if (url.length <= max) return url;
  }
  throw new Error('That picture is too detailed to fit. Try a smaller one.');
}

// ---------- public home page data and the artist directory ----------
async function publicGet(path) {
  const r = await fetch(`${API}${path}`);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error?.message || 'That didn’t load. Try again.');
  return body;
}
export const getHome = () => publicGet('/api/home');
export const getArtists = () => publicGet('/api/artists');
export const getShows = () => publicGet('/api/shows');
