// Cloudflare Pages Functions: every /api/... request lands here and is passed to the same
// handlers as before (api/*.js, written in the Vercel style (req, res)). This small adapter
// turns the Cloudflare Request into a req/res pair and the result back into a Response.
import lead from '../../api/lead.js';
import confirm from '../../api/confirm.js';
import telegram from '../../api/telegram.js';
import daily from '../../api/daily.js';
import unsubscribe from '../../api/unsubscribe.js';
import slots from '../../api/slots.js';
import book from '../../api/book.js';
import stripe from '../../api/stripe.js';
import booking from '../../api/booking.js';
import promo from '../../api/promo.js';

const ROUTES = { lead, confirm, telegram, daily, unsubscribe, slots, book, stripe, booking, promo };

export async function onRequest(ctx) {
  const { request, env, params } = ctx;
  // secrets and variables of the Pages project, read by the handlers through process.env
  for (const [k, v] of Object.entries(env || {})) if (typeof v === 'string') process.env[k] = v;

  const name = (Array.isArray(params.path) ? params.path : [params.path]).filter(Boolean)[0];
  const handler = ROUTES[name];
  if (!handler) return new Response('Not found', { status: 404 });

  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const headers = {};
  for (const [k, v] of request.headers) headers[k.toLowerCase()] = v;
  if (!headers['x-forwarded-for']) headers['x-forwarded-for'] = request.headers.get('cf-connecting-ip') || '';

  let body, raw;
  if (method !== 'GET' && method !== 'HEAD') {
    raw = await request.text();
    const type = headers['content-type'] || '';
    if (type.includes('application/json')) { try { body = JSON.parse(raw || '{}'); } catch (e) { body = raw; } }
    else if (type.includes('application/x-www-form-urlencoded')) body = Object.fromEntries(new URLSearchParams(raw));
    else body = raw;
  }
  const req = { method, headers, body, rawBody: raw, query: Object.fromEntries(url.searchParams), url: url.pathname + url.search };

  let status = 200, payload = null;
  const out = new Headers();
  const res = {
    status(code) { status = code; return res; },
    setHeader(k, v) { out.set(k, String(v)); return res; },
    getHeader(k) { return out.get(k); },
    json(obj) { if (!out.has('content-type')) out.set('content-type', 'application/json; charset=utf-8'); payload = JSON.stringify(obj); return res; },
    send(b) { payload = typeof b === 'object' && b !== null && !(b instanceof Uint8Array) ? JSON.stringify(b) : b; return res; },
    end(b) { if (b != null) payload = b; return res; },
    redirect(a, b) { const [code, loc] = typeof a === 'number' ? [a, b] : [302, a]; status = code; out.set('location', loc); return res; },
  };
  Object.defineProperty(res, 'statusCode', { get: () => status, set: v => { status = v; } });

  try {
    await handler(req, res);
  } catch (e) {
    console.error(name, e && e.stack || e);
    return new Response('Server error', { status: 500 });
  }
  return new Response(status === 204 || status === 304 ? null : payload, { status, headers: out });
}
