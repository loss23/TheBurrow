// Firebase web app config for The Burrow (project theburrow-e693a), from
// Firebase console → Project settings → Your apps → Web app. They are meant to be public:
// access is controlled by firestore.rules and Firebase Auth.
// Clear apiKey to run the site in preview mode (no sign-in, no listings).
export const firebaseConfig = {
  apiKey: 'AIzaSyCrThYWubsA2rWLADXKo9Ql06HGWRgNZ2s',
  authDomain: 'theburrow-e693a.firebaseapp.com',
  projectId: 'theburrow-e693a',
  storageBucket: 'theburrow-e693a.firebasestorage.app',
  messagingSenderId: '78829690591',
  appId: '1:78829690591:web:a5a88db046772d558a936a',
  measurementId: 'G-8LGWKHR1Z3',
};

// The Cloudflare Worker that handles payments, uploads and downloads (it also serves the site).
export const apiUrl = 'https://theburrow.creynolds1126-2006.workers.dev';

// Where the Shows section points.
export const nightdriveUrl = 'https://nightdrive.life';
