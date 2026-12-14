// Shared helpers for the client-follow-up functions (lead.js, telegram.js, daily.js).
// Files starting with "_" are not turned into endpoints by Vercel.
//
// Vercel environment variables used here:
//   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID   the blog bot, also used for client alerts
//   SUPABASE_SECRET_KEY                    Supabase secret key (sb_secret_...) or legacy service_role key
//   GOOGLE_REVIEW_URL                      optional, the "leave a review" link of the Google profile
//   RESEND_API_KEY, MAIL_USER                e-mails (Resend), answers go to MAIL_USER

const SB_URL = 'https://amrzoqmnkfnewujbeqdn.supabase.co';
const SITE = 'https://www.melissaphotographyparis.fr';
// "leave a review" link of the Google Business Profile (can be overridden with GOOGLE_REVIEW_URL)
const REVIEW_URL = process.env.GOOGLE_REVIEW_URL || 'https://g.page/r/CXUNvsfIdXCOEAE/review';
const INSTA = 'https://www.instagram.com/melissa_photography_paris';

async function tg(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) console.error('telegram', method, j.description);
  return j;
}

const hasDb = () => !!process.env.SUPABASE_SECRET_KEY;
async function sb(pathq, opts = {}) {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error('SUPABASE_SECRET_KEY missing');
  const headers = { apikey: key, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(opts.headers || {}) };
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key; // legacy service_role JWT
  const r = await fetch(`${SB_URL}/rest/v1/${pathq}`, { ...opts, headers });
  const text = await r.text();
  if (!r.ok) throw new Error(`supabase ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isEmail = s => /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(String(s || '').trim());
const langCode = s => (/^ar|arab/i.test(s || '') ? 'ar' : /^fr|fren|fran/i.test(s || '') ? 'fr' : 'en');

// phone number in international form for wa.me, or '' (French numbers 06... become 336...)
function phoneOf(contact) {
  const c = String(contact || '').trim();
  if (isEmail(c) || /[a-z]/i.test(c.replace(/^(tel|whatsapp)\s*:?/i, ''))) return '';
  let d = c.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (/^0[1-9]\d{8}$/.test(d)) d = '33' + d.slice(1);
  return d.length >= 8 && d.length <= 15 ? d : '';
}
function instaOf(contact) {
  const c = String(contact || '').trim();
  const m = c.match(/instagram\.com\/([A-Za-z0-9._]+)/i) || c.match(/^@([A-Za-z0-9._]{2,30})$/) || c.match(/^(?:insta(?:gram)?)\s*:?\s*@?([A-Za-z0-9._]{2,30})$/i);
  return m ? m[1] : '';
}

const STATUS = {
  new: '🆕 Nouvelle', replied: '✉️ Répondu', booked: '📅 Réservé', delivered: '📦 Livré', lost: '❌ Annulé',
};
const CODES = { r: 'replied', b: 'booked', d: 'delivered', x: 'lost', n: 'new' };
const STAMP = { replied: 'replied_at', booked: 'booked_at', delivered: 'delivered_at' };

const GREET = {
  fr: (n, s) => `Bonjour ${n}, c'est Melissa de Melissa Photography Paris. Merci pour votre demande (${s}) !`,
  en: (n, s) => `Hi ${n}, it's Melissa from Melissa Photography Paris. Thank you for your request (${s})!`,
  ar: (n, s) => `مرحباً ${n}، معكم ميليسا من Melissa Photography Paris. شكراً على طلبكم (${s})!`,
};
const ASK_REVIEW = {
  fr: n => `Bonjour ${n}, merci encore pour votre confiance ! Si vos photos vous ont plu, un petit avis Google m'aiderait énormément : ${REVIEW_URL}`,
  en: n => `Hi ${n}, thank you again! If you loved your photos, a short Google review would help me so much: ${REVIEW_URL}`,
  ar: n => `مرحباً ${n}، شكراً مرة أخرى على ثقتكم! إذا أعجبتكم الصور، فإن تقييماً قصيراً على Google سيساعدني كثيراً: ${REVIEW_URL}`,
};

const fmtDate = d => {
  if (!d) return 'à choisir ensemble';
  const x = new Date(String(d).length === 10 ? d + 'T12:00:00Z' : d);
  return isNaN(x) ? String(d) : x.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
};

// gift details, read back from the message the form writes ("🎁 BON CADEAU pour X (de Y)\nMessage sur le bon : ...")
function giftOf(l) {
  const m = String(l.message || '').match(/^🎁 BON CADEAU pour (.+?)(?: \(de (.+?)\))?\n(?:Message sur le bon : (.*)\n)?/);
  return m ? { to: m[1], from: m[2] || '', msg: m[3] || '' } : null;
}
const voucherCode = l => 'MPP-' + String(l.id || Math.random().toString(16).slice(2)).replace(/-/g, '').slice(0, 6).toUpperCase();
function voucherUrl(l) {
  const g = giftOf(l);
  if (!g) return '';
  const q = new URLSearchParams({ to: g.to, from: g.from, msg: g.msg, s: String(l.session || '').replace(/^🎁 Bon cadeau : /, ''), lang: langCode(l.lang || l.language), code: voucherCode(l) });
  return `${SITE}/bon-cadeau/?${q}`;
}

// WhatsApp number of a lead: the contact field, or the optional phone line the form adds to the message
function leadPhone(l) {
  const m = String((l && l.message) || '').match(/📱[^:\n]*:\s*([^\n]+)/);
  return phoneOf(l && l.contact) || (m ? phoneOf(m[1]) : null);
}

function leadText(l) {
  const lines = [
    giftOf(l) ? `🎁 <b>Nouveau bon cadeau</b> · code ${voucherCode(l)}` : `🔔 <b>Nouvelle demande</b>`,
    '',
    `👤 <b>${esc(l.name)}</b>`,
    `📸 ${esc(l.session)}`,
    `📅 ${esc(fmtDate(l.preferred_date))}`,
    `🗣 ${esc(l.language || '')}`,
    `📩 ${esc(l.contact)}`,
  ];
  if (l.message) lines.push('', `💬 ${esc(String(l.message).slice(0, 700))}`);
  lines.push('', `Statut : <b>${STATUS[l.status] || STATUS.new}</b>`);
  return lines.join('\n');
}

function leadButtons(l) {
  const rows = [];
  const lc = langCode(l.lang || l.language);
  const phone = leadPhone(l), insta = instaOf(l.contact);
  if (phone) rows.push([{ text: '💬 Répondre sur WhatsApp', url: `https://wa.me/${phone}?text=${encodeURIComponent(GREET[lc](l.name, l.session))}` }]);
  else if (insta) rows.push([{ text: '📷 Répondre sur Instagram', url: `https://ig.me/m/${insta}` }]);
  const vurl = voucherUrl(l);
  if (vurl) rows.push([{ text: '🎁 Préparer le bon cadeau (PDF)', url: vurl }]);
  if (l.id) {
    const b = (code, label) => ({ text: (CODES[code] === l.status ? '• ' : '') + label, callback_data: `lead:${code}:${l.id}` });
    rows.push([b('r', '✉️ Répondu'), b('b', '📅 Réservé')]);
    rows.push([b('d', '📦 Livré'), b('x', '❌ Annulé')]);
  }
  return { inline_keyboard: rows };
}

/* ---------- reply drafts (reply, follow-up, anniversary) ----------
   A draft is a Telegram message Melissa can send in one tap. Everything needed to send it is in
   the message itself, between two lines of ─, so nothing else has to be stored:
     ✍️ Réponse pour Sarah · anglais
     ──────────
     Objet : ...        (only for e-mail)

     Hi Sarah, ...
     ──────────
     Réf : lead/<uuid> · reply
*/
const RULE = '──────────';
const KIND_LABEL = { reply: '✍️ Réponse pour', followup: '🔁 Relance pour', anniv: '💍 Message anniversaire pour' };
const LANG_LABEL = { fr: 'français', en: 'anglais', ar: 'arabe' };

function channelOf(l) {
  if (l.email || isEmail(l.contact)) return { kind: 'email', to: l.email || l.contact };
  const phone = phoneOf(l.contact);
  if (phone) return { kind: 'whatsapp', phone };
  const insta = instaOf(l.contact);
  if (insta) return { kind: 'instagram', insta };
  return { kind: 'other' };
}

function draftText(l, kind, { subject, body, warning }) {
  const lc = langCode(l.lang || l.language);
  const ch = channelOf(l);
  const how = ch.kind === 'email' ? `par e-mail à ${ch.to}` : ch.kind === 'whatsapp' ? 'sur WhatsApp' : ch.kind === 'instagram' ? `sur Instagram (@${ch.insta})` : `contact : ${l.contact}`;
  const lines = [`${KIND_LABEL[kind] || KIND_LABEL.reply} <b>${esc(l.name)}</b> · ${LANG_LABEL[lc]}, ${esc(how)}`];
  if (warning) lines.push(`⚠️ ${esc(warning)}`);
  lines.push(RULE);
  if (ch.kind === 'email' && subject) lines.push(`Objet : ${esc(subject)}`, '');
  lines.push(esc(body), RULE, 'Pour changer quelque chose, réponds à ce message.', `Réf : lead/${l.id} · ${kind}`);
  return lines.join('\n');
}

// reads back { id, kind, subject, body } from the plain text of a draft message
function parseDraft(text) {
  const t = String(text || '');
  const ref = t.match(/Réf\s*:\s*lead\/([0-9a-f-]{36})\s*·\s*(\w+)/);
  const parts = t.split(RULE);
  if (!ref || parts.length < 3) return null;
  let inner = parts[1].replace(/^\n+|\n+$/g, '');
  let subject = '';
  const m = inner.match(/^Objet\s*:\s*(.+)\n/);
  if (m) { subject = m[1].trim(); inner = inner.slice(m[0].length); }
  return { id: ref[1], kind: ref[2], subject, body: inner.trim() };
}

function draftButtons(l, body, subject = '') {
  const ch = channelOf(l);
  const rows = [];
  if (ch.kind === 'email') {
    rows.push([{ text: '📧 Envoyer l’e-mail', callback_data: `send:${l.id}` }]);
    // the same e-mail written from her own Gmail: a personal Gmail message almost always lands in the inbox
    const gm = `https://mail.google.com/mail/?authuser=${encodeURIComponent(process.env.MAIL_USER || 'melissaphotographyparis@gmail.com')}&view=cm&fs=1&to=${encodeURIComponent(ch.to)}&su=${encodeURIComponent(subject || '')}&body=${encodeURIComponent(body)}`;
    if (gm.length < 2000) rows.push([{ text: '✉️ Envoyer depuis ma Gmail', url: gm }]);
    // the client also left a WhatsApp number: often the fastest answer
    const wa = leadPhone(l);
    if (wa) {
      const url = `https://wa.me/${wa}?text=${encodeURIComponent(body)}`;
      rows.push([{ text: '💬 Envoyer sur WhatsApp', url: url.length < 2000 ? url : `https://wa.me/${wa}` }]);
    }
  } else if (ch.kind === 'whatsapp') {
    const url = `https://wa.me/${ch.phone}?text=${encodeURIComponent(body)}`;
    rows.push([{ text: '💬 Envoyer sur WhatsApp', url: url.length < 2000 ? url : `https://wa.me/${ch.phone}` }]);
  } else if (ch.kind === 'instagram') rows.push([{ text: '📷 Ouvrir Instagram', url: `https://ig.me/m/${ch.insta}` }]);
  rows.push([{ text: ch.kind === 'email' ? '✅ Déjà envoyé autrement' : '✅ C’est envoyé', callback_data: `sent:${l.id}` }]);
  return { inline_keyboard: rows };
}

// session name without the gift prefix, for messages
const sessionOf = l => String(l.session || '').replace(/^🎁 Bon cadeau : /, '');

const FOLLOWUP = {
  fr: l => ({
    subject: 'Votre projet de séance photo',
    body: `Bonjour ${l.name},\n\nJe reviens vers vous au sujet de votre demande (${sessionOf(l)}). Est-ce toujours d'actualité ? Si vous avez la moindre question sur le lieu, l'horaire ou la formule, je suis là pour y répondre.\n\nEt si vos plans ont changé, aucun souci, un petit mot me suffit.\n\nBelle journée,\nMelissa`,
  }),
  en: l => ({
    subject: 'Your photo session',
    body: `Hi ${l.name},\n\nI'm just checking in about your request (${sessionOf(l)}). Is it still happening? If you have any question about the spot, the time or the package, I'm happy to help.\n\nAnd if your plans have changed, no worries at all, a quick word is enough.\n\nHave a lovely day,\nMelissa`,
  }),
  ar: l => ({
    subject: 'جلسة التصوير الخاصة بكم',
    body: `مرحباً ${l.name}،\n\nأتواصل معكم بخصوص طلبكم (${sessionOf(l)}). هل ما زال المشروع قائماً؟ إذا كان لديكم أي سؤال عن المكان أو التوقيت أو الباقة، فأنا هنا للإجابة.\n\nوإذا تغيّرت خططكم فلا مشكلة أبداً، تكفيني كلمة صغيرة.\n\nيوماً سعيداً،\nميليسا`,
  }),
};
const ANNIV = {
  fr: l => ({
    subject: 'Un an déjà',
    body: `Bonjour ${l.name},\n\nIl y a un an, j'avais la joie de photographier votre demande en mariage. J'espère que tout va bien pour vous deux !\n\nSi vous avez envie de fêter cet anniversaire avec une séance couple à Paris, ou si le mariage approche, je serais ravie de vous retrouver.\n\nBelle journée,\nMelissa`,
  }),
  en: l => ({
    subject: 'One year already',
    body: `Hi ${l.name},\n\nOne year ago I had the joy of photographing your proposal. I hope you are both doing wonderfully!\n\nIf you'd like to celebrate with a couple session in Paris, or if the wedding is coming up, I would love to see you again.\n\nHave a lovely day,\nMelissa`,
  }),
  ar: l => ({
    subject: 'مرّ عام بالفعل',
    body: `مرحباً ${l.name}،\n\nقبل عام كان لي شرف تصوير طلب زواجكم. أتمنى أن تكونا بأفضل حال!\n\nإذا رغبتم في الاحتفال بهذه الذكرى بجلسة تصوير للأزواج في باريس، أو إذا اقترب موعد الزفاف، يسعدني أن ألتقي بكم من جديد.\n\nيوماً سعيداً،\nميليسا`,
  }),
};

// signed unsubscribe link for marketing e-mails
const crypto = require('crypto');
const unsubSig = id => crypto.createHmac('sha256', process.env.TELEGRAM_WEBHOOK_SECRET || 'mpp').update(String(id)).digest('hex').slice(0, 20);
const unsubUrl = l => `${SITE}/api/unsubscribe/?id=${l.id}&s=${unsubSig(l.id)}&l=${langCode(l.lang || l.language)}`;

// start a job of the GitHub Action "Blog bot" (reply drafts, captions...)
async function dispatch(payload) {
  if (!process.env.GITHUB_TOKEN) return false;
  const r = await fetch('https://api.github.com/repos/Mrxa69K/website1.2/dispatches', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'melissa-blog-bot', 'Content-Type': 'application/json' },
    body: JSON.stringify({ event_type: 'blog-bot', client_payload: payload }),
  });
  return r.status === 204;
}

module.exports = {
  leadPhone,
  SITE, REVIEW_URL, INSTA, tg, sb, hasDb, esc, isEmail, langCode, phoneOf, instaOf,
  STATUS, CODES, STAMP, ASK_REVIEW, leadText, leadButtons, giftOf, voucherCode,
  RULE, channelOf, draftText, parseDraft, draftButtons, sessionOf, FOLLOWUP, ANNIV, unsubSig, unsubUrl, dispatch, fmtDate,
};
