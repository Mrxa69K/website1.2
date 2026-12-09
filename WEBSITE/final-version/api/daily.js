// Runs every morning (Vercel cron, see vercel.json):
//  1. sends the review request e-mail 2 days after a session is marked "Livré" on Telegram
//  2. reminds Melissa of requests she has not answered yet (more than 8 hours old)
//  3. follow-ups: 3 days after "Répondu" without "Réservé", a follow-up draft to send in one tap
//  4. one year after a proposal, a friendly "one year already" draft (couple session, wedding)
//  5. today's and tomorrow's sessions, and on Mondays the money still owed
// Protected by CRON_SECRET when it is set; otherwise only the Vercel cron can call it.
const L = require('./_lib');
const M = require('./_mail');

const REVIEW = {
  en: { subject: 'Thank you, from Melissa', button: 'Leave a Google review', body: n => `Hi ${n},\n\nThank you again for trusting me, I hope you love your photos as much as I do!\n\nIf you have two minutes, a short Google review would help me enormously: your words are how other people find me.\n\nAnd if you share a photo on Instagram, tag me @melissa_photography_paris, it always makes my day.\n\nWith all my gratitude,\nMelissa` },
  fr: { subject: 'Merci, de la part de Melissa', button: 'Laisser un avis Google', body: n => `Bonjour ${n},\n\nMerci encore pour votre confiance, j’espère que vos photos vous plaisent autant qu’à moi !\n\nSi vous avez deux minutes, un petit avis sur Google m’aiderait énormément : c’est grâce à vos mots que d’autres personnes me trouvent.\n\nEt si vous partagez une photo sur Instagram, identifiez-moi @melissa_photography_paris, ça me fait toujours très plaisir.\n\nAvec toute ma gratitude,\nMelissa` },
  ar: { subject: 'شكراً من ميليسا', button: 'اكتبوا تقييماً على Google', body: n => `مرحباً ${n}،\n\nشكراً مرة أخرى على ثقتكم، أتمنى أن تعجبكم الصور بقدر ما أعجبتني!\n\nإذا كان لديكم دقيقتان، فإن تقييماً قصيراً على Google سيساعدني كثيراً: بفضل كلماتكم يجدني أشخاص آخرون.\n\nوإذا شاركتم صورة على إنستغرام، أشيروا إليّ ‎@melissa_photography_paris، فهذا يسعدني دائماً.\n\nمع خالص امتناني،\nميليسا` },
};

const say = (text, extra = {}) => L.tg('sendMessage', { chat_id: process.env.TELEGRAM_CHAT_ID, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });
const patch = (id, body) => L.sb(`leads?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(body), headers: { Prefer: 'return=minimal' } });

// a ready-to-send draft under the original request
async function draft(l, kind, msg) {
  return say(L.draftText(l, kind, msg), {
    reply_markup: L.draftButtons(l, msg.body),
    ...(l.tg_message_id ? { reply_parameters: { message_id: Number(l.tg_message_id), allow_sending_without_reply: true } } : {}),
  });
}

module.exports = async (req, res) => {
  const auth = req.headers.authorization || '';
  if (process.env.CRON_SECRET ? auth !== `Bearer ${process.env.CRON_SECRET}` : !/vercel-cron/i.test(req.headers['user-agent'] || '')) { res.status(401).end(); return; }
  if (!L.hasDb()) { res.status(200).json({ skipped: 'no database' }); return; }
  const out = { reviews: 0, reminders: 0, followups: 0, anniversaries: 0, sessions: 0, errors: [] };
  const ago = h => new Date(Date.now() - h * 3600e3).toISOString();

  // 1. review requests
  try {
    const due = await L.sb(`leads?status=eq.delivered&review_sent_at=is.null&email=not.is.null&delivered_at=lte.${ago(48)}&select=*`);
    for (const l of due) {
      const lc = L.langCode(l.lang || l.language), t = REVIEW[lc];
      try {
        await M.send({ to: l.email, subject: t.subject, lang: lc, body: t.body(l.name), button: { label: t.button, url: L.REVIEW_URL } });
        await patch(l.id, { review_sent_at: new Date().toISOString() });
        await say(`⭐ Demande d’avis envoyée à <b>${L.esc(l.name)}</b> (${L.esc(l.email)}).`);
        out.reviews++;
      } catch (e) { out.errors.push('mail ' + e.message); await say(`❌ La demande d’avis à ${L.esc(l.name)} n’est pas partie (${L.esc(e.message.slice(0, 120))}).`); }
    }
  } catch (e) { out.errors.push('reviews ' + e.message); }

  // 2. unanswered requests, one reminder each
  try {
    const late = await L.sb(`leads?status=eq.new&reminded_at=is.null&created_at=lte.${ago(8)}&select=*&order=created_at.asc`);
    if (late.length) {
      await say(`⏰ <b>${late.length === 1 ? '1 demande attend' : late.length + ' demandes attendent'} ta réponse</b>\n\n` +
        late.map(l => `• ${L.esc(l.name)} : ${L.esc(l.session)} (${L.esc(l.contact)})`).join('\n') +
        '\n\nTa réponse est prête sous chaque demande : touche « Envoyer », ou « ✉️ Répondu » si c’est déjà fait.');
      const ids = late.map(l => l.id).join(',');
      await L.sb(`leads?id=in.(${ids})`, { method: 'PATCH', body: JSON.stringify({ reminded_at: new Date().toISOString() }), headers: { Prefer: 'return=minimal' } });
      out.reminders = late.length;
    }
  } catch (e) { out.errors.push('reminders ' + e.message); }

  // 3. follow-ups: answered 3 days ago, still not booked (one follow-up per request)
  try {
    const cold = await L.sb(`leads?status=eq.replied&followed_up_at=is.null&replied_at=lte.${ago(72)}&select=*&order=replied_at.asc`);
    for (const l of cold) {
      if (L.giftOf(l)) { await patch(l.id, { followed_up_at: new Date().toISOString() }); continue; }
      await draft(l, 'followup', L.FOLLOWUP[L.langCode(l.lang || l.language)](l));
      await patch(l.id, { followed_up_at: new Date().toISOString() });
      out.followups++;
    }
  } catch (e) { out.errors.push('followups ' + e.message); }

  // 4. one year after a proposal
  try {
    const year = await L.sb(`leads?status=eq.delivered&anniv_sent_at=is.null&no_marketing=eq.false&delivered_at=lte.${ago(365 * 24)}&delivered_at=gte.${ago(372 * 24)}&select=*`);
    for (const l of year) {
      if (!/propos|demande|طلب/i.test(l.session || '') || L.giftOf(l)) continue;
      await draft(l, 'anniv', L.ANNIV[L.langCode(l.lang || l.language)](l));
      await patch(l.id, { anniv_sent_at: new Date().toISOString() });
      out.anniversaries++;
    }
  } catch (e) { out.errors.push('anniversaries ' + e.message); }

  // 5. today's and tomorrow's sessions (planning kept by the business assistant)
  try {
    const B = require('./_biz');
    const day = d => new Intl.DateTimeFormat('en-CA', { timeZone: B.TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
    const today = B.todayParis(), tomorrow = day(Date.now() + 86400e3);
    const list = await L.sb(`bot_sessions?status=eq.planned&starts_at=gte.${encodeURIComponent(new Date(Date.now() - 6 * 3600e3).toISOString())}&starts_at=lt.${encodeURIComponent(new Date(Date.now() + 54 * 3600e3).toISOString())}&order=starts_at.asc&select=*`);
    const now = list.filter(x => day(x.starts_at) === today && new Date(x.starts_at) > Date.now());
    const next = list.filter(x => day(x.starts_at) === tomorrow);
    if (now.length || next.length) {
      const parts = [];
      if (now.length) parts.push('☀️ <b>Aujourd’hui</b>\n' + now.map(B.sessionLine).join('\n'));
      if (next.length) parts.push('📅 <b>Demain</b>\n' + next.map(B.sessionLine).join('\n') + '\n\nPense à charger tes batteries et vider tes cartes 🔋');
      await say(parts.join('\n\n'));
      out.sessions = now.length + next.length;
    }
    // every Monday: the money still owed
    if (new Date().getUTCDay() === 1) {
      const pend = await B.pendingList();
      if (pend.length) await say(`⏳ <b>On te doit ${B.eur(pend.reduce((a, p) => a + Number(p.amount), 0))}</b>\n\n` + pend.map(p => `• ${L.esc(p.client)} : ${B.eur(p.amount)}${p.invoice_no ? ` (facture ${p.invoice_no})` : ''}`).join('\n') + '\n\nTouche un bouton quand l’argent arrive :', { reply_markup: await B.pendingButtons() });
    }
  } catch (e) { out.errors.push('sessions ' + e.message); }

  console.log('daily:', JSON.stringify(out));
  res.status(200).json(out);
};
