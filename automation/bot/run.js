// Blog bot, run by .github/workflows/blog-bot.yml.
// Actions (from Telegram through api/telegram.js, or the Monday schedule):
//   ideas   : 5 article ideas sent to Telegram with buttons
//   write   : write an article (FR/EN/AR) on a branch blog/<id>, build the pages, send a preview link
//   revise  : apply Melissa's comment to the draft, rebuild, send a new preview
//   publish : copy the article to main, rebuild, push, tell Bing (IndexNow), send the live link
//   discard : delete the draft
//   check   : ask Google Search Console whether articles are indexed (daily schedule, or /google)
//   reply   : write a reply draft for a client request (started by api/lead.js), or rewrite it
//   caption : 3 Instagram captions (story, short, engagement) in FR/EN after a web search for trends
//   invoice : prints an invoice drafted on Telegram (bot_invoices) to PDF and sends it
//   ping    : after a deploy, sends the changed pages to IndexNow and the sitemap to Google
//   edit_post: applies a change asked on Telegram to an article already online, then pushes it
//   report  : Monday report (requests, Google results, opportunities, next key date)
//   season  : seasonal campaign kit (daily schedule on the first day, or /campagne)
// Needs secrets: GEMINI_API_KEY (free) or ANTHROPIC_API_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID. GH_TOKEN is the workflow token.
// Optional: GOOGLE_SERVICE_ACCOUNT (the JSON key of a Google Cloud service account added as a user in Search Console),
// SUPABASE_SECRET_KEY (client requests, for reply drafts, the Monday report and campaigns).

const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const SITE_DIR = path.join(ROOT, 'WEBSITE', 'final-version');
const POSTS = path.join(SITE_DIR, 'scripts', 'posts');
const SITE = 'https://www.melissaphotographyparis.fr';
const REPO = process.env.GITHUB_REPOSITORY || 'Mrxa69K/website1.2';
const MODEL = process.env.BLOG_MODEL || 'claude-sonnet-5-5';
const INDEXNOW_KEY = '205d5aff08d577925f86d50f7aad5062';

const sh = (cmd, opts = {}) => execSync(cmd, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', ...opts }).trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const escH = s => String(s || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);

/* ---------- Telegram ---------- */
async function tg(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, ...body }),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) console.error('telegram', method, j.description);
  return j;
}
const say = (text, extra = {}) => tg('sendMessage', { text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });

/* ---------- AI writer: Google Gemini (free tier) or Anthropic Claude ---------- */
// Gemini is used when GEMINI_API_KEY is set (free key from aistudio.google.com),
// otherwise Claude with ANTHROPIC_API_KEY. Set BLOG_PROVIDER=anthropic to force Claude.
const USE_GEMINI = !!process.env.GEMINI_API_KEY && process.env.BLOG_PROVIDER !== 'anthropic';
const GEMINI_MODELS = (process.env.GEMINI_MODEL || 'gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite').split(',').map(x => x.trim()).filter(Boolean);

function parseJson(text) {
  const iObj = text.indexOf('{'), iArr = text.indexOf('[');
  const a = iObj >= 0 && (iArr < 0 || iObj < iArr) ? iObj : iArr;
  const b = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  if (a < 0 || b < a) throw new Error('the AI did not return JSON');
  return JSON.parse(text.slice(a, b + 1));
}

async function gemini(system, user, maxTokens, images = []) {
  // free models are sometimes busy: try each model, with one short retry, until one answers
  let last = '';
  for (const model of GEMINI_MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      let r;
      try {
        r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        signal: AbortSignal.timeout(180000),   // a model stuck for 3 minutes: give up and try the next one
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [...images.map(i => ({ inline_data: { mime_type: i.mime, data: i.data } })), { text: user }] }],
          generationConfig: { maxOutputTokens: Math.max(maxTokens, 8192), responseMimeType: 'application/json', temperature: 0.7 },
        }),
        });
      } catch (e) {
        // timeout or network error: retry once, then the next model
        last = `${model}: ${e.name === 'TimeoutError' ? 'no answer after 3 min' : e.message}`;
        console.error(last);
        continue;
      }
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        const c = (j.candidates || [])[0];
        const text = ((c && c.content && c.content.parts) || []).map(p => p.text || '').join('');
        if (text) {
          // the free models sometimes return broken JSON (an unescaped quote): ask again rather than crash
          try { const out = parseJson(text); console.log('written by', model); return out; }
          catch (e) { last = `${model}: invalid JSON (${e.message.slice(0, 60)})`; console.error(last); continue; }
        }
        last = `${model}: empty answer (${(c && c.finishReason) || 'no candidate'})`;
        break;
      }
      last = `${model}: ${(j.error && j.error.message) || r.status}`;
      if (r.status === 503 || r.status === 429) { await sleep(20000); continue; }
      break; // 404 or other: next model
    }
  }
  throw new Error('Gemini: ' + last.slice(0, 160));
}

async function claude(system, user, maxTokens = 16000, images = []) {
  if (USE_GEMINI) return gemini(system, user, maxTokens, images);
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, system, messages: [{ role: 'user', content: [...images.map(i => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: i.data } })), { type: 'text', text: user }] }] }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error('Claude: ' + ((j.error && j.error.message) || r.status));
  return parseJson((j.content || []).filter(b => b.type === 'text').map(b => b.text).join(''));
}

/* ---------- site knowledge ---------- */
const FACTS = `Melissa Photography Paris (melissaphotographyparis.fr) : Melissa est photographe à Paris et dans tout l'ouest parisien (Hauts-de-Seine, de Boulogne à Versailles). Elle photographie les demandes en mariage, les mariages (dont les mariages religieux et orientaux, en tant que photographe femme), les séances couple et portrait, les concerts et événements, et le sport (jiu-jitsu brésilien). Elle parle français, anglais et arabe. Photo, avec vidéo montée en option pour certains mariages ; prix doux.
Lieux préférés pour les demandes : pont de Bir-Hakeim, allée des Cygnes, avenue de Camoëns, square du Vert-Galant, Palais-Royal. Elle évite le Trocadéro pour les demandes (trop de monde), sans parler d'incident.
Concerts déjà photographiés : Fever 333 et Owen au Lollapalooza Paris 2023, Celia Maqam, Kader Tarhanine, Chemsou Freeklane, Kamel Aziz (octobre 2026), Kader Japonais au Zénith de Paris et Numidia Lezoul (novembre 2026), l'hommage de Jamel Reffes à Ahmed Zergui au 360 Music Factory avec Cultur'all Massalia (novembre 2026). Toujours sans flash.
Tarifs : demande express 30 min 150 € (10 photos) ou 200 € (20+ photos et la vidéo Reel offerte), livrées en 24 h ; demande 1 h dès 290 € (20+ photos, livrées en 24 h) ; demande + décoration dès 690 € ; portrait dès 150 € ; séance couple dès 250 € (1 h 30, 25+ photos) ; séance famille ou entre amis 145 € pour 3 ou 4 personnes puis 30 € par personne en plus (1 h, 25+ photos ; à deux, c'est la séance couple), vidéo (film souvenir filmé au DJI Pocket pendant les photos, musique libre de droits, rushs bruts non inclus : +50 €) en option : demande en mariage +30 € (Reel vertical de 15 à 30 s, livré sous une semaine), mariage à la mairie +120 € (film de 1 à 2 min + 1 Reel), demi-journée +200 € (film de 3 min + 1 Reel), journée complète +300 € (film de 4 à 5 min + 2 Reels), films de mariage livrés sous 2 à 3 semaines ; toute nouvelle demande de retouche des photos ou du montage après la livraison est facturée en supplément, sur devis ; mariage à la mairie dès 250 € pour 2 h (jusqu'à 400 € selon la durée) ; demi-journée 500 € ; journée complète 750 € ; concert ou événement dès 300 € (2 h, 60+ photos) ; sport dès 100 €. Galerie privée en ligne.
Avis : 5,0 sur Airbnb (12 avis) et 5,0 sur Google.
Bon cadeau : toutes les séances peuvent être offertes (couple, portrait, demande en mariage, mariage, concert, sport) ou un montant libre ; bon personnalisé en PDF avec le prénom, un message et un code, valable 12 mois, paiement par PayPal, réponse sous 24 h. Page : /fr/offrir-une-seance-photo-paris/ (anglais : /gift-photo-session-paris/).
Pour les mariages, dire « mariage religieux ou oriental » plutôt que « mariage musulman ». Ne jamais écrire que Melissa est basée à Boulogne.`;

const RULES = `Règles strictes :
1. N'invente aucun fait : pas de chiffres, de noms de clients, d'anecdotes, de récompenses ou d'expériences qui ne sont pas dans ce message ou dans les notes de Melissa. Les faits généraux et vérifiables sur des lieux publics sont permis s'ils sont exacts ; dans le doute, reste général. Si une autorisation peut être nécessaire pour photographier un lieu, dis-le.
2. N'utilise JAMAIS de tiret cadratin ni de tiret demi-cadratin. Pour une fourchette, écris « de 3 à 4 h ».
3. Ton : chaleureux, honnête, première personne (Melissa), vouvoiement en français. Phrases simples, pas de jargon marketing.
4. SEO : le titre fait au maximum 60 caractères, reprend le sujet proposé et contient l'idée de la recherche visée. Chaque titre est entièrement écrit dans la langue de sa version : si la recherche visée est en anglais, le titre français utilise son équivalent français (« demande en mariage surprise », pas « surprise proposal »), et inversement. Jamais de mots anglais dans le titre français. « desc » fait moins de 155 caractères. « short » est une phrase d'accroche.
5. Longueur : 700 à 1000 mots en français ; mêmes contenus en anglais et en arabe (arabe standard simple).
6. Structure : 4 à 7 sections, titres numérotés « 1. ... ». Une section peut avoir "p" (paragraphes), "list" (puces) et "after" (paragraphes après la liste). Pour un guide de lieux, une section peut avoir "kicker" (conseil pratique court) et "place": {"addr": "adresse exacte", "q": "requête Google Maps"} seulement si tu es sûr de l'adresse.`;

const SCHEMA = `Réponds uniquement avec un objet JSON valide, sans texte autour :
{"slug":{"fr":"...","en":"...","ar":"(identique à en)"},
 "service":"proposal|wedding|couple|concert|oriental|west|gift|group|sport",
 "fr":{"title":"...","short":"...","desc":"...","coverAlt":"description de la photo de couverture si pertinente","intro":["..."],
       "sections":[{"h2":"1. ...","p":["..."],"list":["(optionnel)"],"after":["(optionnel)"]}],
       "tips":["3 à 5 conseils courts"],
       "cta":{"title":"...","text":"...","btn":"...","more":"..."}},
 "en":{ même structure, entièrement en anglais },
 "ar":{ même structure, entièrement rédigée en arabe : jamais en anglais ni en français }}
Slugs : minuscules, mots séparés par des tirets simples, sans accents, 3 à 7 mots.`;

const CATEGORIES = ['places', 'prices', 'weddings', 'stories', 'live'];
const SESSION_FOR = { sport: 's-sport', proposal: 's-prop', wedding: 's-wed', couple: 's-couple', concert: 's-event', oriental: 's-wed', west: 's-wed-hall', gift: 's-couple', group: 's-group-4' };
const PHOTO_CAT_FOR = { sport: 'sport', proposal: 'proposal', wedding: 'wedding', couple: 'portrait', concert: 'event', oriental: 'wedding', west: 'wedding', gift: 'portrait', group: 'portrait' };

function existingPosts() {
  return fs.readdirSync(POSTS).filter(f => f.endsWith('.json')).map(f => ({ file: f, ...JSON.parse(fs.readFileSync(path.join(POSTS, f), 'utf8')) }));
}

function clean(v) {
  if (typeof v === 'string') return v.replace(/\s*[—–]\s*/g, ', ').replace(/,\s*,/g, ',');
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = clean(v[k]); return o; }
  return v;
}

async function pickCover(service, used) {
  // sport: her own competition photos in images/sport (the photo library has none)
  if (service === 'sport') {
    const sp = fs.readdirSync(path.join(SITE_DIR, 'images', 'sport')).filter(f => /\.webp$/.test(f) && f !== 'slider.webp').map(f => '/images/sport/' + f).filter(f => !used.has(f));
    if (sp.length) return { cover: sp[Math.floor(Math.random() * sp.length)], alt: '' };
  }
  try {
    const cfg = fs.readFileSync(path.join(SITE_DIR, 'js', 'supabase-config.js'), 'utf8');
    const url = cfg.match(/url:\s*'([^']+)'/)[1], key = cfg.match(/anonKey:\s*'([^']+)'/)[1];
    const r = await fetch(`${url}/rest/v1/photos?select=image_url,alt_text,category&category=eq.${PHOTO_CAT_FOR[service] || 'proposal'}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    const rows = (await r.json()).filter(x => x.image_url && !used.has(x.image_url));
    if (rows.length) { const x = rows[Math.floor(Math.random() * rows.length)]; return { cover: x.image_url, alt: x.alt_text || '' }; }
  } catch (e) { console.error('cover', e.message); }
  const blog = fs.readdirSync(path.join(SITE_DIR, 'images', 'blog')).map(f => '/images/blog/' + f).filter(f => !used.has(f));
  return { cover: blog[0] || '/images/blog/bir-hakeim-night.webp', alt: '' };
}

function validate(a) {
  for (const l of ['fr', 'en', 'ar']) {
    const t = a[l];
    if (!t || !t.title || !t.desc || !Array.isArray(t.sections) || !t.sections.length) throw new Error('article incomplet en ' + l);
    if (t.desc.length > 158) t.desc = t.desc.slice(0, 155).replace(/\s+\S*$/, '') + '…';
  }
  if (!a.slug || !a.slug.fr || !a.slug.en) throw new Error('slugs manquants');
}

// The model sometimes copies the English text into "ar". Check that the Arabic version is really
// in Arabic; if not, ask for a dedicated translation of the French version.
const isArabic = t => {
  const s = JSON.stringify(t || {});
  return !!(t && t.title) && (s.match(/[\u0600-\u06FF]/g) || []).length > (s.match(/[A-Za-z]/g) || []).length;
};
async function ensureArabic(a) {
  if (isArabic(a.ar)) return;
  console.log('Arabic version missing or in another language: translating');
  const out = clean(await claude(
    `Tu traduis un article du blog de Melissa Photography Paris en arabe standard moderne, naturel et chaleureux, en t'adressant aux lecteurs au pluriel (أنتم). Garde exactement la même structure JSON que l'entrée (title, short, desc, coverAlt, intro, sections avec h2, p, list, after, table, puis tips et cta) et le même sens, sans rien ajouter. Garde les prix en € et le nom « Melissa Photography Paris » en lettres latines ; pour les lieux, écris le nom en arabe avec le nom français entre parenthèses si utile. Titre de 60 caractères maximum, desc de moins de 155 caractères. Pas de tiret cadratin ni demi-cadratin. Réponds uniquement avec le JSON de la version arabe.`,
    JSON.stringify(a.fr)));
  const ar = out && out.ar && out.ar.title ? out.ar : out;
  if (!isArabic(ar)) throw new Error('la version arabe n’a pas pu être écrite, réessaie');
  a.ar = ar;
}

/* ---------- git helpers ---------- */
function gitSetup() {
  sh('git config user.name "melissa-blog-bot"');
  sh('git config user.email "actions@github.com"');
  sh('git fetch origin --prune');
}
const build = () => sh('node scripts/build-shop-pages.js', { cwd: SITE_DIR });
// '' when the draft branch is gone (already published or discarded)
const draftFile = id => {
  try { return sh(`git diff --name-only origin/main...origin/blog/${id} -- WEBSITE/final-version/scripts/posts`).split('\n').filter(Boolean)[0] || ''; }
  catch (e) { return ''; }
};

async function previewUrl(sha) {
  for (let i = 0; i < 36; i++) {
    try {
      const st = JSON.parse(sh(`gh api repos/${REPO}/commits/${sha}/statuses`));
      const v = st.find(s => /vercel/i.test(s.context || '') && s.state === 'success');
      if (v) {
        // the status links to the Vercel dashboard; the real preview address is on the GitHub deployment
        const deps = JSON.parse(sh(`gh api "repos/${REPO}/deployments?sha=${sha}"`));
        for (const d of deps) {
          const ds = JSON.parse(sh(`gh api repos/${REPO}/deployments/${d.id}/statuses`));
          const ok = ds.find(x => x.state === 'success' && /\.vercel\.app/.test(x.environment_url || ''));
          if (ok) return ok.environment_url.replace(/\/$/, '');
        }
        if (/\.vercel\.app/.test(v.target_url || '')) return v.target_url.replace(/\/$/, '');
      }
      if (st.find(s => /vercel/i.test(s.context || '') && (s.state === 'failure' || s.state === 'error'))) return '';
    } catch (e) { /* not yet */ }
    await sleep(10000);
  }
  return '';
}

async function sendDraft(id, post, sha, isRevision) {
  const t = post.fr;
  const url = await previewUrl(sha);
  const heads = (t.sections || []).map(s => '• ' + escH(String(s.h2).replace(/^\d+\.\s*/, ''))).join('\n');
  const text = [
    isRevision ? '✏️ <b>Brouillon corrigé</b>' : '📝 <b>Brouillon prêt</b>',
    '',
    `<b>${escH(t.title)}</b>`,
    escH(t.short || ''),
    '',
    escH((t.intro || [])[0] || '').slice(0, 600),
    '',
    '<b>Au sommaire</b>',
    heads,
    '',
    url ? `👀 Aperçu : ${url}/fr/blog/${post.slug.fr}/` : '👀 L’aperçu Vercel arrive (regarde la pull request sur GitHub).',
    '',
    'Pour corriger, <b>réponds à ce message</b> avec ce que tu veux changer.',
    `Réf : blog/${id}`,
  ].join('\n');
  await say(text, { reply_markup: { inline_keyboard: [[{ text: '✅ Publier', callback_data: 'pub:' + id }, { text: '🗑 Abandonner', callback_data: 'drop:' + id }]] } });
}

/* ---------- actions ---------- */
async function ideas() {
  const posts = existingPosts().map(p => '- ' + p.fr.title).join('\n');
  let queries = '';
  try { queries = fs.readFileSync(path.join(__dirname, 'queries.txt'), 'utf8'); } catch (e) { /* none */ }
  const list = await claude(
    `Tu proposes des idées d'articles de blog pour Melissa Photography Paris. ${FACTS}\nRéponds uniquement avec un tableau JSON de 5 objets : [{"title":"titre en français, 60 caractères max","query":"recherche Google visée","category":"${CATEGORIES.join('|')}"}]. Pas de tiret cadratin ni demi-cadratin.`,
    `Articles déjà publiés (ne pas refaire le même sujet) :\n${posts}\n\nRecherches Google où le site apparaît déjà ou qui intéressent Melissa :\n${queries}\n\nPropose 5 idées variées (lieux, conseils, mariages, concerts, saisons), utiles pour de vrais clients et qui peuvent se classer sur Google. Pense à la saison actuelle (${today()}).`,
    2000);
  const lines = ['💡 <b>5 idées d’articles</b>', 'Touche ✅ sous celles que tu veux, j’écris et je t’envoie un aperçu.', ''];
  list.slice(0, 5).forEach((x, i) => {
    lines.push(`${i + 1}. ${escH(clean(x.title))}`);
    lines.push(`   🔎 ${escH(x.query)} · 📂 ${CATEGORIES.includes(x.category) ? x.category : 'places'}`);
  });
  await say(lines.join('\n'), { reply_markup: { inline_keyboard: [
    [1, 2, 3].map(n => ({ text: `✅ ${n}`, callback_data: `pick:${n}` })),
    [4, 5].map(n => ({ text: `✅ ${n}`, callback_data: `pick:${n}` })),
    [{ text: '🔄 Autres idées', callback_data: 'more' }],
  ] } });
}

/* ---------- Melissa's own photos (Telegram photo library) ---------- */
// photos she chose, in her order (the first is the cover), with what the AI needs to see them
async function chosenPhotos(ids) {
  if (!ids || !ids.length || !L.hasDb()) return [];
  const rows = await L.sb(`blog_photos?id=in.(${ids.join(',')})&select=id,url,note`);
  const ordered = ids.map(id => rows.find(r => r.id === id)).filter(Boolean).slice(0, 10);
  for (const r of ordered) {
    const res = await fetch(r.url);
    r.data = Buffer.from(await res.arrayBuffer()).toString('base64');
    r.mime = /\.png$/i.test(r.url) ? 'image/png' : /\.webp$/i.test(r.url) ? 'image/webp' : 'image/jpeg';
  }
  return ordered;
}

const PHOTO_PROMPT = n => `\n\nMelissa a choisi ${n} photo${n > 1 ? 's' : ''} pour cet article (jointe${n > 1 ? 's' : ''}, dans l'ordre ; la première est la couverture). Appuie-toi sur ce qu'elles montrent vraiment pour écrire. N'invente aucun nom de personne ni de lieu qui ne soit pas dans les notes. Ajoute au JSON une clé racine "photos" : un tableau dans le même ordre, avec pour chaque photo {"alt":{"fr":"...","en":"...","ar":"..."},"caption":{"fr":"...","en":"...","ar":"..."},"section":n} ; alt = description précise de la photo (une phrase), caption = légende courte et chaleureuse (quelques mots), section = numéro de la section (1 = la première) que la photo illustre le mieux, 0 pour la couverture.`;

// cover + one photo per section where it fits best; the rest goes in a small gallery at the end
function placePhotos(post, photos, meta) {
  meta = Array.isArray(meta) ? meta : [];
  const L3 = ['fr', 'en', 'ar'];
  const m = i => meta[i] || {};
  const txt = (o, l, fb) => (o && o[l]) || (o && o.fr) || fb;
  post.cover = photos[0].url;
  for (const l of L3) post[l].coverAlt = txt(m(0).alt, l, post[l].coverAlt || post[l].title);
  const n = (post.fr.sections || []).length;
  const taken = new Set();
  const extra = [];
  photos.slice(1).forEach((ph, k) => {
    const i = k + 1;
    let s = Number(m(i).section) - 1;
    if (!(s >= 0 && s < n) || taken.has(s)) s = [...Array(n).keys()].find(x => !taken.has(x) && !(post.fr.sections[x] || {}).photo);
    if (s === undefined || s < 0) { extra.push(i); return; }
    taken.add(s);
    for (const l of L3) if (post[l].sections && post[l].sections[s]) post[l].sections[s].photo = [ph.url, txt(m(i).alt, l, post[l].title), txt(m(i).caption, l, '')];
  });
  if (extra.length) for (const l of L3) post[l].gallery = extra.map(i => [photos[i].url, txt(m(i).alt, l, post[l].title), txt(m(i).caption, l, '')]);
}

// a correction must never lose the photos: they are taken out before the AI rewrites, then put back
function takePhotos(t) {
  const saved = { sections: (t.sections || []).map(x => x.photo || null), gallery: t.gallery || null, coverAlt: t.coverAlt };
  const bare = { ...t, sections: (t.sections || []).map(({ photo, ...x }) => x) };
  delete bare.gallery;
  return { bare, saved };
}
function putPhotos(t, saved) {
  (t.sections || []).forEach((x, i) => { if (saved.sections[i] && !x.photo) x.photo = saved.sections[i]; });
  const lost = saved.sections.slice((t.sections || []).length).filter(Boolean);
  const gallery = [...(saved.gallery || []), ...lost];
  if (gallery.length) t.gallery = gallery;
  if (saved.coverAlt && !t.coverAlt) t.coverAlt = saved.coverAlt;
}

async function write({ title, query, category, notes, photos: photoIds }) {
  gitSetup();
  const posts = existingPosts();
  const id = Math.random().toString(36).slice(2, 8);
  const user = [
    `Sujet : ${title}`,
    `Recherche Google visée : ${query || '(choisis la plus naturelle)'}`,
    `Catégorie : ${category || '(choisis)'}`,
    `Notes de Melissa : ${notes || '(aucune : reste général et honnête, sans inventer d’expérience vécue)'}`,
    '',
    'Articles déjà publiés (tu peux citer leur sujet, sans copier) :',
    posts.map(p => `- ${p.fr.title}`).join('\n'),
  ].join('\n');
  const photos = await chosenPhotos(photoIds);
  const notesOf = photos.map((p, i) => (p.note ? `Note de Melissa sur la photo ${i + 1} : ${p.note}` : '')).filter(Boolean).join('\n');
  const a = clean(await claude(`Tu es la plume du blog de Melissa Photography Paris. ${FACTS}\n\n${RULES}\n\n${SCHEMA}${photos.length ? PHOTO_PROMPT(photos.length) : ''}`,
    user + (notesOf ? '\n\n' + notesOf : ''), 16000, photos.map(p => ({ mime: p.mime, data: p.data }))));
  await ensureArabic(a);
  validate(a);
  const taken = new Set(posts.flatMap(p => Object.values(p.slug || {})));
  for (const l of ['fr', 'en']) { let s = a.slug[l], n = 2; while (taken.has(s)) s = `${a.slug[l]}-${n++}`; a.slug[l] = s; }
  a.slug.ar = a.slug.en;
  const service = SESSION_FOR[a.service] ? a.service : 'proposal';
  const used = new Set(posts.map(p => p.cover));
  const { cover, alt } = await pickCover(service, used);
  const post = {
    key: a.slug.en, date: today(), updated: today(),
    category: CATEGORIES.includes(category) ? category : (CATEGORIES.includes(a.category) ? a.category : 'places'),
    service, session: SESSION_FOR[service], cover,
    slug: a.slug, fr: a.fr, en: a.en, ar: a.ar,
  };
  if (alt && !post.en.coverAlt) post.en.coverAlt = alt;
  if (photos.length) {
    placePhotos(post, photos, a.photos);
    try { for (const ph of photos) await L.sb(`blog_photos?id=eq.${ph.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ used_in: [post.key] }) }); } catch (e) { console.error('photos used', e.message); }
  }
  sh(`git checkout -B blog/${id} origin/main`);
  const file = path.join(POSTS, `${today()}-${a.slug.en.slice(0, 50)}.json`);
  fs.writeFileSync(file, JSON.stringify(post, null, 2) + '\n');
  build();
  sh('git add -A WEBSITE/final-version');
  sh(`git commit -q -m "Draft article: ${post.fr.title.replace(/"/g, "'")}"`);
  sh(`git push -q origin blog/${id}`);
  const sha = sh('git rev-parse HEAD');
  try { sh(`gh pr create --head blog/${id} --base main --title "Brouillon : ${post.fr.title.replace(/"/g, "'")}" --body "Écrit par le bot. Corriger ou publier depuis Telegram."`); } catch (e) { console.error('pr', e.message); }
  await sendDraft(id, post, sha, false);
}

async function revise({ id, comment }) {
  gitSetup();
  const rel = draftFile(id);
  if (!rel) { await say('ℹ️ Ce brouillon est déjà publié ou abandonné, je ne peux plus le corriger d’ici.'); return; }
  sh(`git checkout -B blog/${id} origin/blog/${id}`);
  const file = path.join(ROOT, rel);
  const post = JSON.parse(fs.readFileSync(file, 'utf8'));
  const kept = {}, current = {};
  for (const l of ['fr', 'en', 'ar']) { const { bare, saved } = takePhotos(post[l]); current[l] = bare; kept[l] = saved; }
  const fixed = clean(await claude(
    `Tu es la plume du blog de Melissa Photography Paris. ${FACTS}\n\n${RULES}\nTu reçois un article (JSON avec fr, en, ar) et une correction demandée par Melissa. Applique la correction dans les trois langues, garde tout le reste, et réponds uniquement avec le JSON complet {"fr":{...},"en":{...},"ar":{...}} dans la même structure.`,
    `Correction de Melissa : ${comment}\n\nArticle actuel :\n${JSON.stringify(current)}`));
  for (const l of ['fr', 'en', 'ar']) if (fixed[l] && fixed[l].title) post[l] = fixed[l];
  await ensureArabic(post);
  validate({ ...post });
  for (const l of ['fr', 'en', 'ar']) putPhotos(post[l], kept[l]);
  post.updated = today();
  fs.writeFileSync(file, JSON.stringify(post, null, 2) + '\n');
  build();
  sh('git add -A WEBSITE/final-version');
  sh(`git commit -q -m "Draft revised: ${comment.slice(0, 60).replace(/"/g, "'")}"`);
  sh(`git push -q origin blog/${id}`);
  await sendDraft(id, post, sh('git rev-parse HEAD'), true);
}

// a change asked on Telegram for an article already online ("change le titre de ..."):
// the AI applies it in the three languages, the site is rebuilt and pushed, Bing and Google are told
function findPost(ref) {
  const n = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
  const slug = (String(ref || '').match(/blog\/([^/?#\s]+)/) || [])[1] || String(ref || '').trim();
  const posts = existingPosts();
  return posts.find(p => p.slug && Object.values(p.slug).includes(slug))
    || posts.find(p => ['fr', 'en', 'ar'].some(l => p[l] && n(p[l].title) === n(ref)))
    || posts.find(p => ['fr', 'en', 'ar'].some(l => p[l] && n(ref).length > 6 && (n(p[l].title).includes(n(ref)) || n(ref).includes(n(p[l].title)))));
}

async function editPost({ ref, comment }) {
  gitSetup();
  sh('git checkout -B main origin/main');
  const found = findPost(ref);
  if (!found) { await say(`🤔 Je ne trouve pas l’article « ${escH(String(ref).slice(0, 120))} ». Envoie-moi son lien.`); return; }
  const file = path.join(POSTS, found.file);
  const post = JSON.parse(fs.readFileSync(file, 'utf8'));
  const kept = {}, current = {};
  for (const l of ['fr', 'en', 'ar']) { const { bare, saved } = takePhotos(post[l]); current[l] = bare; kept[l] = saved; }
  const fixed = clean(await claude(
    `Tu es la plume du blog de Melissa Photography Paris. ${FACTS}\n\n${RULES}\nTu reçois un article déjà en ligne (JSON avec fr, en, ar) et une modification demandée par Melissa. Applique exactement la modification (si elle donne un texte précis, reprends-le tel quel dans sa langue et traduis-le fidèlement dans les deux autres), garde tout le reste à l'identique, et réponds uniquement avec le JSON complet {"fr":{...},"en":{...},"ar":{...}} dans la même structure. Les règles de longueur du titre ne s'appliquent pas si Melissa impose son titre.`,
    `Modification de Melissa : ${comment}\n\nArticle actuel :\n${JSON.stringify(current)}`));
  for (const l of ['fr', 'en', 'ar']) if (fixed[l] && fixed[l].title) post[l] = fixed[l];
  await ensureArabic(post);
  for (const l of ['fr', 'en', 'ar']) putPhotos(post[l], kept[l]);
  post.updated = today();
  fs.writeFileSync(file, JSON.stringify(post, null, 2) + '\n');
  build();
  sh('git add -A WEBSITE/final-version');
  if (!sh('git status --porcelain')) { await say('ℹ️ Rien n’a changé dans l’article.'); return; }
  sh(`git commit -q -m "Edit article from Telegram: ${comment.slice(0, 60).replace(/"/g, "'")}"`);
  sh('git push -q origin main');
  const urls = ['fr', 'en', 'ar'].map(l => postUrl(post, l));
  await say(`✍️ <b>Modifié !</b> En ligne dans 1 à 2 minutes.\nFR : ${escH(post.fr.title)}\nEN : ${escH(post.en.title)}\n\n${urls[0]}`);
  await sleep(120000);
  try { await indexNow(urls.concat([`${SITE}/blog/`, `${SITE}/fr/blog/`, `${SITE}/ar/blog/`])); } catch (e) { console.error('indexnow', e.message); }
  try { await submitSitemap(); } catch (e) { console.error('sitemap', e.message); }
}

async function publish({ id }) {
  gitSetup();
  const rel = draftFile(id);
  if (!rel) { await say('ℹ️ Ce brouillon est déjà publié ou abandonné.'); return; }
  const content = sh(`git show origin/blog/${id}:${rel}`);
  sh('git checkout -B main origin/main');
  const post = JSON.parse(content);
  post.date = today(); post.updated = today();
  fs.writeFileSync(path.join(ROOT, rel), JSON.stringify(post, null, 2) + '\n');
  build();
  sh('git add -A WEBSITE/final-version');
  sh(`git commit -q -m "Publish article: ${post.fr.title.replace(/"/g, "'")}"`);
  sh('git push -q origin main');
  try { sh('git push -q origin main:new-shop'); } catch (e) { /* optional mirror */ }
  try { sh(`gh pr close blog/${id} --delete-branch`); } catch (e) { try { sh(`git push -q origin --delete blog/${id}`); } catch (e2) { /* gone */ } }
  const urls = ['fr', 'en', 'ar'].map(l => `${SITE}${l === 'en' ? '' : '/' + l}/blog/${post.slug[l]}/`).concat([`${SITE}/blog/`, `${SITE}/fr/blog/`, `${SITE}/ar/blog/`]);
  await sleep(120000); // let Vercel publish
  try { await indexNow(urls); } catch (e) { console.error('indexnow', e.message); }
  let google = false;
  try { google = await submitSitemap(); } catch (e) { console.error('sitemap', e.message); }
  await say(`✅ <b>Publié !</b>\n${escH(post.fr.title)}\n\n${urls[0]}\n\n` + (google
    ? 'Bing est prévenu et Google a reçu le plan du site. Je te dis dans 3 jours si Google l’a indexé.'
    : 'Bing est prévenu. Pour Google : Search Console, Inspection de l’URL, puis « Demander l’indexation ».'));
}

async function discard({ id }) {
  gitSetup();
  try { sh(`gh pr close blog/${id} --delete-branch`); } catch (e) { try { sh(`git push -q origin --delete blog/${id}`); } catch (e2) { /* gone */ } }
}

/* ---------- Google Search Console (optional) ---------- */
async function googleToken() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT;
  if (!raw) return null;
  let sa;
  try { sa = JSON.parse(raw); } catch (e) { throw new Error('Google : la clé GOOGLE_SERVICE_ACCOUNT n’est pas un JSON valide'); }
  const now = Math.floor(Date.now() / 1000);
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/webmasters',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  });
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + sig }),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) throw new Error('Google : ' + (j.error_description || j.error || r.status));
  return j.access_token;
}

async function gsc(token, url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  const text = await r.text();
  if (!r.ok) throw new Error(`Search Console ${r.status} : ${text.slice(0, 160)}`);
  return text ? JSON.parse(text) : {};
}

// the Search Console property the service account can use (domain property first)
async function gscSite(token) {
  const j = await gsc(token, 'https://www.googleapis.com/webmasters/v3/sites');
  const sites = (j.siteEntry || []).filter(x => /melissaphotographyparis\.fr/.test(x.siteUrl) && x.permissionLevel !== 'siteUnverifiedUser');
  const pick = sites.find(x => x.siteUrl.startsWith('sc-domain:')) || sites.find(x => x.siteUrl.startsWith('https://www.')) || sites[0];
  if (!pick) throw new Error('Search Console : le compte de service n’a pas encore accès au site (ajoute-le dans Paramètres, Utilisateurs et autorisations)');
  return pick.siteUrl;
}

// Bing, Yandex, Seznam... (IndexNow): one request for up to 10 000 URLs
async function indexNow(urls) {
  if (!urls.length) return false;
  const r = await fetch('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: 'www.melissaphotographyparis.fr', key: INDEXNOW_KEY, keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`, urlList: urls.slice(0, 10000) }) });
  console.log('indexnow', r.status, urls.length, 'urls');
  return r.status === 200 || r.status === 202;
}

// after every deploy of the site (workflow "Index on deploy"): the changed pages go to IndexNow and
// Google gets the sitemap again. A message only when a blog article is among them.
async function ping({ urls = [] }) {
  const list = [...new Set(urls.filter(u => typeof u === 'string' && u.startsWith(SITE)))];
  if (!list.length) return;
  let bing = false, google = false;
  try { bing = await indexNow(list); } catch (e) { console.error('indexnow', e.message); }
  try { google = await submitSitemap(); } catch (e) { console.error('sitemap', e.message); }
  const posts = list.filter(u => /\/blog\/[^/]+\/$/.test(u));
  if (posts.length) await say(`🔔 <b>Site mis à jour</b> : ${list.length} page${list.length > 1 ? 's' : ''} ${bing ? 'envoyée' + (list.length > 1 ? 's' : '') + ' à Bing' : ''}${bing && google ? ' et ' : ''}${google ? 'plan du site renvoyé à Google' : ''}.\n` + posts.slice(0, 6).map(u => '• ' + escH(u.replace(SITE, ''))).join('\n') + '\nChaque lundi, je te fais le bilan Google de tous tes articles.', { disable_notification: true });
}

async function submitSitemap() {
  const token = await googleToken();
  if (!token) return false;
  const site = await gscSite(token);
  await gsc(token, `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/sitemaps/${encodeURIComponent(SITE + '/sitemap.xml')}`, { method: 'PUT' });
  return true;
}

async function inspect(token, site, url) {
  const j = await gsc(token, 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
    method: 'POST', body: JSON.stringify({ inspectionUrl: url, siteUrl: site, languageCode: 'fr-FR' }),
  });
  const r = (j.inspectionResult && j.inspectionResult.indexStatusResult) || {};
  return { indexed: r.verdict === 'PASS', state: r.coverageState || '' };
}

const postUrl = (post, l) => `${SITE}${l === 'en' ? '' : '/' + l}/blog/${post.slug[l]}/`;
const daysSince = d => Math.floor((Date.now() - new Date(d + 'T00:00:00Z').getTime()) / 86400000);

// all: every article from the last 30 days (/google). Otherwise (daily): articles published 3, 7 or 14 days ago;
// after day 3 Melissa only hears about the ones that are still missing.
async function check({ all, sweep }) {
  const token = await googleToken();
  if (!token) { if (all) await say('ℹ️ La vérification Google n’est pas encore configurée (il manque le secret GOOGLE_SERVICE_ACCOUNT dans GitHub).'); return; }
  const site = await gscSite(token);
  // sweep (every Monday): every article, only the ones Google has not indexed yet are shown
  const posts = existingPosts().filter(p => p.date && p.slug && (sweep ? daysSince(p.date) >= 3 : all ? daysSince(p.date) <= 30 : [3, 7, 14].includes(daysSince(p.date))))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!posts.length) { if (all) await say('ℹ️ Aucun article publié ces 30 derniers jours.'); return; }
  const blocks = [];
  let ok = 0;
  for (const post of posts) {
    const res = {};
    for (const l of ['fr', 'en', 'ar']) res[l] = await inspect(token, site, postUrl(post, l));
    const done = Object.values(res).every(x => x.indexed);
    if (done) ok++;
    if (sweep && done) continue;
    if (!all && !sweep && daysSince(post.date) > 3 && done) continue;
    const line = ['fr', 'en', 'ar'].map(l => `${l.toUpperCase()} ${res[l].indexed ? '✅' : '⏳'}`).join(' · ');
    const missing = ['fr', 'en', 'ar'].filter(l => !res[l].indexed);
    const links = missing.map(l => `<a href="https://search.google.com/search-console/inspect?resource_id=${encodeURIComponent(site)}&id=${encodeURIComponent(postUrl(post, l))}">demander pour ${l.toUpperCase()}</a>`).join(' · ');
    blocks.push(`<b>${escH(post.fr.title)}</b>\npublié il y a ${daysSince(post.date)} j : ${line}` + (missing.length ? `\n${links}` : ''));
  }
  if (sweep) {
    if (!blocks.length) { await say(`🔎 <b>Google</b> : tes ${ok} articles sont indexés en français, anglais et arabe ✅`, { disable_notification: true }); return; }
    blocks.unshift(`🔎 <b>Bilan Google de la semaine</b> : ${ok}/${posts.length} articles indexés dans les 3 langues.\nCeux-ci attendent encore (✅ indexé · ⏳ pas encore) :`);
  }
  if (!blocks.length) return;
  if (!sweep) blocks.unshift('🔎 <b>Google et tes articles</b>\n✅ indexé · ⏳ pas encore');
  blocks.push('Pour un ⏳ : touche le lien, puis « Demander l’indexation ». Google passe aussi tout seul, ça peut prendre 1 à 2 semaines.');
  let msg = '';
  for (const b of blocks) { // Telegram messages stop at 4096 characters
    if (msg && (msg + '\n\n' + b).length > 3800) { await say(msg); msg = ''; }
    msg = msg ? msg + '\n\n' + b : b;
  }
  if (msg) await say(msg);
}

/* ---------- client requests: reply drafts ---------- */
const L = require(path.join(SITE_DIR, 'api', '_lib.js'));
const C = require(path.join(SITE_DIR, 'api', '_campaigns.js'));
const needDb = () => { if (!L.hasDb()) throw new Error('il manque le secret SUPABASE_SECRET_KEY dans GitHub'); };
const LANG_NAME = { fr: 'français', en: 'anglais', ar: 'arabe' };

const REPLY_SYSTEM = `Tu es Melissa, photographe à Paris (Melissa Photography Paris). Tu rédiges la réponse à une demande reçue sur ton site ; Melissa la relira puis l'enverra elle-même. ${FACTS}
Façon de travailler : tout s'organise par message (WhatsApp ou e-mail), jamais d'appel ni de rendez-vous. Pour réserver, un acompte se règle par PayPal : Melissa envoie le lien quand le client confirme. Pour une demande en mariage, sa méthode : on choisit le lieu ensemble ; elle attend sur place comme une touriste ; la personne qui fait la demande lui demande de prendre une photo avec son téléphone, et le moment où elle lui rend le téléphone est le signal ; ensuite une courte séance couple. Les photos des demandes sont livrées en 24 h.
Règles :
1. Écris dans la langue demandée (fr : vouvoiement ; en : naturel et chaleureux ; ar : arabe standard simple).
2. Court : 80 à 170 mots. Paragraphes séparés par une ligne vide. Pas d'emoji, pas de markdown, jamais de tiret cadratin ni demi-cadratin.
3. Commence par « Bonjour Prénom, » (en anglais « Hi Name, », en arabe « مرحباً Name، »). Termine par une formule courte puis « Melissa » seul sur la dernière ligne.
4. Remercie, puis réponds précisément à ce que la personne a écrit dans son message, s'il y en a un.
5. Si une date est demandée, écris que tu es disponible à cette date. Sans date, demande-la.
6. Donne le prix de la formule demandée et ce qu'elle comprend, uniquement d'après les tarifs ci-dessus. Pas de remise, pas de service qui n'existe pas.
7. Pose au maximum 3 questions utiles (demande en mariage : est-ce une surprise, le lieu ou une idée de lieu, l'heure ; mariage : lieu et horaires de la journée ; numéro WhatsApp si le contact est un e-mail).
8. Demande en mariage sans lieu choisi : propose un ou deux lieux (pont de Bir-Hakeim, avenue de Camoëns, Palais-Royal), jamais le Trocadéro.
9. Bon cadeau : remercie, confirme la séance offerte, explique que tu envoies le lien de paiement PayPal puis le bon en PDF dès réception du paiement.
10. N'invente rien d'autre : pas d'expérience, de client, de disponibilité ou d'avantage qui ne sont pas écrits ici.
Réponds uniquement en JSON : {"subject":"objet court de l'e-mail, sans emoji","body":"texte complet du message"}`;

async function reply({ id, comment, previous, kind = 'reply' }) {
  needDb();
  const lead = ((await L.sb(`leads?id=eq.${id}&select=*`)) || [])[0];
  if (!lead) { await say('ℹ️ Je ne retrouve pas cette demande.'); return; }
  const lc = L.langCode(lead.lang || lead.language);
  const ch = L.channelOf(lead);
  const gift = L.giftOf(lead);
  const facts = [
    `Langue de la réponse : ${LANG_NAME[lc]}`,
    `Prénom : ${lead.name}`,
    `Séance demandée : ${L.sessionOf(lead)}${gift ? ` (bon cadeau pour ${gift.to}${gift.from ? `, de la part de ${gift.from}` : ''})` : ''}`,
    `Date souhaitée : ${lead.preferred_date ? L.fmtDate(lead.preferred_date) : 'aucune'}`,
    `Canal de réponse : ${ch.kind === 'email' ? 'e-mail' : ch.kind === 'whatsapp' ? 'WhatsApp' : ch.kind === 'instagram' ? 'Instagram' : 'message'}`,
    `Message du client : ${lead.message ? String(lead.message).replace(/^🎁 BON CADEAU[^\n]*\n(Message sur le bon : [^\n]*\n)?/, '').trim() || '(aucun)' : '(aucun)'}`,
  ].join('\n');
  const user = comment
    ? `${facts}\n\nBrouillon actuel :\n${previous || '(perdu)'}\n\nConsigne de Melissa pour le modifier : ${comment}\nApplique la consigne, garde le reste, mêmes règles.`
    : facts;
  const out = clean(await claude(REPLY_SYSTEM, user, 3000));
  const body = String(out.body || '').replace(/\*\*/g, '').trim();
  if (!body) throw new Error('la réponse est vide, réessaie');
  const warning = kind === 'reply' && lead.preferred_date && !comment ? `Vérifie que tu es libre le ${L.fmtDate(lead.preferred_date)} avant d'envoyer.` : '';
  await say(L.draftText(lead, kind, { subject: out.subject || '', body, warning }), {
    reply_markup: L.draftButtons(lead, body, out.subject || ''),
    ...(lead.tg_message_id ? { reply_parameters: { message_id: Number(lead.tg_message_id), allow_sending_without_reply: true } } : {}),
  });
}

/* ---------- Instagram captions for a photo ---------- */
// 1. a web search (Gemini + Google Search) for what works right now on Instagram for this kind of
//    photo: hooks, tone, examples from photographers; 2. three captions in different styles,
//    written like a person telling a story, never a robot describing the picture.
async function inspiration(note, image) {
  if (!USE_GEMINI) return '';
  const q = `Je suis Melissa, photographe à Paris (demandes en mariage, mariages, couples, concerts, jiu-jitsu). Je vais poster sur Instagram la photo jointe. Note : ${note || '(aucune)'}.
Cherche sur le web ce qui marche en ce moment sur Instagram (${today().slice(0, 4)}) pour ce type de photo : 1) les formats de légende qui engagent le plus chez les photographes (accroche de première ligne, mini-histoire, coulisses, question), 2) les mots-clés que les gens tapent dans la recherche Instagram pour ce sujet, 3) 4 ou 5 exemples courts de très bonnes légendes de photographes ou de comptes inspirants pour une photo similaire (paraphrase-les, ne les copie pas), 4) les tendances ou sons du moment liés à ce sujet si tu en trouves. Réponds en notes brèves (250 mots maximum).`;
  for (const model of GEMINI_MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        signal: AbortSignal.timeout(120000),
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [...(image ? [{ inline_data: { mime_type: image.mime, data: image.data } }] : []), { text: q }] }],
          tools: [{ google_search: {} }],
          generationConfig: { maxOutputTokens: 1500, temperature: 0.7 },
        }),
      });
      const j = await r.json().catch(() => ({}));
      const c = (j.candidates || [])[0];
      const text = ((c && c.content && c.content.parts) || []).map(p => p.text || '').join('').trim();
      if (r.ok && text) { console.log('inspiration by', model); return text.slice(0, 2500); }
      console.error('inspiration', model, (j.error && j.error.message) || r.status);
    } catch (e) { console.error('inspiration', model, e.message); }
  }
  return '';
}

const CAPTION_SYSTEM = `Tu es la plume Instagram de Melissa Photography Paris (@melissa_photography_paris). Tu écris comme Melissa, une vraie personne qui raconte, pas comme un robot qui décrit une image. ${FACTS}
Interdit : décrire littéralement la photo (« sur cette photo on voit... », « un couple s'embrasse devant la tour Eiffel »), les formules toutes faites (« moment magique », « souvenir inoubliable », « capturer / immortaliser l'instant », « l'amour est dans l'air », « quand l'amour... »), le ton publicitaire, plus d'un emoji par légende, tout tiret cadratin ou demi-cadratin, inventer un nom, un lieu, une anecdote ou un fait qui n'est pas dans la note de Melissa.
À faire : une première ligne qui accroche (moins de 120 caractères, c'est tout ce qu'on voit avant « plus »), une émotion, un détail que seule la photographe a remarqué, un ressenti, une coulisse plausible et générale si la note n'en donne pas (sans inventer de faits précis), des phrases courtes et rythmées, un mot-clé que les gens cherchent glissé naturellement (ex. « photographe demande en mariage Paris »). Inspire-toi des notes de tendances fournies, sans copier.
Écris 3 légendes de styles différents :
- "histoire" : une mini-histoire ou une coulisse à la première personne (4 à 6 phrases courtes), qui se termine par une invitation douce (lien en bio pour réserver ; en décembre on peut parler du bon cadeau).
- "courte" : une ou deux lignes percutantes, poétiques ou drôles, qui donnent envie de s'arrêter.
- "engagement" : une accroche + une question simple qui donne envie de commenter, partager ou enregistrer.
Chaque légende en français ("fr") et en anglais ("en", ton naturel et personnel, pas une traduction mot à mot).
Puis : "hashtags" : exactement 5 hashtags (Instagram en autorise 5 maximum depuis décembre 2025), précis et pertinents, en minuscules ; "keywords" : 3 mots-clés de recherche Instagram à mettre dans la légende ou le texte alternatif ; "location" : le lieu à taguer seulement s'il est dans la note ou certain, sinon "" ; "story" : une phrase courte pour une story avec un appel à l'action ; "alt" : une phrase de texte alternatif en français ; "tip" : un conseil de publication concret (format, heure, son, carrousel, collab) adapté à cette photo.
Réponds uniquement en JSON : {"histoire":{"fr":"...","en":"..."},"courte":{"fr":"...","en":"..."},"engagement":{"fr":"...","en":"..."},"hashtags":["#..."],"keywords":["..."],"location":"...","story":"...","alt":"...","tip":"..."}`;

async function caption({ file_id, note }) {
  const f = await tg('getFile', { file_id });
  if (!f.ok) throw new Error('photo introuvable (' + (f.description || '') + ')');
  if (f.result.file_size > 18e6) throw new Error('photo trop lourde, envoie-la en photo plutôt qu’en fichier');
  const r = await fetch(`https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${f.result.file_path}`);
  const data = Buffer.from(await r.arrayBuffer()).toString('base64');
  const ext = (f.result.file_path.split('.').pop() || 'jpg').toLowerCase();
  const mime = { png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif' }[ext] || 'image/jpeg';
  const inspo = await inspiration(note, { mime, data }).catch(() => '');
  const out = clean(await claude(CAPTION_SYSTEM, `Note de Melissa : ${note || '(aucune)'}\nDate du jour : ${today()}\n\nNotes de tendances trouvées sur le web :\n${inspo || '(pas de recherche disponible, appuie-toi sur ce qui marche chez les photographes)'}`, 4000, [{ mime, data }]));
  const pre = t => `<pre>${escH(String(t || '').replace(/[—–]/g, ','))}</pre>`;
  const tags = (out.hashtags || []).slice(0, 5).join(' ');
  const opt = (emoji, name, o) => o ? `${emoji} <b>${name}</b>\n${pre(o.fr)}\n${pre(o.en)}` : '';
  const parts = [
    '📸 <b>3 légendes au choix</b> (touche un bloc pour le copier)',
    opt('📖', 'Histoire', out.histoire),
    opt('⚡️', 'Courte', out.courte),
    opt('💬', 'Engagement', out.engagement),
    `<b>5 hashtags</b>\n${pre(tags)}`,
    out.keywords && out.keywords.length ? `🔎 <b>Mots-clés de recherche</b> : ${escH(out.keywords.join(', '))}` : '',
    out.location ? `📍 <b>Lieu à taguer</b> : ${escH(out.location)}` : '',
    `<b>Story</b>\n${pre(out.story)}`,
    `<b>Texte alternatif</b> (Paramètres avancés, Accessibilité)\n${pre(out.alt)}`,
    out.tip ? `💡 ${escH(out.tip)}` : '',
  ].filter(Boolean);
  let msg = '';
  for (const b of parts) {
    if (msg && (msg + '\n\n' + b).length > 3800) { await say(msg); msg = ''; }
    msg = msg ? msg + '\n\n' + b : b;
  }
  if (msg) await say(msg);
}

/* ---------- invoices drafted on Telegram (bot_invoices) -> PDF ---------- */
async function sendDocument(file, caption, extra = {}) {
  const fd = new FormData();
  fd.append('chat_id', process.env.TELEGRAM_CHAT_ID);
  fd.append('caption', caption.slice(0, 1000));
  fd.append('parse_mode', 'HTML');
  for (const [k, v] of Object.entries(extra)) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  fd.append('document', new Blob([fs.readFileSync(file)], { type: 'application/pdf' }), path.basename(file));
  const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendDocument`, { method: 'POST', body: fd });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error('Telegram : ' + (j.description || r.status));
  return j.result;
}

async function invoice({ no }) {
  needDb();
  const inv = ((await L.sb(`bot_invoices?no=eq.${encodeURIComponent(no)}&select=*`)) || [])[0];
  if (!inv) throw new Error(`facture ${no} introuvable`);
  const settings = Object.fromEntries(((await L.sb('bot_settings?select=key,value')) || []).map(r => [r.key, r.value]));
  if (!settings.legal_name || !settings.siren) throw new Error('il manque tes infos (nom, SIREN) dans la table bot_settings');
  const file = require('./invoice').render(inv, settings, path.join(SITE_DIR, 'images', 'email', 'logo.png'));
  const total = (inv.items || []).reduce((a, i) => a + (i.qty || 1) * i.unit, 0);
  const amount = total.toLocaleString('fr-FR', { minimumFractionDigits: total % 1 ? 2 : 0, maximumFractionDigits: 2 });
  const first = String(inv.client_block || inv.client).split('\n')[0];
  const email = (String(inv.client_block || '').match(/[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}/i) || [])[0];
  const doc = await sendDocument(file, `🧾 <b>Facture ${escH(inv.no)}</b> · ${escH(first)} · ${amount} €` + (email ? `\nÀ envoyer à : ${escH(email)}` : ''));
  await L.sb(`bot_invoices?no=eq.${encodeURIComponent(no)}`, { method: 'PATCH', body: JSON.stringify({ status: 'sent', tg_file_id: doc.document && doc.document.file_id }), headers: { Prefer: 'return=minimal' } });
  // the money is now expected: it shows in /attente until Melissa taps "a payé"
  const already = await L.sb(`bot_payments?invoice_no=eq.${encodeURIComponent(no)}&select=id`);
  if (!already.length) await L.sb('bot_payments', { method: 'POST', body: JSON.stringify({ client: first, amount: total, kind: 'photo', status: 'pending', invoice_no: no, due_on: today(), note: (inv.items[0] && inv.items[0].desc) || '' }), headers: { Prefer: 'return=minimal' } });
  const label = (inv.items[0] && inv.items[0].desc) || 'ma prestation';
  await say(`✉️ <b>Message pour l’envoyer</b>\n<pre>${escH(`Bonjour,\n\nVoici ma facture n° ${inv.no} de ${amount} € (${label}). Mes coordonnées bancaires sont indiquées dessus, et je peux aussi vous envoyer un lien PayPal si c'est plus simple.\n\nMerci beaucoup et belle journée,\nMelissa\n${settings.trade_name || 'Melissa Photography Paris'}`)}</pre>\nJe l’ai ajoutée à l’argent qu’on te doit (/attente).`);
}

/* ---------- Monday report ---------- */
const dayIso = n => new Date(Date.now() - n * 86400e3).toISOString().slice(0, 10);
async function gscQuery(token, site, body) {
  return (await gsc(token, `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, { method: 'POST', body: JSON.stringify(body) })).rows || [];
}
const pct = (a, b) => (b ? `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)} %` : (a ? 'nouveau' : '='));
const shortPage = u => String(u).replace(SITE, '') || '/';

async function report() {
  const lines = [`📊 <b>Ton bilan de la semaine</b>`];
  let todo = '';
  // requests
  if (L.hasDb()) {
    const since = new Date(Date.now() - 7 * 86400e3).toISOString();
    const week = await L.sb(`leads?created_at=gte.${since}&select=id,status`);
    const waiting = await L.sb('leads?status=eq.new&select=name,session&order=created_at.asc');
    const booked = await L.sb(`leads?booked_at=gte.${since}&select=id`);
    const delivered = await L.sb(`leads?delivered_at=gte.${since}&select=id`);
    lines.push('', `<b>Demandes</b> : ${week.length} nouvelle${week.length > 1 ? 's' : ''} · ${booked.length} réservée${booked.length > 1 ? 's' : ''} · ${delivered.length} livrée${delivered.length > 1 ? 's' : ''}`);
    if (waiting.length) {
      lines.push(`En attente de ta réponse : ${waiting.map(w => escH(w.name)).join(', ')}`);
      todo = `${waiting.length > 1 ? `Réponds aux ${waiting.length} demandes en attente` : 'Réponds à la demande en attente'} : ta réponse est déjà prête sous chaque demande, et chaque heure compte.`;
    }
  }
  // Google
  try {
    const token = await googleToken();
    if (token) {
      const site = await gscSite(token);
      const end = dayIso(2), start = dayIso(8), pEnd = dayIso(9), pStart = dayIso(15);
      const [cur] = await gscQuery(token, site, { startDate: start, endDate: end });
      const [prev] = await gscQuery(token, site, { startDate: pStart, endDate: pEnd });
      const c = cur || { clicks: 0, impressions: 0, position: 0 }, pv = prev || { clicks: 0, impressions: 0 };
      lines.push('', `<b>Google</b> (${start.slice(8)}/${start.slice(5, 7)} au ${end.slice(8)}/${end.slice(5, 7)}) : ${c.clicks} clic${c.clicks > 1 ? 's' : ''} (${pct(c.clicks, pv.clicks)}), ${c.impressions} impressions (${pct(c.impressions, pv.impressions)})`);
      const top = await gscQuery(token, site, { startDate: start, endDate: end, dimensions: ['query'], rowLimit: 5 });
      if (top.length) lines.push('Recherches principales :\n' + top.map(r => `• ${escH(r.keys[0])} : position ${r.position.toFixed(0)}, ${r.impressions} impr.${r.clicks ? `, ${r.clicks} clic${r.clicks > 1 ? 's' : ''}` : ''}`).join('\n'));
      const opp = (await gscQuery(token, site, { startDate: dayIso(30), endDate: end, dimensions: ['query', 'page'], rowLimit: 250 }))
        .filter(r => r.position >= 7 && r.position <= 20 && r.impressions >= 5).sort((a, b) => b.impressions - a.impressions).slice(0, 3);
      if (opp.length) {
        lines.push('', '💡 <b>Presque en première page</b> (30 derniers jours) :\n' + opp.map(r => `• « ${escH(r.keys[0])} » : position ${r.position.toFixed(0)} sur ${escH(shortPage(r.keys[1]))}`).join('\n'));
        if (!todo) todo = `Ta page ${shortPage(opp[0].keys[1])} est à la position ${opp[0].position.toFixed(0)} pour « ${opp[0].keys[0]} ». Un article de blog sur ce sujet avec un lien vers cette page peut la faire passer en première page : /ecrire ${opp[0].keys[0]}`;
      }
    }
  } catch (e) { console.error('report google', e.message); lines.push('', `Google : pas de données cette fois (${escH(e.message.slice(0, 80))}).`); }
  // key dates
  const act = C.active(), nxt = C.next();
  lines.push('', act ? `📅 <b>En ce moment</b> : ${escH(act.name)}. Tape /campagne pour tes textes prêts à publier.` : `📅 <b>Prochaine date clé</b> : ${escH(nxt.name)}, je t’envoie tes textes le ${C.fmtStart(nxt)}.`);
  if (!todo) todo = 'Publie un Reel de ta dernière séance avec le lien du site en story : ce sont les deux gestes qui ramènent le plus de visites.';
  lines.push('', `👉 <b>À faire cette semaine</b> : ${escH(todo)}`);
  await say(lines.join('\n'));
}

/* ---------- seasonal campaigns ---------- */
async function season({ force } = {}) {
  const camp = force ? (C.active() || C.next()) : C.startingToday();
  if (!camp) return;
  const isNow = C.active() && C.active().id === camp.id;
  const pre = t => `<pre>${escH(t)}</pre>`;
  const [sm, sd] = camp.start.split('-'), [em, ed] = camp.end.split('-');
  const head = isNow
    ? `📅 <b>Campagne ${escH(camp.name)}</b> (du ${Number(sd)}/${sm} au ${Number(ed)}/${em})\nTout est prêt à publier, touche un bloc pour le copier.`
    : `📅 <b>Prochaine campagne : ${escH(camp.name)}</b>, à partir du ${C.fmtStart(camp)}. Voici déjà les textes.`;
  await say(head);
  let markup;
  if (camp.email) {
    let count = 0;
    if (L.hasDb()) {
      const key = C.keyOf(camp);
      count = (await L.sb(`leads?email=not.is.null&no_marketing=eq.false&status=in.(booked,delivered)&campaigns_sent=not.cs.{${key}}&select=id`)).length;
    }
    const f = camp.email.fr;
    const preview = f.body('Prénom').split('\n\n').slice(0, 2).join('\n\n');
    const txt = `📧 <b>E-mail à tes anciens clients</b> (dans leur langue, avec un lien de désinscription)\nObjet : ${escH(f.subject)}\n${pre(preview + '\n…')}\n` +
      (count ? `${count} client${count > 1 ? 's' : ''} le recevr${count > 1 ? 'ont' : 'a'}.` : 'Aucun ancien client avec e-mail pour l’instant. Ajoute-les avec /client Prénom e-mail, puis tape /campagne.');
    markup = { inline_keyboard: [[{ text: '👀 M’envoyer un test', callback_data: `camp:test:${camp.id}` }], ...(count && isNow ? [[{ text: `📨 Envoyer à ${count} client${count > 1 ? 's' : ''}`, callback_data: `camp:send:${camp.id}` }]] : [])] };
    await say(txt, { reply_markup: markup });
  }
  await say(`📷 <b>Post Instagram</b>\n${pre(camp.instagram)}\n<b>Story</b>\n${pre(camp.story)}\n📍 <b>Post Google</b> (fiche Google, Ajouter une mise à jour)\n${pre(camp.google)}` + (camp.tip ? `\n💡 ${escH(camp.tip)}` : ''));
}

/* ---------- main ---------- */
(async () => {
  let p = {};
  try { p = JSON.parse(process.env.PAYLOAD || '{}') || {}; } catch (e) { p = {}; }
  // schedules: Monday morning sends the report and ideas, the daily one checks Google and key dates
  const monday = process.env.SCHEDULE === '0 8 * * 1';
  const action = p.action || (process.env.SCHEDULE && !monday ? 'daily' : 'monday');
  try {
    if (action === 'monday') {
      try { await report(); } catch (e) { console.error('report', e.message); }
      try { await check({ sweep: true }); } catch (e) { console.error('sweep', e.message); }
      await ideas();
    } else if (action === 'daily') {
      try { await season(); } catch (e) { console.error('season', e.message); }
      await check({});
    } else if (action === 'ideas') await ideas();
    else if (action === 'reply') await reply(p);
    else if (action === 'caption') await caption(p);
    else if (action === 'report') await report();
    else if (action === 'season') await season({ force: true });
    else if (action === 'write') await write(p);
    else if (action === 'revise') await revise(p);
    else if (action === 'publish') await publish(p);
    else if (action === 'discard') await discard(p);
    else if (action === 'check') await check(p);
    else if (action === 'invoice') await invoice(p);
    else if (action === 'ping') await ping(p);
    else if (action === 'edit_post') await editPost(p);
  } catch (e) {
    console.error(e);
    await say('❌ Oups, ça n’a pas marché (' + escH(String(e.message || e).slice(0, 200)) + '). Réessaie, ou regarde l’onglet Actions sur GitHub.');
    process.exitCode = 1;
  }
})();
