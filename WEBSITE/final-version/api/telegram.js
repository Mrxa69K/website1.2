// Telegram bot for Melissa's blog. It only talks to Melissa (TELEGRAM_CHAT_ID) and hands every
// real job (ideas, writing, corrections, publishing) to the GitHub Action "Blog bot", which has
// all the time it needs. This function just answers fast.
//
// Environment variables (Cloudflare Pages > Settings > Variables and secrets):
//   TELEGRAM_BOT_TOKEN       from @BotFather
//   TELEGRAM_WEBHOOK_SECRET  any long random string (also used once to connect the bot)
//   TELEGRAM_CHAT_ID         Melissa's chat id (the bot tells her what it is on the first message)
//   GITHUB_TOKEN             fine-grained token on Mrxa69K/website1.2 with "Contents: Read and write"
//
// Connect the bot once by opening: https://www.melissaphotographyparis.fr/api/telegram/?setup=<TELEGRAM_WEBHOOK_SECRET>

const REPO = 'Mrxa69K/website1.2';
const L = require('./_lib');
const M = require('./_mail');
const C = require('./_campaigns');
const PH = require('./_photos');
const A = require('./_assistant');
const B = require('./_biz');

async function tg(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return r.json().catch(() => ({}));
}

async function dispatch(payload) {
  const r = await fetch(`https://api.github.com/repos/${REPO}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'melissa-blog-bot',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ event_type: 'blog-bot', client_payload: payload }),
  });
  return r.status === 204;
}

// "1. Title" / "   🔎 query · 📂 category" lines of an ideas message
function ideaFrom(text, n) {
  const lines = String(text || '').split('\n');
  const i = lines.findIndex(l => l.trim().startsWith(n + '. '));
  if (i < 0) return null;
  const title = lines[i].trim().slice(String(n).length + 2).trim();
  const meta = lines[i + 1] || '';
  const query = (meta.match(/🔎\s*([^·\n]+)/) || [])[1];
  const category = (meta.match(/📂\s*([a-z]+)/) || [])[1];
  return { title, query: query ? query.trim() : '', category: category || '' };
}

const HELP = [
  'Voici comment je fonctionne :',
  '',
  '<b>Ton assistante business</b>',
  '• Écris-moi normalement, comme à une associée : « Zoltán m’a payé 150 € en PayPal », « séance samedi 18h45 avec Tonio à Bir-Hakeim », « combien j’ai gagné en novembre ? », « des idées pour avoir plus de mariages ? ». Je connais ton activité, tes prix, tes paiements et ton planning, et je note ce que tu me dis (avec un bouton pour annuler).',
  '• Tu peux aussi modifier ou supprimer : « déplace la séance de Tonio à 19h », « le paiement de Lucas c’était 150 € pas 130 », « supprime la séance de Marc du 20 et son paiement ». Pour une suppression, je te demande de confirmer avec un bouton. Si c’était une réservation en ligne, le créneau se libère aussi sur le site et dans ton agenda.',
  '• /gains : ce que tu as gagné ce mois-ci (ou /gains novembre)',
  '• /attente : l’argent qu’on te doit, avec un bouton quand c’est payé',
  '• /planning : tes prochaines séances (je te les rappelle aussi la veille)',
  '• /facture Lucas 130 € Open de Toulouse du 7 novembre : je prépare la facture, puis le PDF arrive ici',
  '• /note : quelque chose à retenir sur ton activité (un prix, une règle, un contact)',
  '',
  '<b>Tes clients</b>',
  '• Chaque demande du site arrive ici, puis une minute après, une réponse prête dans la langue du client. Touche « Envoyer », ou réponds au brouillon pour le modifier (ex. : « pas dispo le 14, propose le 15 »).',
  '• 3 jours sans réservation après ta réponse : je te prépare une relance.',
  '• Envoie-moi tes photos (une ou un album, avec un petit mot : lieu, artiste, type de séance) : je les range dans ta photothèque. Ensuite, un bouton pour écrire un article avec elles, ou pour avoir 3 légendes Instagram (histoire, courte, engagement) inspirées de ce qui marche en ce moment, avec 5 hashtags.',
  '• Quand tu choisis une idée d’article, je te montre tes dernières photos : touche celles que tu veux (la première = la couverture), puis ✅.',
  '',
  '<b>Ton blog</b>',
  '• Chaque lundi, je t’envoie 5 idées d’articles. Touche ✅ sous celles que tu veux.',
  '• J’écris l’article en français, anglais et arabe, puis je t’envoie un aperçu.',
  '• Pour corriger : réponds directement au message de l’aperçu avec ce que tu veux changer.',
  '• Pour publier : touche « Publier ».',
  '',
  'Commandes :',
  '/idees : 5 nouvelles idées maintenant',
  '/ecrire ton sujet : un article sur le sujet de ton choix (ajoute tes notes après le sujet)',
  '/google : vérifier si Google a indexé tes articles récents',
  '/bilan : ton bilan (demandes, Google, à faire)',
  '/campagne : tes textes prêts pour la prochaine date clé (Noël, Saint-Valentin...)',
  '/client Prénom e-mail : ajouter un ancien client (ajoute en ou ar à la fin s’il parle anglais ou arabe)',
].join('\n');

const DEFAULT_SUBJECT = { fr: 'Votre demande de séance photo', en: 'Your photo session request', ar: 'طلب جلسة التصوير' };

// a draft was sent (by e-mail here, or by Melissa on WhatsApp/Instagram): the request becomes "Répondu"
async function markSent(lead, kind) {
  if (kind === 'reply' && lead.status === 'new') {
    const rows = await L.sb(`leads?id=eq.${lead.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'replied', replied_at: new Date().toISOString() }) });
    const l2 = (rows && rows[0]) || lead;
    if (l2.tg_message_id) await tg('editMessageText', { chat_id: process.env.TELEGRAM_CHAT_ID, message_id: Number(l2.tg_message_id), text: L.leadText(l2), parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: L.leadButtons(l2) });
  }
}

// draft buttons: send:<id> (send the e-mail) and sent:<id> (already sent elsewhere)
async function draftAction(cb, data) {
  const [act, id] = data.split(':');
  const d = L.parseDraft(cb.message.text);
  if (!d || d.id !== id) { await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Brouillon illisible, réponds-lui pour le refaire', show_alert: true }); return; }
  if (!L.hasDb()) { await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Base de données pas reliée', show_alert: true }); return; }
  const lead = ((await L.sb(`leads?id=eq.${id}&select=*`)) || [])[0];
  if (!lead) { await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Demande introuvable' }); return; }
  const owner = process.env.TELEGRAM_CHAT_ID;
  if (act === 'send') {
    const to = lead.email || (L.isEmail(lead.contact) ? lead.contact : '');
    const lc = L.langCode(lead.lang || lead.language);
    if (!to) { await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Pas d’adresse e-mail pour ce client', show_alert: true }); return; }
    try {
      await M.send({ to, subject: d.subject || DEFAULT_SUBJECT[lc], lang: lc, body: d.body, image: d.kind !== 'followup' });
    } catch (e) {
      console.error('send draft', e.message);
      await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'L’e-mail n’est pas parti : ' + e.message.slice(0, 120), show_alert: true });
      return;
    }
  }
  await markSent(lead, d.kind);
  const when = new Date().toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
  await tg('editMessageReplyMarkup', { chat_id: owner, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [[{ text: `✅ Envoyé le ${when}`, callback_data: 'noop' }]] } });
  await tg('answerCallbackQuery', { callback_query_id: cb.id, text: act === 'send' ? 'E-mail envoyé ✅' : 'Noté ✅' });
}

// campaign buttons: camp:test:<id> (to Melissa) and camp:send:<id> (to past clients)
async function campaignAction(cb, data) {
  const [, act, cid] = data.split(':');
  const camp = C.byId(cid);
  const owner = process.env.TELEGRAM_CHAT_ID;
  if (!camp || !camp.email) { await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Campagne introuvable' }); return; }
  const mail = (l, lc, unsub) => {
    const t = camp.email[lc] || camp.email.fr;
    return { subject: t.subject, lang: lc, body: t.body(l.name), button: { label: t.button, url: L.SITE + camp.email.link[lc] }, unsubscribe: unsub };
  };
  if (act === 'test') {
    try { await M.send({ to: process.env.MAIL_USER, ...mail({ name: 'Melissa' }, 'fr', L.SITE + '/') }); }
    catch (e) { await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Test pas envoyé : ' + e.message.slice(0, 120), show_alert: true }); return; }
    await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Test envoyé sur ta boîte mail ✅', show_alert: true });
    return;
  }
  const active = C.active();
  if (!active || active.id !== cid) { await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Cette campagne n’a pas encore commencé', show_alert: true }); return; }
  const key = C.keyOf(camp);
  await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Envoi en cours…' });
  await tg('editMessageReplyMarkup', { chat_id: owner, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } });
  const list = await L.sb(`leads?email=not.is.null&no_marketing=eq.false&status=in.(booked,delivered)&campaigns_sent=not.cs.{${key}}&select=*`);
  let ok = 0; const fails = [];
  for (const l of list) {
    const lc = L.langCode(l.lang || l.language);
    try {
      await M.send({ to: l.email, ...mail(l, lc, L.unsubUrl(l)) });
      await L.sb(`leads?id=eq.${l.id}`, { method: 'PATCH', body: JSON.stringify({ campaigns_sent: [...(l.campaigns_sent || []), key] }), headers: { Prefer: 'return=minimal' } });
      ok++;
    } catch (e) { fails.push(l.name); console.error('campaign mail', e.message); }
  }
  await tg('sendMessage', { chat_id: owner, text: `📨 Campagne ${camp.name} : ${ok} e-mail${ok > 1 ? 's' : ''} envoyé${ok > 1 ? 's' : ''}.` + (fails.length ? `
Pas partis : ${fails.join(', ')}` : '') });
}

// /client Prénom e-mail [en|ar] : a past client, for the campaigns (no review request)
async function addClient(text, say) {
  const rest = text.replace(/^\/client(@\w+)?/i, '').trim();
  const email = (rest.match(/[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}/i) || [])[0];
  const lc = /\b(ar|arabe|arabic)\s*$/i.test(rest) ? 'ar' : /\b(en|anglais|english)\s*$/i.test(rest) ? 'en' : 'fr';
  const name = rest.replace(email || '', '').replace(/\b(ar|arabe|arabic|en|anglais|english|fr)\s*$/i, '').trim();
  if (!email || !name) { await say('Écris le prénom puis l’e-mail, par exemple :\n/client Sarah sarah@gmail.com\n(ajoute « en » ou « ar » à la fin si la personne parle anglais ou arabe)'); return; }
  if (!L.hasDb()) { await say('Base de données pas reliée.'); return; }
  const dup = await L.sb(`leads?email=eq.${encodeURIComponent(email)}&select=id`);
  if (dup.length) { await say(`ℹ️ ${email} est déjà dans tes clients.`); return; }
  const now = new Date().toISOString();
  await L.sb('leads', { method: 'POST', body: JSON.stringify({ name: name.slice(0, 80), contact: email, email, session: 'Ancien client', lang: lc, language: { fr: 'French', en: 'English', ar: 'Arabic' }[lc], status: 'delivered', delivered_at: now, review_sent_at: now }), headers: { Prefer: 'return=minimal' } });
  await say(`✅ ${name} (${email}) est ajouté·e à tes anciens clients. Il ou elle recevra tes prochaines campagnes, en ${{ fr: 'français', en: 'anglais', ar: 'arabe' }[lc]}.`);
}

// status buttons under a client request: lead:<r|b|d|x>:<id>
async function leadStatus(cb, data) {
  const [, code, id] = data.split(':');
  const status = L.CODES[code];
  if (!status || !/^[0-9a-f-]{36}$/.test(id || '')) { await tg('answerCallbackQuery', { callback_query_id: cb.id }); return; }
  if (!L.hasDb()) { await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Base de données pas encore reliée (SUPABASE_SECRET_KEY)', show_alert: true }); return; }
  const patch = { status };
  if (L.STAMP[status]) patch[L.STAMP[status]] = new Date().toISOString();
  // a new delivery date restarts the 2-day wait; a gift voucher buyer gets no review request (no photos yet)
  if (status === 'delivered') patch.review_sent_at = null;
  let rows = await L.sb(`leads?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
  let lead = rows && rows[0];
  if (!lead) { await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Demande introuvable' }); return; }
  const isGift = !!L.giftOf(lead);
  if (status === 'delivered' && isGift) {
    rows = await L.sb(`leads?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ review_sent_at: new Date().toISOString() }) });
    lead = (rows && rows[0]) || lead;
  }
  const owner = process.env.TELEGRAM_CHAT_ID;
  await tg('editMessageText', { chat_id: owner, message_id: cb.message.message_id, text: L.leadText(lead), parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: L.leadButtons(lead) });
  let note = L.STATUS[status];
  if (status === 'delivered' && isGift) note = '📦 Bon cadeau livré. Pas de demande d’avis : la personne réservera sa séance plus tard.';
  else if (status === 'delivered') {
    if (lead.email) note = '📦 Livré. La demande d’avis partira par e-mail dans 2 jours.';
    else {
      note = '📦 Livré';
      const lc = L.langCode(lead.lang || lead.language);
      const text = L.ASK_REVIEW[lc](lead.name);
      const phone = L.leadPhone(lead);
      await tg('sendMessage', {
        chat_id: owner, reply_to_message_id: cb.message.message_id,
        text: phone
          ? `⭐ ${lead.name} n’a pas laissé d’e-mail. Dans 1 ou 2 jours, envoie-lui la demande d’avis sur WhatsApp :`
          : `⭐ ${lead.name} n’a pas laissé d’e-mail. Dans 1 ou 2 jours, envoie-lui ce message pour demander un avis :\n\n${text}`,
        reply_markup: phone ? { inline_keyboard: [[{ text: '⭐ Demander un avis sur WhatsApp', url: `https://wa.me/${phone}?text=${encodeURIComponent(text)}` }]] } : undefined,
      });
    }
  }
  await tg('answerCallbackQuery', { callback_query_id: cb.id, text: note });
}

module.exports = async (req, res) => {
  const SECRET = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!process.env.TELEGRAM_BOT_TOKEN || !SECRET) { res.status(204).end(); return; }

  // one-time setup: connect Telegram to this URL
  if (req.method === 'GET') {
    if (!req.query || req.query.setup !== SECRET) { res.status(404).end(); return; }
    const url = `https://${req.headers.host}/api/telegram/`;
    const hook = await tg('setWebhook', { url, secret_token: SECRET, allowed_updates: ['message', 'callback_query'] });
    await tg('setMyCommands', { commands: [
      { command: 'gains', description: 'Ce que j’ai gagné ce mois-ci' },
      { command: 'attente', description: 'L’argent qu’on me doit' },
      { command: 'planning', description: 'Mes prochaines séances' },
      { command: 'facture', description: 'Préparer une facture' },
      { command: 'note', description: 'Retenir une info sur mon activité' },
      { command: 'idees', description: '5 nouvelles idées d’articles' },
      { command: 'ecrire', description: 'Écrire un article sur un sujet' },
      { command: 'google', description: 'Google a-t-il indexé mes articles ?' },
      { command: 'bilan', description: 'Mon bilan : demandes, Google, à faire' },
      { command: 'campagne', description: 'Textes prêts pour la prochaine date clé' },
      { command: 'client', description: 'Ajouter un ancien client (prénom e-mail)' },
      { command: 'aide', description: 'Comment ça marche' },
    ] });
    res.status(200).json({ connected: !!hook.ok, url, telegram: hook.description || '' });
    return;
  }

  if (req.headers['x-telegram-bot-api-secret-token'] !== SECRET) { res.status(401).end(); return; }
  const u = req.body || {};
  const cb = u.callback_query;
  const msg = u.message;
  const chatId = String((msg && msg.chat && msg.chat.id) || (cb && cb.message && cb.message.chat.id) || '');
  const OWNER = String(process.env.TELEGRAM_CHAT_ID || '');

  if (!OWNER) {
    if (chatId) await tg('sendMessage', { chat_id: chatId, text: `Bonjour ! Ton identifiant Telegram est ${chatId}.\nAjoute-le dans Cloudflare sous le nom TELEGRAM_CHAT_ID (et dans GitHub), puis redéploie le site.` });
    res.status(200).end(); return;
  }
  if (chatId !== OWNER) { res.status(200).end(); return; }

  const say = text => tg('sendMessage', { chat_id: OWNER, text });
  const go = async (payload, okText) => {
    const ok = await dispatch(payload);
    await say(ok ? okText : '❌ Je n’arrive pas à joindre GitHub. Vérifie le GITHUB_TOKEN dans Cloudflare.');
  };

  try {
    if (cb) {
      const data = String(cb.data || '');
      if (data.startsWith('biz:')) {
        await A.action(cb, data, dispatch);
      } else if (data.startsWith('lead:')) {
        await leadStatus(cb, data);
      } else if (data.startsWith('send:') || data.startsWith('sent:')) {
        await draftAction(cb, data);
      } else if (data.startsWith('camp:')) {
        await campaignAction(cb, data);
      } else if (data.startsWith('lib:')) {
        await PH.libAction(cb, data, dispatch);
      } else if (data.startsWith('pk:')) {
        await PH.pickerAction(cb, data, dispatch);
      } else if (data.startsWith('pick:')) {
        const idea = ideaFrom(cb.message.text, data.slice(5));
        await tg('answerCallbackQuery', { callback_query_id: cb.id, text: idea ? 'C’est parti ✍️' : 'Idée introuvable' });
        // with photos in the library, Melissa first chooses the photos for this article
        if (idea && !(await PH.showPicker(idea))) await go({ action: 'write', ...idea }, `✍️ J’écris « ${idea.title} ». Je t’envoie l’aperçu dans quelques minutes.`);
      } else if (data === 'more') {
        await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Je cherche…' });
        await go({ action: 'ideas' }, '💡 Je cherche 5 autres idées…');
      } else if (data.startsWith('pub:')) {
        await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Publication…' });
        await tg('editMessageReplyMarkup', { chat_id: OWNER, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } });
        await go({ action: 'publish', id: data.slice(4) }, '🚀 Je publie l’article…');
      } else if (data.startsWith('drop:')) {
        await tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Brouillon abandonné' });
        await tg('editMessageReplyMarkup', { chat_id: OWNER, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } });
        await go({ action: 'discard', id: data.slice(5) }, '🗑 Brouillon abandonné.');
      } else {
        await tg('answerCallbackQuery', { callback_query_id: cb.id }); // "noop" and old buttons
      }
    } else if (msg && (msg.photo || (msg.document && /^image\//.test(msg.document.mime_type || '')))) {
      // every photo goes to the blog photo library; the first of an album asks what to do with it
      if (!L.hasDb()) {
        const file_id = msg.photo ? msg.photo[msg.photo.length - 1].file_id : msg.document.file_id;
        if (!msg.media_group_id || msg.caption) await go({ action: 'caption', file_id, note: String(msg.caption || '').slice(0, 800) }, '📸 Je regarde ta photo et je cherche de l’inspiration, tes légendes arrivent dans une à deux minutes…');
      } else {
        try { await PH.savePhoto(msg); }
        catch (e) { console.error('photo library', e.message); await say('❌ Je n’ai pas pu ranger cette photo : ' + e.message.slice(0, 150)); }
      }
    } else if (msg && typeof msg.text === 'string') {
      const text = msg.text.trim();
      const reply = msg.reply_to_message && msg.reply_to_message.text;
      const ref = reply && (reply.match(/Réf\s*:\s*blog\/([a-z0-9]+)/) || [])[1];
      const draft = reply && L.parseDraft(reply);
      const batch = reply && (reply.match(/Réf\s*:\s*photos\/(\S+)/) || [])[1];
      if (batch && !text.startsWith('/')) {
        await PH.writeFromBatch(batch, text, go);
      } else if (draft && !text.startsWith('/')) {
        await tg('editMessageReplyMarkup', { chat_id: OWNER, message_id: msg.reply_to_message.message_id, reply_markup: { inline_keyboard: [] } });
        await go({ action: 'reply', id: draft.id, kind: draft.kind, comment: text.slice(0, 1500), previous: (draft.subject ? `Objet : ${draft.subject}\n\n` : '') + draft.body.slice(0, 3000) }, '✏️ Bien noté, je réécris la réponse.');
      } else if (/^\/gains?\b/i.test(text)) {
        if (!L.hasDb()) await say('Base de données pas reliée (SUPABASE_SECRET_KEY dans Cloudflare).');
        else await tg('sendMessage', { chat_id: OWNER, text: await B.monthText(B.parseMonth(text.replace(/^\/gains?(@\w+)?/i, ''))), parse_mode: 'HTML' });
      } else if (/^\/(attente|impayes?|du)\b/i.test(text)) {
        if (!L.hasDb()) await say('Base de données pas reliée (SUPABASE_SECRET_KEY dans Cloudflare).');
        else {
          const pend = await B.pendingList();
          await tg('sendMessage', { chat_id: OWNER, parse_mode: 'HTML', text: pend.length ? `⏳ <b>On te doit ${B.eur(pend.reduce((a, p) => a + Number(p.amount), 0))}</b>\n\n` + pend.map(p => `• ${L.esc(p.client)} : ${B.eur(p.amount)}${p.invoice_no ? ` (facture ${p.invoice_no})` : ''}${p.note ? ` · ${L.esc(p.note)}` : ''}`).join('\n') + '\n\nTouche un bouton quand l’argent arrive :' : '✅ Personne ne te doit rien.', reply_markup: pend.length ? await B.pendingButtons() : undefined });
        }
      } else if (/^\/planning\b/i.test(text)) {
        if (!L.hasDb()) await say('Base de données pas reliée (SUPABASE_SECRET_KEY dans Cloudflare).');
        else await tg('sendMessage', { chat_id: OWNER, text: await B.planningText(), parse_mode: 'HTML' });
      } else if (/^\/facture\b/i.test(text)) {
        const rest = text.replace(/^\/facture(@\w+)?/i, '').trim();
        if (!rest) await say('Dis-moi pour qui, combien et pour quoi, par exemple :\n/facture Cultur’all 50 € concert Raï Roots du 21 novembre');
        else await A.chat(rest, { forceInvoice: true, dispatch });
      } else if (/^\/note\b/i.test(text)) {
        const rest = text.replace(/^\/note(@\w+)?/i, '').trim();
        if (!rest) await say('Écris ce que je dois retenir juste après, par exemple :\n/note Je ne fais plus de séances avant 8h.');
        else if (!L.hasDb()) await say('Base de données pas reliée (SUPABASE_SECRET_KEY dans Cloudflare).');
        else { const n = await B.addNote(rest, 'general'); await tg('sendMessage', { chat_id: OWNER, text: '🧠 Retenu.', reply_markup: { inline_keyboard: [[{ text: '↩️ Oublier', callback_data: `biz:undo:n:${n.id}` }]] } }); }
      } else if (/^\/bilan\b/i.test(text)) {
        await go({ action: 'report' }, '📊 Je prépare ton bilan…');
      } else if (/^\/campagnes?\b/i.test(text)) {
        await go({ action: 'season' }, '📅 Je prépare tes textes…');
      } else if (/^\/client\b/i.test(text)) {
        await addClient(text, say);
      } else if (ref && !text.startsWith('/')) {
        // the old version can no longer be published by mistake: the corrected draft comes with new buttons
        await tg('editMessageReplyMarkup', { chat_id: OWNER, message_id: msg.reply_to_message.message_id, reply_markup: { inline_keyboard: [] } });
        await go({ action: 'revise', id: ref, comment: text.slice(0, 2000) }, '✏️ Bien noté, je corrige et je te renvoie l’aperçu.');
      } else if (/^\/idees?\b/i.test(text)) {
        await go({ action: 'ideas' }, '💡 Je cherche 5 idées…');
      } else if (/^\/google\b/i.test(text)) {
        await go({ action: 'check', all: true }, '🔎 Je demande à Google, réponse dans une minute…');
      } else if (/^\/ecrire\b/i.test(text)) {
        const rest = text.replace(/^\/ecrire(@\w+)?/i, '').trim();
        if (!rest) await say('Écris le sujet juste après la commande, par exemple :\n/ecrire Photos de mariage au parc de Sceaux. Mes notes : …');
        else {
          const [title, ...notes] = rest.split(/\n|Mes notes\s*:/i);
          const idea = { title: title.trim().replace(/[.\s]+$/, '').slice(0, 160), notes: notes.join(' ').trim().slice(0, 1500) };
          if (!(await PH.showPicker(idea))) await go({ action: 'write', ...idea }, `✍️ J’écris « ${title.trim().slice(0, 80)} ». Je t’envoie l’aperçu dans quelques minutes.`);
        }
      } else if (/^\/(start|aide|help)\b/i.test(text)) {
        await tg('sendMessage', { chat_id: OWNER, text: HELP, parse_mode: 'HTML' });
      } else if (text.startsWith('/')) {
        await say('Je ne connais pas cette commande. Tape /aide pour la liste, ou écris-moi normalement.');
      } else {
        // anything else: a conversation with the business assistant
        await A.chat(text, { dispatch });
      }
    }
  } catch (e) {
    console.error('telegram bot error', e && e.message);
  }
  res.status(200).end();
};
