// Melissa's business data for the Telegram assistant: payments, sessions, invoices, notes.
// Everything lives in Supabase (tables bot_*, see supabase/migrations/005_business_bot.sql):
// this repository is public, so no personal figure is ever written in the code.
const L = require('./_lib');

const TZ = 'Europe/Paris';
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const KIND_LABEL = { photo: 'Photo', it: 'Informatique', chomage: 'Chômage', autre: 'Autre' };

const eur = n => (Math.round(Number(n || 0) * 100) / 100).toLocaleString('fr-FR', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' €';
const enc = encodeURIComponent;

// today in Paris, as YYYY-MM-DD
const todayParis = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const monthLabel = ym => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
const nextMonth = ym => { let [y, m] = ym.split('-').map(Number); m++; if (m > 12) { m = 1; y++; } return `${y}-${String(m).padStart(2, '0')}`; };
const prevMonth = ym => { let [y, m] = ym.split('-').map(Number); m--; if (m < 1) { m = 12; y--; } return `${y}-${String(m).padStart(2, '0')}`; };

// "novembre", "nov", "11", "11/2026", "2026-11", "mois dernier" -> YYYY-MM (default: this month)
function parseMonth(text) {
  const t = String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  const cur = todayParis().slice(0, 7);
  if (!t) return cur;
  if (/dernier|precedent|passe/.test(t)) return prevMonth(cur);
  let m = t.match(/(20\d\d)[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}`;
  m = t.match(/^(\d{1,2})(?:[-/.](20\d\d))?$/);
  if (m && +m[1] >= 1 && +m[1] <= 12) return `${m[2] || guessYear(+m[1], cur)}-${String(m[1]).padStart(2, '0')}`;
  const plain = MONTHS.map(x => x.normalize('NFD').replace(/[̀-ͯ]/g, ''));
  const i = plain.findIndex(x => t.includes(x) || (t.length >= 3 && x.startsWith(t.slice(0, 4))));
  if (i >= 0) {
    const y = (t.match(/20\d\d/) || [])[0];
    return `${y || guessYear(i + 1, cur)}-${String(i + 1).padStart(2, '0')}`;
  }
  return cur;
}
// a month name without a year means the last time that month happened (or this month)
const guessYear = (m, cur) => { const [cy, cm] = cur.split('-').map(Number); return m > cm ? cy - 1 : cy; };

const fmtDay = d => new Date(String(d).length === 10 ? d + 'T12:00:00Z' : d).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ });
const fmtWhen = d => {
  const x = new Date(d);
  return x.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ }) + ' à ' + x.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).replace(':', 'h');
};

let settingsCache = null;
async function settings() {
  if (settingsCache) return settingsCache;
  const rows = await L.sb('bot_settings?select=key,value');
  settingsCache = Object.fromEntries((rows || []).map(r => [r.key, r.value]));
  return settingsCache;
}

/* ---------- payments ---------- */
async function monthData(ym) {
  const paid = await L.sb(`bot_payments?status=eq.paid&paid_on=gte.${ym}-01&paid_on=lt.${nextMonth(ym)}-01&order=paid_on.asc,created_at.asc&select=*`);
  const totals = { photo: 0, it: 0, chomage: 0, autre: 0 };
  for (const p of paid) totals[p.kind] = (totals[p.kind] || 0) + Number(p.amount);
  return { paid, totals, business: totals.photo + totals.it, all: Object.values(totals).reduce((a, b) => a + b, 0) };
}
const pendingList = () => L.sb('bot_payments?status=eq.pending&order=due_on.asc.nullslast,created_at.asc&select=*');

async function monthText(ym) {
  const d = await monthData(ym);
  const s = await settings().catch(() => ({}));
  const lines = [`💶 <b>${monthLabel(ym)}</b>`, ''];
  if (!d.paid.length) lines.push('Aucun paiement noté pour ce mois.');
  for (const p of d.paid) lines.push(`• ${L.esc(p.client)} : <b>${eur(p.amount)}</b>${p.channel ? ` · ${L.esc(p.channel)}` : ''}${p.kind !== 'photo' ? ` · ${KIND_LABEL[p.kind]}` : ''}`);
  if (d.paid.length) {
    lines.push('', `📸 Chiffre d'affaires : <b>${eur(d.business)}</b>${d.totals.it ? ` (dont informatique ${eur(d.totals.it)})` : ''}`);
    const rate = Number(s.urssaf_rate_photo || 0.212), rateIt = Number(s.urssaf_rate_it || 0.261);
    if (ym >= '2026-12' && d.business) lines.push(`🏛 À mettre de côté pour l'Urssaf : environ ${eur(d.totals.photo * rate + d.totals.it * rateIt)}`);
    if (d.totals.chomage || d.totals.autre) lines.push(`💰 Total reçu (avec ${d.totals.chomage ? 'chômage' : 'autres'}) : <b>${eur(d.all)}</b>`);
  }
  const pend = await pendingList();
  if (pend.length) {
    lines.push('', `⏳ <b>À recevoir</b> : ${eur(pend.reduce((a, p) => a + Number(p.amount), 0))}`);
    for (const p of pend) lines.push(`• ${L.esc(p.client)} : ${eur(p.amount)}${p.invoice_no ? ` (facture ${p.invoice_no})` : ''}${p.note ? ` · ${L.esc(p.note)}` : ''}`);
  }
  return lines.join('\n');
}

// buttons to mark pending payments as received
async function pendingButtons() {
  const pend = await pendingList();
  return { inline_keyboard: pend.slice(0, 8).map(p => [{ text: `✅ ${p.client.slice(0, 24)} a payé ${eur(p.amount)}`, callback_data: `biz:paid:${p.id}` }]) };
}

async function addPayment(p) {
  const row = {
    client: String(p.client || '').slice(0, 120) || 'Client',
    amount: Math.round(Number(p.amount) * 100) / 100,
    channel: String(p.channel || '').toLowerCase().slice(0, 30),
    kind: ['photo', 'it', 'chomage', 'autre'].includes(p.kind) ? p.kind : 'photo',
    status: p.status === 'pending' ? 'pending' : 'paid',
    note: String(p.note || '').slice(0, 300),
    invoice_no: p.invoice_no || null,
  };
  if (!(row.amount > 0)) throw new Error('montant manquant');
  if (row.status === 'paid') row.paid_on = /^\d{4}-\d\d-\d\d$/.test(p.date || '') ? p.date : todayParis();
  else row.due_on = /^\d{4}-\d\d-\d\d$/.test(p.date || '') ? p.date : null;
  return (await L.sb('bot_payments', { method: 'POST', body: JSON.stringify(row) }))[0];
}

async function markPaid(id, date) {
  return (await L.sb(`bot_payments?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'paid', paid_on: date || todayParis() }) }))[0];
}

/* ---------- sessions ---------- */
const upcoming = (days = 45) => L.sb(`bot_sessions?status=eq.planned&starts_at=gte.${enc(new Date(Date.now() - 3 * 3600e3).toISOString())}&starts_at=lt.${enc(new Date(Date.now() + days * 86400e3).toISOString())}&order=starts_at.asc&select=*`);

const sessionLine = s => `• <b>${fmtWhen(s.starts_at)}</b> : ${L.esc(s.client)}${s.kind ? `, ${L.esc(s.kind)}` : ''}${s.place ? `\n   📍 ${L.esc(s.place)}` : ''}${s.price ? `\n   💶 ${eur(s.price)}${s.deposit ? ` (acompte ${eur(s.deposit)})` : ''}` : s.deposit ? `\n   💶 acompte ${eur(s.deposit)}` : ''}${s.notes ? `\n   📝 ${L.esc(s.notes)}` : ''}`;

async function planningText(days = 45) {
  const list = await upcoming(days);
  if (!list.length) return '📅 Aucune séance prévue. Dis-moi par exemple : « séance samedi 18h45 avec Tonio à Bir-Hakeim, 150 € ».';
  return ['📅 <b>Tes prochaines séances</b>', '', ...list.map(sessionLine)].join('\n');
}

async function addSession(s) {
  const at = new Date(s.starts_at);
  if (isNaN(at)) throw new Error('date de séance illisible');
  const row = {
    starts_at: at.toISOString(), client: String(s.client || 'Client').slice(0, 120), kind: String(s.kind || '').slice(0, 80),
    place: String(s.place || '').slice(0, 200), price: s.price ? Number(s.price) : null, deposit: s.deposit ? Number(s.deposit) : null,
    contact: String(s.contact || '').slice(0, 120), notes: String(s.notes || '').slice(0, 500),
  };
  return (await L.sb('bot_sessions', { method: 'POST', body: JSON.stringify(row) }))[0];
}

// sessions or payments matching what Melissa says ("la séance de Tonio du 13", "le paiement de 1 € de meliisaa")
// "and", "et"... must not make "Matthew and Megan" match "Carlo and Lisa"
const STOP = new Set(['and', 'et', 'the', 'les', 'des', 'de', 'du', 'la', 'le', 'mr', 'mrs', 'mme', 'mlle', 'm']);
const nameWords = s => norm(s).split(' ').filter(w => w.length > 2 && !STOP.has(w));
const strongMatch = (row, name) => { const n = norm(name), c = norm(row); return !!n && (c.includes(n) || n.includes(c)); };
const nameMatch = (row, name) => { const n = norm(name); if (!n) return true; if (strongMatch(row, name)) return true; const cw = nameWords(row); return nameWords(name).some(w => cw.includes(w)); };
// keep the full-name matches when there are some, so a shared first name doesn't make it ambiguous
const bestMatches = (rows, name, key) => { const strong = rows.filter(r => strongMatch(r[key], name)); return strong.length ? strong : rows; };
const parisDayOf = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
async function findSessions(client, date) {
  const rows = await L.sb(`bot_sessions?starts_at=gte.${enc(new Date(Date.now() - 90 * 86400e3).toISOString())}&order=starts_at.asc&select=*`);
  const hits = (rows || []).filter(r => nameMatch(r.client, client) && (!/^\d{4}-\d\d-\d\d$/.test(date || '') || parisDayOf(r.starts_at) === date));
  return bestMatches(hits, client, 'client');
}
async function findPayments(client, amount, date) {
  const since = new Date(Date.now() - 180 * 86400e3).toISOString().slice(0, 10);
  const rows = await L.sb(`bot_payments?or=(status.eq.pending,paid_on.gte.${since})&order=created_at.desc&select=*`);
  let hits = bestMatches((rows || []).filter(r => nameMatch(r.client, client)), client, 'client');
  if (Number(amount) > 0) hits = hits.filter(r => Number(r.amount) === Number(amount));
  if (/^\d{4}-\d\d-\d\d$/.test(date || '')) { const d = hits.filter(r => r.paid_on === date || r.due_on === date); if (d.length) hits = d; }
  return hits;
}
const SESSION_FIELDS = ['starts_at', 'client', 'kind', 'place', 'price', 'deposit', 'contact', 'notes'];
async function updateSession(id, ch) {
  const row = {};
  for (const k of SESSION_FIELDS) if (ch && ch[k] != null && ch[k] !== '') row[k] = ch[k];
  if (row.starts_at) { const at = new Date(row.starts_at); if (isNaN(at)) throw new Error('date de séance illisible'); row.starts_at = at.toISOString(); }
  for (const k of ['price', 'deposit']) if (k in row) row[k] = Number(row[k]) || null;
  for (const k of ['client', 'kind', 'place', 'contact', 'notes']) if (k in row) row[k] = String(row[k]).slice(0, k === 'notes' ? 500 : 200);
  if (!Object.keys(row).length) throw new Error('rien à modifier');
  return (await L.sb(`bot_sessions?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(row) }))[0];
}
async function updatePayment(id, ch, old) {
  const row = {};
  if (ch.client) row.client = String(ch.client).slice(0, 120);
  if (Number(ch.amount) > 0) row.amount = Math.round(Number(ch.amount) * 100) / 100;
  if (ch.channel) row.channel = String(ch.channel).toLowerCase().slice(0, 30);
  if (['photo', 'it', 'chomage', 'autre'].includes(ch.kind)) row.kind = ch.kind;
  if (ch.note != null && ch.note !== '') row.note = String(ch.note).slice(0, 300);
  const status = ['paid', 'pending'].includes(ch.status) ? ch.status : old.status;
  if (status !== old.status) row.status = status;
  const date = /^\d{4}-\d\d-\d\d$/.test(ch.date || '') ? ch.date : null;
  if (status === 'paid' && (date || row.status)) { row.paid_on = date || old.paid_on || todayParis(); }
  if (status === 'pending' && (date || row.status)) { row.due_on = date || old.due_on || null; if (row.status) row.paid_on = null; }
  if (!Object.keys(row).length) throw new Error('rien à modifier');
  return (await L.sb(`bot_payments?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(row) }))[0];
}

/* ---------- notes, clients, invoices ---------- */
const notes = () => L.sb('bot_notes?order=created_at.asc&select=topic,content');
async function addNote(content, topic = 'general') {
  return (await L.sb('bot_notes', { method: 'POST', body: JSON.stringify({ topic: String(topic || 'general').slice(0, 40), content: String(content).slice(0, 2000) }) }))[0];
}

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
async function findClient(name) {
  const n = norm(name);
  if (!n) return null;
  const all = await L.sb('bot_clients?select=*');
  return all.find(c => norm(c.name) === n) || all.find(c => (c.aliases || []).some(a => n.includes(norm(a)) || norm(a).includes(n))) || all.find(c => norm(c.name).includes(n) || n.includes(norm(c.name))) || null;
}

async function nextInvoiceNo(year = todayParis().slice(0, 4)) {
  const rows = await L.sb(`bot_invoices?no=like.${year}-*&select=no`);
  const max = rows.reduce((m, r) => Math.max(m, Number(String(r.no).split('-')[1]) || 0), 0);
  return `${year}-${String(max + 1).padStart(3, '0')}`;
}

/* ---------- everything the assistant needs to know ---------- */
async function context() {
  const cur = todayParis().slice(0, 7);
  const [ns, s, m1, m0, pend, ses, leads] = await Promise.all([
    notes().catch(() => []), settings().catch(() => ({})), monthData(cur).catch(() => null), monthData(prevMonth(cur)).catch(() => null),
    pendingList().catch(() => []), upcoming(60).catch(() => []),
    L.sb(`leads?created_at=gte.${enc(new Date(Date.now() - 30 * 86400e3).toISOString())}&select=name,session,status,preferred_date,created_at&order=created_at.desc`).catch(() => []),
  ]);
  const plain = t => String(t).replace(/<[^>]+>/g, '');
  const parts = [`Aujourd'hui : ${todayParis()} (Paris).`];
  if (ns.length) parts.push('Ce que Melissa t\'a appris sur son activité :\n' + ns.map(n => `- [${n.topic}] ${n.content}`).join('\n'));
  if (s.trade_name) parts.push(`Entreprise : ${s.legal_name || ''}, ${s.trade_name}, SIREN ${s.siren || '?'}.`);
  const md = (d, ym) => d ? `${monthLabel(ym)} : CA ${eur(d.business)} (photo ${eur(d.totals.photo)}, info ${eur(d.totals.it)}), chômage ${eur(d.totals.chomage)}, total reçu ${eur(d.all)}. Détail : ${d.paid.map(p => `${p.client} ${eur(p.amount)}${p.channel ? ' ' + p.channel : ''}`).join(' ; ') || 'rien'}` : '';
  parts.push('Paiements :\n' + [md(m0, prevMonth(cur)), md(m1, cur)].filter(Boolean).join('\n'));
  parts.push('À recevoir : ' + (pend.length ? pend.map(p => `${p.client} ${eur(p.amount)}${p.invoice_no ? ' (facture ' + p.invoice_no + ')' : ''}${p.note ? ' ' + p.note : ''}`).join(' ; ') : 'rien'));
  parts.push('Séances à venir :\n' + (ses.length ? ses.map(x => plain(sessionLine(x)).replace(/\n\s+/g, ' ')).join('\n') : 'aucune notée'));
  parts.push(`Demandes reçues sur le site ces 30 derniers jours : ${leads.length}` + (leads.length ? ' (' + leads.slice(0, 15).map(l => `${l.name}, ${l.session}, ${L.STATUS[l.status] || l.status}`).join(' ; ') + ')' : ''));
  return parts.join('\n\n');
}

module.exports = {
  TZ, eur, todayParis, monthLabel, parseMonth, prevMonth, nextMonth, fmtDay, fmtWhen, settings,
  monthData, monthText, pendingList, pendingButtons, addPayment, markPaid,
  upcoming, planningText, sessionLine, addSession, findSessions, findPayments, updateSession, updatePayment, notes, addNote, findClient, nextInvoiceNo, context,
  _resetCache: () => { settingsCache = null; },
};
