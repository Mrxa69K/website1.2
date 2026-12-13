// GET /api/slots?type=proposal&pack=express&from=2026-12-14&days=14
// -> { days: [{ date, label, sunset, slots: [{ t, tag, label }] }] } (free slots only)
const B = require('./_booking');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const q = req.query || {};
  const lang = ['fr', 'en', 'ar'].includes(q.lang) ? q.lang : 'fr';
  if (!B.pick(q.type, q.pack)) return res.status(400).json({ error: 'bad_pack' });
  try {
    const days = await B.freeSlots(q.type, q.pack, q.from, q.days);
    const loc = { fr: 'fr-FR', en: 'en-GB', ar: 'ar' }[lang];
    const fmt = new Intl.DateTimeFormat(loc, { timeZone: 'Europe/Paris', weekday: 'short', day: 'numeric', month: 'short' });
    res.json({
      days: days.map(d => ({
        date: d.date, sunset: d.sunset, label: fmt.format(B.parisToDate(d.date, '12:00')),
        slots: d.slots.map(s => ({ t: s.t, tag: s.tag, label: (s.t === '24:00' ? '00:00' : s.t) + (s.tag ? ' · ' + B.TAGS[s.tag][lang] : '') })),
      })),
    });
  } catch (e) {
    console.error('slots', e.message);
    // ?debug=<CRON_SECRET> shows the real error (to check the Google Calendar setup)
    const dbg = process.env.CRON_SECRET && q.debug === process.env.CRON_SECRET;
    res.status(503).json(dbg ? { error: 'calendar_unavailable', detail: e.message } : { error: 'calendar_unavailable' });
  }
};
