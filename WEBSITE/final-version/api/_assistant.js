// Melissa's business assistant on Telegram: she writes freely ("Zoltán m'a payé 150 en PayPal",
// "combien j'ai gagné en novembre ?", "fais une facture pour Lucas, 130 € l'Open de Toulouse"),
// the AI answers with everything it knows about her business and records what she tells it.
// Every recorded line comes with an undo button. Invoices are drafted here, then the GitHub
// Action "Blog bot" turns the draft into a PDF (it has a real browser to print it).
const L = require('./_lib');
const B = require('./_biz');
const AI = require('./_ai');

const OWNER = () => process.env.TELEGRAM_CHAT_ID;
const send = (text, extra = {}) => L.tg('sendMessage', { chat_id: OWNER(), text: String(text).slice(0, 4000), disable_web_page_preview: true, ...extra });

const SYSTEM = ctx => `Tu es l'assistante business de Melissa (on l'appelle aussi Toza), photographe à Paris. Tu lui parles sur Telegram en français, en la tutoyant, comme une associée qui connaît son activité par cœur : chaleureuse, directe, concrète, honnête (tu oses lui dire quand une idée n'est pas bonne ou quand il manque de l'argent). Réponses courtes : quelques phrases, une petite liste seulement si c'est utile. Pas de jargon. N'utilise JAMAIS de tiret cadratin ni demi-cadratin. Pas de mise en forme Markdown (pas d'astérisques).

Ce que tu sais (données à jour de sa base) :
${ctx}

Tu peux enregistrer des choses dans sa base. Ajoute une action SEULEMENT quand Melissa affirme un fait réel à noter ou demande une facture ; jamais pour une hypothèse ou une question.
- "payment" : un paiement reçu (status "paid") ou attendu (status "pending"). kind : "photo" (photo et vidéo), "it" (informatique, Upwork, Otomy), "chomage" (France Travail), "autre". channel en minuscules : paypal, virement, airbnb, especes, artydrop, wero, lydia, cheque... date au format AAAA-MM-JJ (le jour de réception ; aujourd'hui si elle ne précise pas).
- "mark_paid" : un paiement qui était dans « À recevoir » vient d'arriver (client + montant).
- "session" : une séance réservée. starts_at au format ISO avec le fuseau de Paris (+01:00 en hiver, +02:00 de fin mars à fin octobre). Si l'heure manque, demande-la au lieu d'enregistrer.
- "note" : une information durable sur son activité à retenir (prix, règle, contact, objectif...). topic court.
- "edit_article" : modifier un article de blog déjà en ligne (titre, texte, description...). article : le lien, le slug ou le titre de l'article ; change : la modification exacte demandée (recopie mot pour mot le texte qu'elle impose). La modification part en ligne toute seule en 2 ou 3 minutes.
- "invoice" : une facture à préparer. items : [{"desc":"intitulé court","detail":"lieu, date de la prestation...","qty":1,"unit":montant}]. Ajoute client_address, client_siret, client_email seulement si elle les donne. N'invente aucun montant.
Tu ne peux RIEN faire d'autre que ces actions : ne prétends jamais avoir modifié, envoyé, publié ou supprimé quelque chose sans l'action correspondante. Si on te demande autre chose (modifier une page du site qui n'est pas un article, envoyer un e-mail, changer un prix sur le site...), dis honnêtement que tu ne peux pas le faire d'ici et propose comment s'y prendre.
Ne dis pas que c'est enregistré dans ta réponse : la confirmation s'affiche toute seule sous ton message. Si une info indispensable manque (montant, client, date), pose la question au lieu d'agir.

Réponds uniquement en JSON : {"reply":"ton message","actions":[{"type":"...", ...}]}`;

async function history(n = 12) {
  const rows = await L.sb(`bot_chat?order=id.desc&limit=${n}&select=role,content`).catch(() => []);
  return rows.reverse();
}
const remember = (role, content) => L.sb('bot_chat', { method: 'POST', body: JSON.stringify({ role, content: String(content).slice(0, 4000) }), headers: { Prefer: 'return=minimal' } }).catch(() => {});

/* ---------- actions ---------- */
async function clientBlock(name, extra = {}) {
  const c = await B.findClient(name);
  const lines = [];
  if (c) {
    lines.push(c.name, ...String(c.address || '').split('\n').filter(Boolean));
    if (c.siret) lines.push(`SIRET : ${c.siret}`);
    if (c.email) lines.push(c.email);
    return { name: c.name, block: lines.join('\n'), known: true, missing: !c.address };
  }
  // new client: keep the details for next time
  const row = { name: String(name).slice(0, 120), address: extra.client_address || '', siret: extra.client_siret || '', email: extra.client_email || '' };
  await L.sb('bot_clients', { method: 'POST', body: JSON.stringify(row), headers: { Prefer: 'return=minimal' } }).catch(() => {});
  lines.push(row.name, ...String(row.address).split('\n').filter(Boolean));
  if (row.siret) lines.push(`SIRET : ${row.siret}`);
  if (row.email) lines.push(row.email);
  return { name: row.name, block: lines.join('\n'), known: false, missing: !row.address };
}

async function draftInvoice(a) {
  const items = (Array.isArray(a.items) ? a.items : []).map(i => ({ desc: String(i.desc || '').slice(0, 160), detail: String(i.detail || '').slice(0, 300), qty: Number(i.qty) || 1, unit: Math.round(Number(i.unit) * 100) / 100 })).filter(i => i.desc && i.unit > 0);
  if (!items.length) throw new Error('il manque l’intitulé ou le montant');
  const c = await clientBlock(a.client, a);
  const no = await B.nextInvoiceNo();
  const total = items.reduce((s, i) => s + i.qty * i.unit, 0);
  await L.sb('bot_invoices', { method: 'POST', body: JSON.stringify({ no, client: c.name, client_block: c.block, items, total, status: 'draft' }), headers: { Prefer: 'return=minimal' } });
  const text = [
    `🧾 Facture ${no} (brouillon)`, '',
    'Client :', c.block, '',
    ...items.map(i => `• ${i.desc}${i.detail ? ` (${i.detail})` : ''} : ${i.qty > 1 ? i.qty + ' x ' : ''}${B.eur(i.unit)}`),
    '', `Total : ${B.eur(total)} (TVA non applicable, art. 293 B du CGI)`,
    c.missing ? '\n⚠️ Je n’ai pas l’adresse de ce client. Tu peux générer quand même, ou me la donner (« l’adresse de Lucas c’est ... ») puis refaire la facture.' : '',
  ].filter(x => x !== '').join('\n');
  return { text, markup: { inline_keyboard: [[{ text: '📄 Générer le PDF', callback_data: `biz:inv:${no}` }], [{ text: '🗑 Annuler ce brouillon', callback_data: `biz:invdel:${no}` }]] } };
}

async function run(a, ctx = {}) {
  if (a.type === 'payment') {
    const p = await B.addPayment(a);
    const what = p.status === 'pending' ? `⏳ Noté à recevoir : ${p.client}, ${B.eur(p.amount)}` : `✅ Paiement noté : ${p.client}, ${B.eur(p.amount)}${p.channel ? ' (' + p.channel + ')' : ''}, le ${B.fmtDay(p.paid_on)}`;
    return { text: what, button: { text: '↩️ Annuler', callback_data: `biz:undo:p:${p.id}` } };
  }
  if (a.type === 'mark_paid') {
    const pend = await B.pendingList();
    const n = s => String(s || '').toLowerCase();
    const hit = pend.find(p => n(p.client).includes(n(a.client).split(' ')[0]) && (!a.amount || Number(p.amount) === Number(a.amount))) || pend.find(p => n(p.client).includes(n(a.client).split(' ')[0]));
    if (!hit) return { text: `🤔 Je ne trouve pas « ${a.client} » dans tes paiements à recevoir. Dis-moi le montant et je le note comme reçu.` };
    await B.markPaid(hit.id, a.date);
    return { text: `✅ ${hit.client} a payé ${B.eur(hit.amount)}, c’est noté.`, button: { text: '↩️ Annuler', callback_data: `biz:unpaid:${hit.id}` } };
  }
  if (a.type === 'session') {
    const s = await B.addSession(a);
    return { text: `📅 Séance notée : ${B.fmtWhen(s.starts_at)}, ${s.client}${s.place ? ', ' + s.place : ''}. Je te la rappellerai la veille.`, button: { text: '↩️ Annuler', callback_data: `biz:undo:s:${s.id}` } };
  }
  if (a.type === 'note') {
    const nt = await B.addNote(a.content, a.topic);
    return { text: `🧠 Retenu : ${String(nt.content).slice(0, 140)}`, button: { text: '↩️ Oublier', callback_data: `biz:undo:n:${nt.id}` } };
  }
  if (a.type === 'invoice') return { invoice: await draftInvoice(a) };
  if (a.type === 'edit_article') {
    if (!a.article || !a.change) throw new Error('article ou modification manquante');
    if (!ctx.dispatch) throw new Error('GitHub injoignable');
    const ok = await ctx.dispatch({ action: 'edit_post', ref: String(a.article).slice(0, 300), comment: String(a.change).slice(0, 1500) });
    return { text: ok ? '✍️ Je modifie l’article, je te préviens dès que c’est en ligne (2 à 3 minutes).' : '❌ Je n’arrive pas à joindre GitHub, l’article n’a pas été modifié.' };
  }
  return null;
}

async function chat(text, { forceInvoice = false, dispatch } = {}) {
  if (!L.hasDb()) { await send('⚠️ Ta base de données n’est pas reliée : ajoute SUPABASE_SECRET_KEY dans Cloudflare puis redéploie.'); return; }
  if (!AI.ready()) { await send('⚠️ Pour discuter avec moi, ajoute GEMINI_API_KEY dans Cloudflare (la même clé que dans GitHub), puis redéploie.'); return; }
  await L.tg('sendChatAction', { chat_id: OWNER(), action: 'typing' });
  const [ctx, past] = await Promise.all([B.context(), history()]);
  const msg = forceInvoice ? `Prépare une facture (action "invoice") : ${text}` : text;
  let out;
  try {
    out = await AI.json(SYSTEM(ctx), [...past, { role: 'user', content: msg }], { maxTokens: 3000 });
  } catch (e) {
    await send('😕 ' + e.message + '. Réessaie dans un instant.');
    return;
  }
  const reply = String(out.reply || '').replace(/\s*[—–]\s*/g, ', ').trim();
  await remember('user', text);
  if (reply) await remember('assistant', reply);
  const done = [], buttons = [], invoices = [];
  for (const a of (Array.isArray(out.actions) ? out.actions : []).slice(0, 8)) {
    try {
      const r = await run(a, { dispatch });
      if (!r) continue;
      if (r.invoice) invoices.push(r.invoice);
      else { done.push(r.text); if (r.button) buttons.push([r.button]); }
    } catch (e) { done.push(`⚠️ Pas enregistré (${a.type}) : ${e.message}`); }
  }
  const body = [reply, done.length ? done.join('\n') : ''].filter(Boolean).join('\n\n');
  if (body) await send(body, buttons.length ? { reply_markup: { inline_keyboard: buttons } } : {});
  for (const inv of invoices) await send(inv.text, { reply_markup: inv.markup });
}

/* ---------- buttons: biz:paid / biz:unpaid / biz:undo / biz:inv / biz:invdel ---------- */
async function action(cb, data, dispatch) {
  const parts = data.split(':');
  const act = parts[1];
  const ans = (text, alert) => L.tg('answerCallbackQuery', { callback_query_id: cb.id, text, show_alert: !!alert });
  const strip = () => L.tg('editMessageReplyMarkup', { chat_id: OWNER(), message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } });
  if (act === 'paid') {
    const p = await B.markPaid(parts[2]);
    if (!p) return ans('Paiement introuvable');
    await ans(`✅ ${p.client} : ${B.eur(p.amount)} reçu`);
    await send(`✅ ${p.client} a payé ${B.eur(p.amount)}, c’est noté.`, { reply_markup: { inline_keyboard: [[{ text: '↩️ Annuler', callback_data: `biz:unpaid:${p.id}` }]] } });
    const left = await B.pendingButtons();
    await L.tg('editMessageReplyMarkup', { chat_id: OWNER(), message_id: cb.message.message_id, reply_markup: left });
    return;
  }
  if (act === 'unpaid') {
    await L.sb(`bot_payments?id=eq.${parts[2]}`, { method: 'PATCH', body: JSON.stringify({ status: 'pending', paid_on: null }), headers: { Prefer: 'return=minimal' } });
    await strip();
    return ans('↩️ Remis dans « à recevoir »');
  }
  if (act === 'undo') {
    const table = { p: 'bot_payments', s: 'bot_sessions', n: 'bot_notes' }[parts[2]];
    if (!table || !/^[0-9a-f-]{36}$/.test(parts[3] || '')) return ans();
    await L.sb(`${table}?id=eq.${parts[3]}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    await strip();
    return ans('↩️ Annulé');
  }
  if (act === 'inv' || act === 'invdel') {
    const no = parts[2];
    if (!/^\d{4}-\d{3}$/.test(no || '')) return ans();
    await strip();
    if (act === 'invdel') {
      await L.sb(`bot_invoices?no=eq.${no}&status=eq.draft`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      return ans('🗑 Brouillon supprimé');
    }
    await ans('Je prépare le PDF…');
    const ok = await dispatch({ action: 'invoice', no });
    await send(ok ? `📄 Je fabrique la facture ${no}, elle arrive ici dans une minute.` : '❌ Je n’arrive pas à joindre GitHub. Vérifie le GITHUB_TOKEN dans Cloudflare.');
    return;
  }
  return ans();
}

module.exports = { chat, action, SYSTEM, run, draftInvoice };
