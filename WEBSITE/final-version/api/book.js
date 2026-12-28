// POST /api/book  { type, pack, date, time, video, pay: 'deposit'|'full', promo, name, email, phone, notes, lang, website }
// -> { url } of the Stripe Checkout page. The slot is held for 35 minutes until payment.
const L = require('./_lib');
const B = require('./_booking');

const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  const o = typeof req.body === 'object' && req.body ? req.body : {};
  if (o.website) return res.status(200).json({ ok: true });            // honeypot field filled: a bot
  const lang = ['fr', 'en', 'ar'].includes(o.lang) ? o.lang : 'fr';
  const sel = B.pick(o.type, o.pack);
  const name = clean(o.name, 120), email = clean(o.email, 200).toLowerCase(), phone = clean(o.phone, 40);
  // the acceptance of the booking terms and the photo-sharing choice are kept with the booking, in its notes
  const consent = `[Conditions acceptées le ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC] [Publication des photos : ${o.share === true ? 'OUI' : 'NON'}]`;
  const notes = clean([clean(o.notes, 1400), consent].filter(Boolean).join('\n'), 1500);
  if (!sel || !B.validDay(o.date) || !/^\d\d:\d\d$/.test(o.time || '')) return res.status(400).json({ error: 'bad_slot' });
  if (!name || !L.isEmail(email)) return res.status(400).json({ error: 'bad_contact' });
  if (o.terms !== true) return res.status(400).json({ error: 'terms' });
  if (!L.hasDb()) return res.status(503).json({ error: 'no_db' });

  try {
    // the slot must still be free (someone may have booked it a minute ago)
    const day = (await B.freeSlots(o.type, o.pack, o.date, 1))[0];
    if (!day || day.date !== o.date || !day.slots.some(s => s.t === o.time)) return res.status(409).json({ error: 'taken' });

    const start = B.parisToDate(o.date, o.time);
    const end = new Date(start.getTime() + sel.p.min * 60000);
    const video = !!o.video || !!sel.p.videoIncluded, pay = o.pay === 'full' ? 'full' : 'deposit';
    let promo = null;
    if (o.promo) {
      try { promo = await B.findPromo(o.promo); } catch (e) { return res.status(400).json({ error: 'promo_' + e.message }); }
    }
    const a = B.amounts(sel.p, video, pay, promo);
    const row = (await L.sb('bookings', { method: 'POST', body: JSON.stringify({
      status: 'pending', type: o.type, pack: o.pack, start_at: start.toISOString(), end_at: end.toISOString(),
      video, pay_mode: pay, amount_total: a.total, name, email, phone, notes, lang,
      ...(promo ? { promo_code: promo.code, discount: a.discount } : {}),   // only sent with a code (columns of migration 007)
    }) }))[0];

    const back = L.SITE + B.PATHS[lang];
    const what = `${sel.t.name[lang]} · ${sel.p.name[lang]}${video ? ' + Reel' : ''}`;
    const when = `${B.parisDay(start)} ${B.parisHM(start)}`;
    const label = pay === 'full'
      ? { fr: 'Paiement total', en: 'Full payment', ar: 'الدفع الكامل' }[lang]
      : { fr: 'Acompte', en: 'Deposit', ar: 'عربون' }[lang];
    const session = await B.stripe('checkout/sessions', {
      mode: 'payment',
      customer_email: email,
      client_reference_id: row.id,
      locale: lang === 'ar' ? 'auto' : lang,
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      success_url: `${back}?b=${row.id}`,
      cancel_url: `${back}?cancel=1`,
      metadata: { booking_id: row.id, terms: 'accepted', share: o.share === true ? 'yes' : 'no' },
      payment_intent_data: { description: `${what} · ${when}`, metadata: { booking_id: row.id } },
      line_items: { 0: { quantity: 1, price_data: { currency: 'eur', unit_amount: a.now * 100, product_data: { name: `${label} · ${what}`, description: `${when} (Paris)` } } } },
    });
    await L.sb(`bookings?id=eq.${row.id}`, { method: 'PATCH', body: JSON.stringify({ stripe_session: session.id }) }).catch(() => {});
    res.json({ url: session.url });
  } catch (e) {
    console.error('book', e.message);
    const dbg = process.env.CRON_SECRET && o.debug === process.env.CRON_SECRET;
    res.status(503).json(dbg ? { error: 'unavailable', detail: e.message } : { error: 'unavailable' });
  }
};
