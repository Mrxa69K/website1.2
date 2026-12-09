// Melissa's photo library for the blog, fed from Telegram.
//  - Every photo she sends to the bot is saved (Supabase Storage, bucket "photos", folder blog/)
//    and listed in the table blog_photos. Photos sent together (an album) share a "batch".
//  - The first photo of a batch gets a reply with two buttons: write an article with these photos,
//    or Instagram captions.
//  - Before writing an article from an idea or /ecrire, a picker shows her last 10 photos:
//    she taps the ones she wants (the first one tapped becomes the cover), then ✅.
const L = require('./_lib');

const SB_URL = 'https://amrzoqmnkfnewujbeqdn.supabase.co';
const BUCKET = 'photos';
const OWNER = () => process.env.TELEGRAM_CHAT_ID;

async function storageUpload(path, buf, type) {
  const key = process.env.SUPABASE_SECRET_KEY;
  const attempt = auth => fetch(`${SB_URL}/storage/v1/object/${BUCKET}/${path}`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': type, 'x-upsert': 'false', 'cache-control': 'max-age=31536000', ...(auth ? { Authorization: 'Bearer ' + key } : {}) },
    body: buf,
  });
  let r = await attempt(key.startsWith('eyJ'));
  if (!r.ok && !key.startsWith('eyJ')) r = await attempt(true);
  if (!r.ok) throw new Error(`stockage ${r.status} ${(await r.text()).slice(0, 120)}`);
  return `${SB_URL}/storage/v1/object/public/${BUCKET}/${path}`;
}

async function telegramFile(file_id) {
  const f = await L.tg('getFile', { file_id });
  if (!f.ok) throw new Error('photo introuvable sur Telegram');
  const r = await fetch(`https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${f.result.file_path}`);
  return { buf: Buffer.from(await r.arrayBuffer()), path: f.result.file_path };
}

// a photo (or an image sent as a file) arrives in the chat
async function savePhoto(msg) {
  const doc = msg.document;
  if (doc && doc.file_size > 8e6) {
    await L.tg('sendMessage', { chat_id: OWNER(), text: 'Cette image est trop lourde (plus de 8 Mo). Envoie-la comme photo, pas comme fichier : Telegram la compresse et elle restera nette sur le site.', reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } });
    return;
  }
  const best = msg.photo ? msg.photo[msg.photo.length - 1] : null;
  const file_id = best ? best.file_id : doc.file_id;
  const batch = msg.media_group_id ? String(msg.media_group_id) : `m${msg.message_id}`;
  const note = String(msg.caption || '').trim().slice(0, 800) || null;

  const { buf, path: tpath } = await telegramFile(file_id);
  const ext = (doc && /png$/i.test(doc.mime_type || '')) ? 'png' : (doc && /webp$/i.test(doc.mime_type || '')) ? 'webp' : 'jpg';
  const day = new Date().toISOString().slice(0, 10);
  const name = `blog/${day}-${batch.slice(-8)}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const url = await storageUpload(name, buf, ext === 'jpg' ? 'image/jpeg' : `image/${ext}`);
  await L.sb('blog_photos', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ url, path: name, batch, note, tg_file_id: file_id, width: best ? best.width : null, height: best ? best.height : null }) });
  if (note) await L.sb(`photo_batches?id=eq.${encodeURIComponent(batch)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ note }) }).catch(() => {});

  // only the first photo of a batch answers (the insert is ignored for the next ones)
  const first = await L.sb('photo_batches', { method: 'POST', headers: { Prefer: 'return=representation,resolution=ignore-duplicates' }, body: JSON.stringify({ id: batch, note }) });
  if (!first || !first.length) return;
  await L.tg('sendMessage', {
    chat_id: OWNER(),
    text: `📥 Rangé dans ta photothèque${msg.media_group_id ? ' (toutes les photos de cet envoi)' : ''}.\nTu pourras les choisir pour tes prochains articles. Tu veux en faire quelque chose tout de suite ?`,
    reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true },
    reply_markup: { inline_keyboard: [
      [{ text: '📰 Écrire un article avec ces photos', callback_data: `lib:blog:${batch}` }],
      [{ text: '📸 Légendes Instagram', callback_data: `lib:ig:${batch}` }],
    ] },
  });
}

// buttons under "Rangé dans ta photothèque"
async function libAction(cb, data, dispatch) {
  const [, act, batch] = data.split(':');
  const rows = await L.sb(`blog_photos?batch=eq.${encodeURIComponent(batch)}&select=id,tg_file_id,note&order=created_at.asc`);
  if (!rows.length) { await L.tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Photos introuvables' }); return; }
  const note = (rows.find(r => r.note) || {}).note || '';
  await L.tg('answerCallbackQuery', { callback_query_id: cb.id });
  if (act === 'ig') {
    const ok = await dispatch({ action: 'caption', file_id: rows[0].tg_file_id, note });
    await L.tg('sendMessage', { chat_id: OWNER(), text: ok ? '📸 Je regarde ta photo et je cherche de l’inspiration, tes légendes arrivent dans une à deux minutes…' : '❌ Je n’arrive pas à joindre GitHub.' });
  } else {
    await L.tg('sendMessage', {
      chat_id: OWNER(), parse_mode: 'HTML',
      text: `📰 <b>De quoi parle l’article ?</b>\nRéponds à ce message avec le sujet, et tes notes si tu veux (lieu, date, ce qui s’est passé). J’utiliserai ${rows.length > 1 ? `les ${rows.length} photos` : 'la photo'}${note ? ` et ta note « ${L.esc(note.slice(0, 80))} »` : ''}.\n\nRéf : photos/${L.esc(batch)}`,
      reply_markup: { force_reply: true, input_field_placeholder: 'Sujet de l’article…' },
    });
  }
}

// reply to "De quoi parle l'article ?" -> write with the photos of that batch
async function writeFromBatch(batch, text, go) {
  const rows = await L.sb(`blog_photos?batch=eq.${encodeURIComponent(batch)}&select=id,note&order=created_at.asc`);
  const [rawTitle, ...notes] = text.split(/\n|Mes notes\s*:/i);
  const title = rawTitle.replace(/[.\s]+$/, '');
  const batchNote = (rows.find(r => r.note) || {}).note || '';
  await go({ action: 'write', title: title.trim().slice(0, 160), notes: [batchNote, notes.join(' ').trim()].filter(Boolean).join(' · ').slice(0, 2000), photos: rows.map(r => r.id).slice(0, 10) },
    `✍️ J’écris « ${title.trim().slice(0, 80)} » avec ${rows.length > 1 ? `tes ${rows.length} photos` : 'ta photo'}. Je t’envoie l’aperçu dans quelques minutes.`);
}

/* ---------- picker ---------- */
const PICK_HEAD = '🖼 Choisis les photos pour';
// returns false when the library is empty (the article is then written with automatic photos)
async function showPicker(idea) {
  if (!L.hasDb()) return false;
  let photos;
  try { photos = await L.sb('blog_photos?select=id,url&order=created_at.desc&limit=10'); } catch (e) { return false; }
  if (!photos.length) return false;
  await L.tg('sendMediaGroup', { chat_id: OWNER(), media: photos.map((p, i) => ({ type: 'photo', media: p.url, caption: String(i + 1) })) });
  const lines = [`${PICK_HEAD} « ${L.esc(idea.title)} »`, 'Touche les numéros : la première que tu touches (⭐) sera la couverture. Puis ✅.', L.RULE, `Sujet : ${L.esc(idea.title)}`];
  if (idea.query) lines.push(`Recherche : ${L.esc(idea.query)}`);
  if (idea.category) lines.push(`Catégorie : ${L.esc(idea.category)}`);
  if (idea.notes) lines.push(`Notes : ${L.esc(String(idea.notes).replace(/\n/g, ' '))}`);
  lines.push(L.RULE, 'Réf : picker');
  const nums = photos.map((p, i) => ({ text: String(i + 1), callback_data: `pk:t:${p.id}` }));
  const rows = [];
  for (let i = 0; i < nums.length; i += 5) rows.push(nums.slice(i, i + 5));
  rows.push([{ text: '✅ Écrire avec ces photos', callback_data: 'pk:go' }], [{ text: '🤖 Choisis pour moi', callback_data: 'pk:auto' }]);
  await L.tg('sendMessage', { chat_id: OWNER(), text: lines.join('\n'), parse_mode: 'HTML', reply_markup: { inline_keyboard: rows } });
  return true;
}

function pickerIdea(text) {
  const parts = String(text || '').split(L.RULE);
  if (parts.length < 3) return null;
  const get = k => ((parts[1].match(new RegExp(`^${k} : (.*)$`, 'm')) || [])[1] || '').trim();
  return { title: get('Sujet'), query: get('Recherche'), category: get('Catégorie'), notes: get('Notes') };
}

async function pickerAction(cb, data, dispatch) {
  const kb = (cb.message.reply_markup && cb.message.reply_markup.inline_keyboard) || [];
  const numKey = b => b.text.replace(/^(⭐|✔)\s*/, '');
  if (data.startsWith('pk:t:')) {
    const all = kb.flat().filter(b => b.callback_data.startsWith('pk:t:'));
    const btn = all.find(b => b.callback_data === data);
    if (!btn) { await L.tg('answerCallbackQuery', { callback_query_id: cb.id }); return; }
    const was = /^(⭐|✔)/.test(btn.text), wasCover = btn.text.startsWith('⭐');
    btn.text = was ? numKey(btn) : (all.some(b => b.text.startsWith('⭐')) ? '✔ ' : '⭐ ') + numKey(btn);
    if (wasCover) { const next = all.find(b => b.text.startsWith('✔')); if (next) next.text = '⭐ ' + numKey(next); }
    await L.tg('editMessageReplyMarkup', { chat_id: OWNER(), message_id: cb.message.message_id, reply_markup: { inline_keyboard: kb } });
    await L.tg('answerCallbackQuery', { callback_query_id: cb.id, text: was ? 'Retirée' : (btn.text.startsWith('⭐') ? 'Couverture ⭐' : 'Ajoutée ✔') });
    return;
  }
  const idea = pickerIdea(cb.message.text);
  if (!idea || !idea.title) { await L.tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Choix illisible, relance l’idée' }); return; }
  const chosen = kb.flat().filter(b => b.callback_data.startsWith('pk:t:') && /^(⭐|✔)/.test(b.text))
    .sort((a, b) => (b.text.startsWith('⭐') - a.text.startsWith('⭐')) || (Number(numKey(a)) - Number(numKey(b))))
    .map(b => b.callback_data.slice(5));
  const photos = data === 'pk:go' ? chosen : [];
  await L.tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'C’est parti ✍️' });
  await L.tg('editMessageReplyMarkup', { chat_id: OWNER(), message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } });
  const ok = await dispatch({ action: 'write', title: idea.title, query: idea.query, category: idea.category, notes: idea.notes, photos });
  await L.tg('sendMessage', { chat_id: OWNER(), text: !ok ? '❌ Je n’arrive pas à joindre GitHub.' :
    `✍️ J’écris « ${idea.title} »${photos.length ? ` avec ${photos.length > 1 ? `tes ${photos.length} photos` : 'ta photo'}` : ''}. Je t’envoie l’aperçu dans quelques minutes.` });
}

module.exports = { savePhoto, libAction, writeFromBatch, showPicker, pickerAction };
