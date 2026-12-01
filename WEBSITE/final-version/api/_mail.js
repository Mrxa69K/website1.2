// Shared e-mail look for every message sent to clients (replies, follow-ups, campaigns).
// Melissa's rule: the colours of the site, no emojis, no coloured boxes.
const nodemailer = require('nodemailer');

const SITE = 'https://www.melissaphotographyparis.fr';
const INSTA = 'https://www.instagram.com/melissa_photography_paris';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FOOT = { fr: 'Paris · français, anglais, arabe', en: 'Paris · French, English, Arabic', ar: 'باريس · العربية والفرنسية والإنجليزية' };
const UNSUB = { fr: 'Ne plus recevoir ces nouvelles', en: 'Stop receiving these updates', ar: 'إيقاف هذه الرسائل' };

// body: plain text, paragraphs separated by a blank line (single line breaks are kept)
const paragraphs = body => String(body || '').replace(/\r/g, '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
const linkify = s => esc(s).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" style="color:#a83a5a;">${u}</a>`).replace(/\n/g, '<br>');

function html({ lang = 'fr', body, button, image = true, unsubscribe }) {
  const rtl = lang === 'ar', al = rtl ? 'right' : 'left', dir = rtl ? 'rtl' : 'ltr';
  const ps = paragraphs(body).map(p => `<p style="margin:0 0 14px;">${linkify(p)}</p>`).join('');
  const btn = button ? `<tr><td align="center" style="padding:4px 24px 22px;"><a href="${esc(button.url)}" style="display:inline-block;padding:13px 26px;background:#1f3a4d;color:#fdf6ea;font-family:Georgia,serif;font-style:italic;font-weight:bold;font-size:17px;text-decoration:none;border-radius:999px;">${esc(button.label)}</a></td></tr>` : '';
  const unsub = unsubscribe ? `<br><a href="${esc(unsubscribe)}" style="color:#c9d8e0;font-size:11px;">${esc(UNSUB[lang] || UNSUB.fr)}</a>` : '';
  return `<!doctype html><html dir="${dir}"><body style="margin:0;padding:0;background:#7ab8cb;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#7ab8cb;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" dir="${dir}" style="width:100%;max-width:600px;background:#fdf6ea;border:3px solid #1f3a4d;border-radius:14px;">
<tr><td align="center" style="padding:22px 24px 14px;background:#f6c3cf;border-radius:11px 11px 0 0;border-bottom:3px solid #1f3a4d;">
<div style="font-family:Georgia,serif;font-size:26px;font-weight:bold;font-style:italic;color:#1f3a4d;" dir="ltr">Melissa Photography Paris</div>
<div style="font-family:Arial,sans-serif;font-size:11px;font-weight:bold;letter-spacing:3px;color:#a83a5a;text-transform:uppercase;padding-top:6px;" dir="ltr">Proposals &middot; Weddings &middot; Couples</div></td></tr>
${image ? `<tr><td style="padding:0;"><img src="${SITE}/images/email/louvre-couple.jpg" width="600" alt="" style="display:block;width:100%;max-width:600px;height:auto;border:0;"></td></tr>` : ''}
<tr><td style="padding:26px 30px 8px;font-family:Georgia,serif;font-size:17px;line-height:1.6;color:#1f3a4d;text-align:${al};">${ps}</td></tr>
${btn}
<tr><td align="center" style="padding:14px 24px;background:#1f3a4d;border-radius:0 0 11px 11px;font-family:Arial,sans-serif;font-size:12px;line-height:1.6;color:#fdf6ea;">
<a href="${SITE}/" style="color:#fdf6ea;">melissaphotographyparis.fr</a> &middot; <a href="${INSTA}" style="color:#fdf6ea;">@melissa_photography_paris</a><br>${esc(FOOT[lang] || FOOT.fr)}${unsub}</td></tr>
</table></td></tr></table></body></html>`;
}

function text({ body, button, unsubscribe, lang = 'fr' }) {
  return [String(body || '').trim(), button ? `\n${button.label}: ${button.url}` : '', '\nMelissa Photography Paris', SITE, unsubscribe ? `\n${UNSUB[lang] || UNSUB.fr}: ${unsubscribe}` : ''].join('\n');
}

let tx;
const ready = () => !!(process.env.MAIL_USER && process.env.MAIL_APP_PASSWORD);
async function send({ to, subject, lang, body, button, image, unsubscribe }) {
  if (!ready()) throw new Error('MAIL_USER / MAIL_APP_PASSWORD manquants dans Vercel');
  tx = tx || nodemailer.createTransport({ service: 'gmail', auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_APP_PASSWORD } });
  const headers = unsubscribe ? { 'List-Unsubscribe': `<${unsubscribe}>` } : undefined;
  return tx.sendMail({
    from: { name: 'Melissa Photography Paris', address: process.env.MAIL_USER },
    to, replyTo: process.env.MAIL_USER, subject, headers,
    text: text({ body, button, unsubscribe, lang }), html: html({ lang, body, button, image, unsubscribe }),
  });
}

module.exports = { html, text, send, ready, paragraphs };
