// POST /api/stripe  Stripe webhook (checkout.session.completed / expired)
const L = require('./_lib');
const B = require('./_booking');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  const raw = typeof req.rawBody === 'string' ? req.rawBody : (typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}));
  if (!(await B.stripeVerify(raw, req.headers['stripe-signature']))) return res.status(400).send('bad signature');
  let ev;
  try { ev = JSON.parse(raw); } catch (e) { return res.status(400).send('bad json'); }
  const s = ev.data && ev.data.object;
  const id = s && ((s.metadata && s.metadata.booking_id) || s.client_reference_id);
  try {
    if (id && (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') && s.payment_status === 'paid') {
      await B.finalize(id, s);
    } else if (id && ev.type === 'checkout.session.expired') {
      await L.sb(`bookings?id=eq.${encodeURIComponent(id)}&status=eq.pending`, { method: 'PATCH', body: JSON.stringify({ status: 'expired' }) });
    }
  } catch (e) {
    console.error('stripe webhook', e.message);
    return res.status(500).send('retry');     // Stripe retries later
  }
  res.json({ received: true });
};
