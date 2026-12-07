// Cloudflare Worker entry point. Files in public/ are served by Cloudflare's static assets;
// the API, media, downloads and the Stripe webhook come here (app.js).
import { handleRequest, handleScheduled } from './app.js';

const API = /^\/(api\/|media\/|dl\/|stripe-webhook$)/;

export default {
  fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (API.test(pathname) || !env.ASSETS) return handleRequest(req, env);
    return env.ASSETS.fetch(req);
  },
  scheduled(event, env, ctx) {
    ctx.waitUntil(handleScheduled(env));
  },
};
