// Sends one e-mail through Resend (https://resend.com, free up to 3 000 e-mails a month).
// Cloudflare cannot talk to Gmail directly, so the site's e-mails leave from the domain
// (MAIL_FROM, e.g. contact@melissaphotographyparis.fr) and answers go to Melissa's Gmail (MAIL_USER).
// Environment: RESEND_API_KEY, MAIL_USER (reply-to and Melissa's own copies), MAIL_FROM (optional).

const ready = () => !!process.env.RESEND_API_KEY;
const fromAddress = () => process.env.MAIL_FROM || 'contact@melissaphotographyparis.fr';

async function sendMail({ to, subject, text, html, replyTo, headers }) {
  if (!ready()) throw new Error('RESEND_API_KEY manquant dans Cloudflare');
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: `Melissa Photography Paris <${fromAddress()}>`,
      to: Array.isArray(to) ? to : [to],
      reply_to: replyTo || process.env.MAIL_USER || undefined,
      subject, text, html,
      ...(headers ? { headers } : {}),
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`e-mail refusé (${r.status} ${(j && (j.message || j.name)) || ''})`.trim());
  return j;
}

module.exports = { sendMail, ready };
