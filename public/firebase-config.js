// Firebase web app config for The Burrow. Paste the values from
// Firebase console → Project settings → Your apps → Web app. They are meant to be public:
// access is controlled by firestore.rules and Firebase Auth.
// While apiKey is empty the site runs in preview mode (no sign-in, no listings).
export const firebaseConfig = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
};

// The Cloudflare Worker that handles payments, uploads and downloads (it also serves the site).
export const apiUrl = 'https://theburrow.creynolds1126-2006.workers.dev';

// Where the Shows section points.
export const nightdriveUrl = 'https://nightdrive.life';
