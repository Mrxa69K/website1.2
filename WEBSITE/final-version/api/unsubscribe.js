// "Stop receiving these updates" link at the bottom of campaign e-mails.
// The link is signed (see unsubSig in _lib.js), so nobody can unsubscribe someone else.
const L = require('./_lib');

const T = {
  fr: { ok: 'C’est noté', okText: 'Vous ne recevrez plus mes nouvelles par e-mail. Merci pour votre confiance, et à bientôt peut-être !', bad: 'Lien invalide', badText: 'Ce lien ne fonctionne pas. Répondez simplement à mon e-mail et je vous retire de la liste.', back: 'Retour au site', dir: 'ltr' },
  en: { ok: 'All done', okText: 'You will no longer receive my updates by e-mail. Thank you for your trust, and maybe see you soon!', bad: 'Invalid link', badText: 'This link does not work. Simply reply to my e-mail and I will remove you from the list.', back: 'Back to the site', dir: 'ltr' },
  ar: { ok: 'تمّ', okText: 'لن تصلكم رسائلي عبر البريد الإلكتروني بعد الآن. شكراً على ثقتكم، وإلى اللقاء ربما!', bad: 'رابط غير صالح', badText: 'هذا الرابط لا يعمل. يكفي أن تردّوا على رسالتي وسأحذفكم من القائمة.', back: 'العودة إلى الموقع', dir: 'rtl' },
};

const page = (t, title, text) => `<!doctype html><html dir="${t.dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${L.esc(title)} · Melissa Photography Paris</title></head>
<body style="margin:0;background:#7ab8cb;font-family:Georgia,serif;color:#1f3a4d;display:grid;place-items:center;min-height:100vh;padding:16px;box-sizing:border-box;">
<main style="max-width:460px;background:#fdf6ea;border:3px solid #1f3a4d;border-radius:14px;padding:28px 26px;text-align:center;">
<p style="margin:0 0 8px;font-style:italic;font-weight:bold;font-size:20px;">Melissa Photography Paris</p>
<h1 style="margin:0 0 12px;font-size:26px;color:#a83a5a;">${L.esc(title)}</h1>
<p style="margin:0 0 20px;font-size:17px;line-height:1.6;">${L.esc(text)}</p>
<a href="${L.SITE}/" style="display:inline-block;padding:12px 22px;background:#1f3a4d;color:#fdf6ea;border-radius:999px;text-decoration:none;font-style:italic;font-weight:bold;">${L.esc(t.back)}</a>
</main></body></html>`;

module.exports = async (req, res) => {
  const q = req.query || {};
  const t = T[q.l] || T.fr;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  const id = String(q.id || '');
  if (!/^[0-9a-f-]{36}$/.test(id) || q.s !== L.unsubSig(id) || !L.hasDb()) { res.status(400).send(page(t, t.bad, t.badText)); return; }
  try {
    const rows = await L.sb(`leads?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ no_marketing: true }) });
    const l = rows && rows[0];
    if (l) await L.tg('sendMessage', { chat_id: process.env.TELEGRAM_CHAT_ID, text: `ℹ️ ${l.name} ne veut plus recevoir tes campagnes par e-mail.` });
    res.status(200).send(page(t, t.ok, t.okText));
  } catch (e) {
    console.error('unsubscribe', e.message);
    res.status(500).send(page(t, t.bad, t.badText));
  }
};
