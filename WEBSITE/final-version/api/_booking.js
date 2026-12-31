// Online booking: catalogue, free slots (Google Calendar), Stripe Checkout and confirmation.
// Used by api/slots.js, api/book.js, api/stripe.js and api/booking.js.
//
// Cloudflare Pages secrets used here:
//   GOOGLE_SERVICE_ACCOUNT   JSON key of the Google service account (the one used for Search Console);
//                            Melissa's calendar must be shared with its e-mail ("make changes to events")
//   BOOKING_CALENDAR_ID      the calendar(s), comma-separated Gmail addresses: all of them block slots,
//                            the first one also receives the new bookings
//   STRIPE_SECRET_KEY        sk_live_... of the Melissa Photography Paris Stripe account
//   STRIPE_WEBHOOK_SECRET    whsec_... of the webhook pointing to /api/stripe
//   BOOKING_MIN_HOURS        optional, how long in advance a slot must be booked (default 12)
// Everything else (Supabase, Telegram, Resend) comes from api/_lib.js and api/_mail.js.

const L = require('./_lib');

const TZ = 'Europe/Paris';
const DEPOSIT = 50;
const VIDEO = 30;
const BUFFER_MIN = 30;   // travel time kept free before and after each session
const HOLD_MIN = 35;     // an unpaid booking blocks its slot this long (Stripe Checkout lasts 30 min)
const MAX_DAYS = 120;

// ---------------------------------------------------------------- catalogue
// prices in euros, durations in minutes; the page shows the same list
const CATALOG = {
  proposal: {
    name: { fr: 'Demande en mariage', en: 'Marriage proposal', ar: 'طلب الزواج' },
    plan: 'proposal',
    packs: {
      express: { price: 150, min: 30, name: { fr: 'Express', en: 'Express', ar: 'إكسبرس' },
        info: { fr: '30 min, 10 photos retouchées, livrées en 24 h', en: '30 min, 10 edited photos, delivered within 24 h', ar: '30 دقيقة، 10 صور معدّلة، تُسلَّم خلال 24 ساعة' } },
      expressplus: { price: 200, min: 30, videoIncluded: true, name: { fr: 'Express+', en: 'Express+', ar: 'إكسبرس+' },
        info: { fr: '30 min, 20+ photos retouchées et la vidéo Reel offerte, livrées en 24 h', en: '30 min, 20+ edited photos plus the Reel video, delivered within 24 h', ar: '30 دقيقة، أكثر من 20 صورة معدّلة مع فيديو ريل مجاني، خلال 24 ساعة' } },
      hour: { price: 290, min: 60, name: { fr: 'Une heure', en: 'One hour', ar: 'ساعة كاملة' },
        info: { fr: '1 h, 20+ photos retouchées, livrées en 24 h', en: '1 h, 20+ edited photos, delivered within 24 h', ar: 'ساعة، أكثر من 20 صورة معدّلة، خلال 24 ساعة' } },
    },
  },
  couple: {
    name: { fr: 'Séance couple', en: 'Couple session', ar: 'جلسة للزوجين' },
    plan: 'day',
    packs: {
      couple45: { price: 170, min: 45, name: { fr: '45 min', en: '45 min', ar: '45 دقيقة' },
        info: { fr: '45 min, 15+ photos retouchées, galerie privée', en: '45 min, 15+ edited photos, private gallery', ar: '45 دقيقة، أكثر من 15 صورة معدّلة، معرض خاص' } },
      couple60: { price: 200, min: 60, name: { fr: 'Une heure', en: 'One hour', ar: 'ساعة' },
        info: { fr: '1 h, 20+ photos retouchées, galerie privée', en: '1 h, 20+ edited photos, private gallery', ar: 'ساعة، أكثر من 20 صورة معدّلة، معرض خاص' } },
      couple: { price: 250, min: 90, name: { fr: 'Séance couple', en: 'Couple session', ar: 'جلسة للزوجين' },
        info: { fr: '1 h 30, 25+ photos retouchées, galerie privée', en: '1h30, 25+ edited photos, private gallery', ar: 'ساعة ونصف، أكثر من 25 صورة معدّلة، معرض خاص' } },
    },
  },
  portrait: {
    name: { fr: 'Portrait', en: 'Portrait', ar: 'بورتريه' },
    plan: 'day',
    packs: {
      portrait: { price: 150, min: 60, name: { fr: 'Portrait', en: 'Portrait', ar: 'بورتريه' },
        info: { fr: '1 h, photos retouchées, galerie privée', en: '1 h, edited photos, private gallery', ar: 'ساعة، صور معدّلة، معرض خاص' } },
    },
  },
  family: {
    name: { fr: 'Famille ou amis', en: 'Family or friends', ar: 'عائلة أو أصدقاء' },
    plan: 'day',
    packs: {
      fam4: { price: 220, min: 60, name: { fr: '3 ou 4 personnes', en: '3 or 4 people', ar: '3 أو 4 أشخاص' },
        info: { fr: '1 h, 25+ photos retouchées', en: '1 h, 25+ edited photos', ar: 'ساعة، أكثر من 25 صورة معدّلة' } },
      fam5: { price: 250, min: 60, name: { fr: '5 personnes', en: '5 people', ar: '5 أشخاص' },
        info: { fr: '1 h, 25+ photos retouchées', en: '1 h, 25+ edited photos', ar: 'ساعة، أكثر من 25 صورة معدّلة' } },
      fam6: { price: 280, min: 60, name: { fr: '6 personnes', en: '6 people', ar: '6 أشخاص' },
        info: { fr: '1 h, 25+ photos retouchées', en: '1 h, 25+ edited photos', ar: 'ساعة، أكثر من 25 صورة معدّلة' } },
    },
  },
};

function pick(type, pack) {
  const t = CATALOG[type];
  const p = t && t.packs[pack];
  return t && p ? { t, p } : null;
}
// promo: a row of promo_codes (or null). The total never goes under 1 euro (Stripe needs a real amount).
const discounted = (base, promo) => {
  if (!promo) return base;
  const v = Number(promo.value) || 0;
  const t = promo.kind === 'percent' ? base * (1 - v / 100) : promo.kind === 'amount' ? base - v : v;
  return Math.max(1, Math.min(base, Math.round(t)));
};
const amounts = (p, video, pay, promo) => {
  const base = p.price + (video && !p.videoIncluded ? VIDEO : 0);
  const total = discounted(base, promo);
  const now = pay === 'full' ? total : Math.min(DEPOSIT, total);
  return { base, total, discount: base - total, now, rest: total - now };
};
// checks a promo code: returns the promo_codes row, or throws 'invalid' / 'used'
async function findPromo(code) {
  code = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40);
  if (!code || !L.hasDb()) throw new Error('invalid');
  const row = ((await L.sb(`promo_codes?code=eq.${encodeURIComponent(code)}&select=*`)) || [])[0];
  if (!row || !row.active || (row.expires_at && Date.parse(row.expires_at) < Date.now())) throw new Error('invalid');
  if (row.max_uses != null) {
    const since = new Date(Date.now() - HOLD_MIN * 60000).toISOString();
    const used = await L.sb(`bookings?select=id&promo_code=eq.${encodeURIComponent(code)}&or=(status.eq.paid,and(status.eq.pending,created_at.gte."${since}"))`);
    if ((used || []).length >= row.max_uses) throw new Error('used');
  }
  return row;
}

// ---------------------------------------------------------------- dates (Paris time)
const pad = n => String(n).padStart(2, '0');
// offset of Paris from UTC in minutes at a given instant (60 in winter, 120 in summer)
function parisOffset(at) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(at).map(x => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return Math.round((asUtc - Math.floor(at.getTime() / 60000) * 60000) / 60000);
}
// "2026-12-14" + "21:00" (Paris) -> Date
function parisToDate(day, hm) {
  const [y, m, d] = day.split('-').map(Number);
  const [hh, mm] = hm.split(':').map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, hh, mm));
  return new Date(guess.getTime() - parisOffset(guess) * 60000);
}
function parisDay(at) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  return f.format(at);
}
function parisHM(at) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(at);
}
function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
const validDay = s => /^\d{4}-\d\d-\d\d$/.test(s || '') && !isNaN(Date.parse(s + 'T00:00:00Z'));

// sunset in Paris (NOAA approximation, good to a couple of minutes) as minutes after local midnight
function sunsetMinutes(day) {
  const lat = 48.8566, lon = 2.3522;
  const [y, m, d] = day.split('-').map(Number);
  const N = Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000);
  const g = 2 * Math.PI / 365 * (N - 1 + 0.5);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const r = Math.PI / 180;
  const ha = Math.acos(Math.cos(90.833 * r) / (Math.cos(lat * r) * Math.cos(decl)) - Math.tan(lat * r) * Math.tan(decl)) / r;
  const utcMin = 720 - 4 * (lon - ha) - eq;   // sunset, minutes after UTC midnight
  const noon = parisToDate(day, '12:00');
  return Math.round(utcMin + parisOffset(noon));
}
const hm = min => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const floor30 = min => Math.floor(min / 30) * 30;

// candidate start times for a day, before checking the calendar: [{ t: '21:00', tag: 'sparkle' }]
function candidates(type, pack, day) {
  const sel = pick(type, pack);
  if (!sel) return [];
  const dur = sel.p.min;
  const sunset = sunsetMinutes(day);
  const out = [];
  // a start every 30 minutes from 07:00 to midnight ("24:00" = 00:00 at the end of the day)
  for (let m = 7 * 60; m <= 24 * 60; m += 30) out.push({ t: hm(m), tag: '' });
  const tag = (min, name) => { const x = out.find(o => toMin(o.t) === min); if (x && !x.tag) x.tag = name; };
  if (sel.t.plan === 'proposal') {
    tag(floor30(sunset - 30), 'sunset');
    // after dark the Eiffel Tower sparkles for 5 minutes at the start of every hour (last one at 23:00)
    for (let h = 18; h <= 23; h++) if (h * 60 >= sunset + 45) tag(h * 60, 'sparkle');
  } else {
    tag(floor30(sunset - dur), 'sunset');
  }
  const seen = new Set();
  return out.filter(x => !seen.has(x.t) && seen.add(x.t)).sort((a, b) => toMin(a.t) - toMin(b.t));
}

// ---------------------------------------------------------------- Google Calendar (service account)
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlStr = s => b64url(new TextEncoder().encode(s));
let tokenCache = null;
async function googleToken() {
  if (tokenCache && tokenCache.exp > Date.now() + 60000) return tokenCache.token;
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('GOOGLE_SERVICE_ACCOUNT missing');
  const sa = JSON.parse(raw);
  const pem = String(sa.private_key).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const head = b64urlStr(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64urlStr(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/calendar', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claim}`)));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('google token: ' + (j.error_description || j.error || r.status));
  tokenCache = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return tokenCache.token;
}
const calIds = () => String(process.env.BOOKING_CALENDAR_ID || 'primary').split(',').map(x => x.trim()).filter(Boolean);
const calId = () => calIds()[0];
async function gcal(path, opts = {}) {
  const r = await fetch('https://www.googleapis.com/calendar/v3/' + path, {
    ...opts, headers: { Authorization: 'Bearer ' + await googleToken(), 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`google calendar ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
// busy intervals [{ s: ms, e: ms }] between two instants: the calendar plus unpaid bookings on hold
async function busy(from, to) {
  const ids = calIds();
  const fb = await gcal('freeBusy', { method: 'POST', body: JSON.stringify({ timeMin: from.toISOString(), timeMax: to.toISOString(), timeZone: TZ, items: ids.map(id => ({ id })) }) });
  const list = [];
  for (const id of ids) {
    const cal = (fb.calendars && fb.calendars[id]) || {};
    if (cal.errors && cal.errors.length) throw new Error(`calendar ${id} not shared with the service account: ` + JSON.stringify(cal.errors[0]));
    for (const b of cal.busy || []) list.push({ s: Date.parse(b.start), e: Date.parse(b.end) });
  }
  if (L.hasDb()) {
    const since = new Date(Date.now() - HOLD_MIN * 60000).toISOString();
    const rows = await L.sb(`bookings?select=start_at,end_at,status,created_at&start_at=gte.${from.toISOString()}&start_at=lte.${to.toISOString()}&or=(status.eq.paid,and(status.eq.pending,created_at.gte."${since}"))`).catch(() => []);
    for (const b of rows || []) list.push({ s: Date.parse(b.start_at), e: Date.parse(b.end_at) });
  }
  return list;
}

// free slots for `days` days from `from`: [{ date, sunset, slots: [{ t, tag }] }]
async function freeSlots(type, pack, from, days) {
  const sel = pick(type, pack);
  if (!sel) throw new Error('bad pack');
  const minAhead = Number(process.env.BOOKING_MIN_HOURS || 12) * 3600000;
  const today = parisDay(new Date());
  if (!validDay(from) || from < today) from = today;
  days = Math.max(1, Math.min(31, Number(days) || 14));
  const last = addDays(today, MAX_DAYS);
  const out = [];
  const startAll = parisToDate(from, '00:00');
  const endAll = parisToDate(addDays(from, days), '00:00');
  const b = await busy(new Date(startAll.getTime() - 86400000), new Date(endAll.getTime() + 86400000));
  for (let i = 0; i < days; i++) {
    const day = addDays(from, i);
    if (day > last) break;
    const slots = candidates(type, pack, day).filter(c => {
      const s = parisToDate(day, c.t).getTime();
      if (s < Date.now() + minAhead) return false;
      const e = s + sel.p.min * 60000;
      const pad = BUFFER_MIN * 60000;
      return !b.some(x => x.s < e + pad && x.e > s - pad);
    });
    out.push({ date: day, sunset: hm(sunsetMinutes(day)), slots });
  }
  return out;
}

// ---------------------------------------------------------------- Stripe
async function stripe(path, params) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error('STRIPE_SECRET_KEY missing');
  const body = new URLSearchParams();
  const flat = (obj, pre) => {
    for (const [k, v] of Object.entries(obj)) {
      const name = pre ? `${pre}[${k}]` : k;
      if (v == null) continue;
      if (typeof v === 'object') flat(v, name); else body.append(name, String(v));
    }
  };
  if (params) flat(params);
  const r = await fetch('https://api.stripe.com/v1/' + path, {
    method: params ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params ? body : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error('stripe: ' + ((j.error && j.error.message) || r.status));
  return j;
}
// Stripe-Signature check (HMAC-SHA256 of "timestamp.payload"), 5 minutes tolerance
async function stripeVerify(raw, header) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !header) return false;
  const parts = Object.fromEntries(String(header).split(',').map(x => x.split('=')).filter(x => x.length === 2).map(([k, v]) => [k.trim(), v]));
  const sigs = String(header).split(',').filter(x => x.trim().startsWith('v1=')).map(x => x.trim().slice(3));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300 || !sigs.length) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${raw}`)));
  const hex = Array.from(mac, x => x.toString(16).padStart(2, '0')).join('');
  return sigs.some(s => s.length === hex.length && [...s].reduce((a, c, i) => a | (c.charCodeAt(0) ^ hex.charCodeAt(i)), 0) === 0);
}

// ---------------------------------------------------------------- texts
const PATHS = { fr: '/fr/reserver/', en: '/book/', ar: '/ar/book/' };
const TAGS = {
  sunset: { fr: 'coucher du soleil', en: 'sunset', ar: 'غروب الشمس' },
  sparkle: { fr: 'scintillement', en: 'sparkle', ar: 'تلألؤ البرج' },
};
function longDate(day, lang) {
  const loc = { fr: 'fr-FR', en: 'en-GB', ar: 'ar' }[lang] || 'fr-FR';
  return new Intl.DateTimeFormat(loc, { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(parisToDate(day, '12:00'));
}
function summary(b, lang = 'fr') {
  const sel = pick(b.type, b.pack);
  const day = parisDay(new Date(b.start_at));
  return {
    type: sel ? sel.t.name[lang] : b.type,
    pack: sel ? sel.p.name[lang] : b.pack,
    info: sel ? sel.p.info[lang] : '',
    date: longDate(day, lang),
    time: parisHM(new Date(b.start_at)),
    video: !!b.video,
    promo: b.promo_code || '', discount: Number(b.discount || 0),
    total: Number(b.amount_total), paid: Number(b.amount_paid || 0), rest: Number(b.amount_total) - Number(b.amount_paid || 0),
    start: new Date(b.start_at).toISOString(), end: new Date(b.end_at).toISOString(),
  };
}

function confirmBody(b, lang) {
  const s = summary(b, lang);
  const first = String(b.name || '').split(/[ &,]/)[0] || '';
  if (lang === 'en') return [
    `Hi ${first},`,
    `Thank you, your booking is confirmed: ${s.type}, ${s.pack}, on ${s.date} at ${s.time} (Paris time).${s.video ? ' With the vertical video (Reel).' : ''}`,
    `I received your payment of €${s.paid}.${s.rest > 0 ? ` The remaining €${s.rest} is paid on the day.` : ' Nothing more to pay on the day.'}`,
    'I will message you on WhatsApp within 24 hours to agree on the exact spot and our discreet signal. You can also reply to this e-mail at any time.',
    'Warmly,\nMelissa',
  ].join('\n\n');
  if (lang === 'ar') return [
    `مرحباً ${first}،`,
    `شكراً لكم، تم تأكيد حجزكم: ${s.type}، ${s.pack}، يوم ${s.date} الساعة ${s.time} (بتوقيت باريس).${s.video ? ' مع فيديو عمودي (ريل).' : ''}`,
    `وصلني دفعكم بقيمة ${s.paid} €.${s.rest > 0 ? ` يُدفع الباقي (${s.rest} €) يوم الجلسة.` : ' لا شيء آخر للدفع يوم الجلسة.'}`,
    'سأتواصل معكم عبر واتساب خلال 24 ساعة لنتفق على المكان بالضبط. يمكنكم أيضاً الرد على هذا البريد في أي وقت.',
    'مع أطيب التحيات،\nميليسا',
  ].join('\n\n');
  return [
    `Bonjour ${first},`,
    `Merci, votre réservation est confirmée : ${s.type}, ${s.pack}, le ${s.date} à ${s.time}.${s.video ? ' Avec la vidéo verticale (Reel).' : ''}`,
    `J'ai bien reçu votre paiement de ${s.paid} €.${s.rest > 0 ? ` Le reste, ${s.rest} €, se règle sur place.` : ' Plus rien à régler le jour J.'}`,
    "Je vous écris sur WhatsApp sous 24 h pour convenir ensemble du lieu exact et de notre signal discret. Vous pouvez aussi répondre à cet e-mail à tout moment.",
    'Bien à vous,\nMelissa',
  ].join('\n\n');
}
const SUBJECT = {
  fr: 'Votre réservation est confirmée · Melissa Photography Paris',
  en: 'Your booking is confirmed · Melissa Photography Paris',
  ar: 'تم تأكيد حجزكم · Melissa Photography Paris',
};

// ---------------------------------------------------------------- after payment
// idempotent: Stripe may send the same event twice
async function finalize(bookingId, session) {
  const rows = await L.sb(`bookings?id=eq.${encodeURIComponent(bookingId)}&select=*`);
  const b = rows && rows[0];
  if (!b) throw new Error('booking not found ' + bookingId);
  if (b.status === 'paid') return b;
  const paid = Math.round(Number(session.amount_total || 0)) / 100;
  const upd = { status: 'paid', amount_paid: paid, paid_at: new Date().toISOString(), stripe_session: session.id, stripe_payment: session.payment_intent || null };
  await L.sb(`bookings?id=eq.${b.id}`, { method: 'PATCH', body: JSON.stringify(upd) });
  Object.assign(b, upd);
  const s = summary(b, 'fr');
  const phone = L.phoneOf(b.phone);

  // 1. Google Calendar
  try {
    const ev = await gcal(`calendars/${encodeURIComponent(calId())}/events`, {
      method: 'POST', body: JSON.stringify({
        summary: `Séance photo : ${s.type} · ${b.name}`,
        start: { dateTime: new Date(b.start_at).toISOString(), timeZone: TZ },
        end: { dateTime: new Date(b.end_at).toISOString(), timeZone: TZ },
        description: [
          `${s.type} · ${s.pack}${b.video ? ' + vidéo Reel' : ''}`,
          `Client : ${b.name}`, `E-mail : ${b.email}`, b.phone ? `WhatsApp : ${b.phone}` : '',
          `Total ${s.total} € · payé ${s.paid} € (Stripe) · reste ${s.rest} €`,
          s.promo ? `Code promo ${s.promo} (-${s.discount} €)` : '',
          b.notes ? `Message : ${b.notes}` : '', 'Réservé en ligne sur melissaphotographyparis.fr',
        ].filter(Boolean).join('\n'),
        reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 120 }] },
      }),
    });
    await L.sb(`bookings?id=eq.${b.id}`, { method: 'PATCH', body: JSON.stringify({ gcal_event: ev.id }) });
  } catch (e) { console.error('booking gcal', e.message); }

  // 2. the bot's planning and payments
  try {
    await L.sb('bot_sessions', { method: 'POST', body: JSON.stringify({
      starts_at: new Date(b.start_at).toISOString(), client: String(b.name).slice(0, 120), kind: `${s.type} (${s.pack})`.slice(0, 80),
      price: s.total, deposit: s.paid, contact: String(b.phone || b.email).slice(0, 120),
      notes: `Réservé en ligne${b.video ? ', avec vidéo Reel' : ''}${b.promo_code ? `, code promo ${b.promo_code}` : ''}. ${b.notes || ''}`.slice(0, 500),
    }) });
    await L.sb('bot_payments', { method: 'POST', body: JSON.stringify({
      client: String(b.name).slice(0, 120), amount: s.paid, channel: 'stripe', kind: 'photo', status: 'paid',
      paid_on: parisDay(new Date()), note: `Réservation en ligne ${s.type} ${s.date}`.slice(0, 300),
    }) });
    if (s.rest > 0) await L.sb('bot_payments', { method: 'POST', body: JSON.stringify({
      client: String(b.name).slice(0, 120), amount: s.rest, channel: 'sur place', kind: 'photo', status: 'pending',
      due_on: parisDay(new Date(b.start_at)), note: `Reste à payer le jour de la séance (${s.type})`.slice(0, 300),
    }) });
  } catch (e) { console.error('booking bot tables', e.message); }

  // 3. Telegram
  try {
    const lines = [
      '💍 <b>Nouvelle réservation en ligne</b>',
      `<b>${L.esc(s.type)}</b> · ${L.esc(s.pack)}${b.video ? ' + vidéo Reel' : ''}`,
      `📅 ${L.esc(s.date)} à ${s.time}`,
      `👤 ${L.esc(b.name)} · ${L.esc(b.email)}${b.phone ? ' · ' + L.esc(b.phone) : ''}`,
      `💶 Payé ${s.paid} € par Stripe${s.rest > 0 ? ` · reste ${s.rest} € sur place` : ' · tout est payé'}`,
      s.promo ? `🏷 Code promo ${L.esc(s.promo)} (-${s.discount} €)` : '',
      b.notes ? `💬 ${L.esc(b.notes).slice(0, 600)}` : '',
      `🗣 ${{ fr: 'français', en: 'anglais', ar: 'arabe' }[b.lang] || b.lang}`,
    ].filter(Boolean);
    const buttons = phone ? [[{ text: '💬 Écrire sur WhatsApp', url: `https://wa.me/${phone}` }]] : [];
    await L.tg('sendMessage', { chat_id: process.env.TELEGRAM_CHAT_ID, text: lines.join('\n'), parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: buttons.length ? { inline_keyboard: buttons } : undefined });
  } catch (e) { console.error('booking telegram', e.message); }

  // 4. confirmation e-mail
  try {
    const M = require('./_mail');
    const lang = ['fr', 'en', 'ar'].includes(b.lang) ? b.lang : 'fr';
    await M.send({ to: b.email, subject: SUBJECT[lang], lang, body: confirmBody(b, lang), image: true });
  } catch (e) { console.error('booking mail', e.message); }
  return b;
}

module.exports = {
  CATALOG, DEPOSIT, VIDEO, TAGS, PATHS, pick, amounts, findPromo, candidates, freeSlots, busy, parisToDate, parisDay, parisHM,
  addDays, validDay, sunsetMinutes, stripe, stripeVerify, finalize, summary, confirmBody, gcal, googleToken, calId, BUFFER_MIN,
};
