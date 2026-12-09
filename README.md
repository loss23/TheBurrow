# RichGXTH

(The repo, Worker and Firebase project keep their original `theburrow` names so existing links, keys and payments keep working.)

Merch, beats and songs from the underground. Fans buy, producers and artists sell, and upcoming drops wait in buried crates you dig down to.

- **Shop:** merch (with sizes and stock), beats and songs with audio previews you can play on the site.
- **Cart and checkout:** Stripe Checkout, one seller per checkout. Merch asks for a shipping address.
- **Library:** buyers download the beats and songs they own, and track merch orders.
- **Sell:** anyone can sign in, connect Stripe payouts, upload previews, full files and pictures, and list items. Sellers see their sales and mark merch shipped.
- **Fees:** the platform keeps **5%** of community sales, taken automatically by Stripe. **Official RichGXTH drops** are sold by the platform itself with no fee.
- **Drops:** admins announce upcoming drops. The Drops page is "The Dig": a carved countdown to the next drop at the surface, then you scroll down through five layers of earth (with a depth meter) and each drop is a buried crate that bursts open when you reach it. Click the dirt to dig holes and find loot.

Everything runs on **free plans**: Firebase Spark (sign-in and database), Cloudflare Workers (site, API, payments) and Cloudflare R2 (files, free up to 10 GB). It uses the **same Stripe account as Nightdrive** (Stripe Connect, Express accounts where Stripe covers losses).

---

## How it fits together

```
public/                the website (plain HTML/CSS/JS modules, no build step)
  firebase-config.js   Firebase web config + apiUrl (the Worker's address)
  js/app.js            router and pages: shop, item, cart, library, sell
  js/drops.js          the Drops page ("The Dig")
  js/api.js            Firebase Auth + Firestore reads; calls to the Worker
  js/logic.js          copy of server/logic.js (run ./sync-shared.sh after editing the server copy)
  art/*.png            the hand-drawn collage pieces (eyes, angels, Greek symbols, money, paper, tape…)
tools/art/             the drawings behind art/*.png: edit pieces.py, then run python3 tools/art/render.py
server/                Cloudflare Worker, no npm packages needed at runtime
  app.js               routes: /api/<action>, /api/upload, /media/*, /dl/*, /stripe-webhook
  handlers.js          payouts, listings, checkout, webhook, downloads, drops
  logic.js             fees, listing checks, cart quotes (master copy)
  lib/                 Firestore over REST, Firebase sign-in checks, small Stripe client (shared with Nightdrive)
  test/                run with: cd server && npm test
firestore.rules        browsers can only read; all writes go through the Worker
wrangler.toml          the Worker, its R2 bucket and settings
```

**Rule of thumb:** the browser never writes anything. Listings, orders, purchases, payouts and drops are written only by the Worker, so nobody can change a price, mark something paid or give themselves a download.

**Files:** pictures and audio previews are public at `/media/pub/...`. Full beat and song files are kept private and are only handed out through a download link that expires after 10 minutes and is made only for the seller, an admin or someone who bought it.

**Sharing Stripe with Nightdrive:** every RichGXTH checkout is tagged `app=burrow`, and seller accounts carry `burrow_uid` (not `uid`). Each app's webhook ignores the other app's events.

---

## Going live

### 1. Firebase (Spark plan, free)

1. The project is `theburrow-e693a`, and its web config is already in `public/firebase-config.js`.
2. **Authentication → Sign-in method:** turn on **Google** and **Email/Password**. Under **Settings → Authorized domains**, add `theburrow.creynolds1126-2006.workers.dev` and `loss23.github.io`.
3. **Firestore Database:** create it in production mode.
4. **Project settings → Service accounts → Generate new private key.** Keep the JSON private. You'll paste it into Cloudflare in step 3.
5. Deploy the security rules (the project ID is already in `.firebaserc` and `wrangler.toml`):
   ```sh
   npm install -g firebase-tools
   firebase login
   firebase deploy --only firestore
   ```

### 2. Cloudflare R2 (file storage)

In the Cloudflare dashboard, open **R2** and turn it on. Cloudflare asks for a payment method, but R2 is free up to 10 GB of storage and 1 million uploads a month, with no download fees. Then:

```sh
npx wrangler r2 bucket create theburrow-media
```

### 3. The Worker

From the repo root:

```sh
npx wrangler login
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT   # paste the whole JSON from step 1.5
npx wrangler secret put STRIPE_SECRET_KEY          # the Nightdrive Stripe account's sk_test_…
npx wrangler secret put DOWNLOAD_SECRET            # any long random string
npx wrangler secret put STRIPE_WEBHOOK_SECRET      # placeholder for now; set in step 4
npx wrangler deploy
```

Put your own email in `ADMIN_EMAILS` in `wrangler.toml` (comma separated for more than one) so you can post official drops and announce upcoming drops. The email has to be verified, which Google sign-in always is.

Check <https://theburrow.creynolds1126-2006.workers.dev/api/health>: everything under `configured` should be `true`.

### 4. Stripe webhooks

In the Nightdrive Stripe account, go to **Developers → Webhooks → Add endpoint** and create **two** endpoints for `https://theburrow.creynolds1126-2006.workers.dev/stripe-webhook`:

1. **Connected accounts:** `account.updated`, `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`.
2. **Your account:** the three `checkout.session.*` events (official drops are charged here).

Save both signing secrets together:

```sh
npx wrangler secret put STRIPE_WEBHOOK_SECRET   # whsec_aaa,whsec_bbb
```

### 5. Test (still in Stripe test mode)

1. Sign in, open **Sell**, set up payouts with Stripe's test details (routing `110000000`, account `000123456789`).
2. Post a beat with a preview and a full file. It goes live once payouts are ready.
3. In another browser, sign in as someone else, add the beat to the cart and pay with `4242 4242 4242 4242`.
4. The beat appears in that person's **Library** with a Download button, and the sale shows under **Sell → Sales**, with the 5% fee in Stripe under **Connect → Collected fees**.
5. As an admin, add an upcoming drop under **Sell → Admin: upcoming drops** and check the **Drops** page.

The site is also published to GitHub Pages at <https://loss23.github.io/TheBurrow/> on every push to `main` (set **Settings → Pages → Source** to **GitHub Actions**). The Worker address is the main one, because Stripe returns buyers there.
