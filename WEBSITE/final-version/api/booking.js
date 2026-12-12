// GET /api/booking?id=<uuid>&lang=fr  -> status and summary of a booking (for the thank-you screen)
const L = require('./_lib');
const B = require('./_booking');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const id = String((req.query || {}).id || '');
  const lang = ['fr', 'en', 'ar'].includes((req.query || {}).lang) ? req.query.lang : 'fr';
  if (!/^[0-9a-f-]{36}$/i.test(id) || !L.hasDb()) return res.status(404).json({ error: 'not_found' });
  try {
    const b = ((await L.sb(`bookings?id=eq.${id}&select=*`)) || [])[0];
    if (!b) return res.status(404).json({ error: 'not_found' });
    res.json({ status: b.status, name: String(b.name || '').split(/[ &,]/)[0], ...B.summary(b, lang) });
  } catch (e) {
    console.error('booking', e.message);
    res.status(503).json({ error: 'unavailable' });
  }
};
