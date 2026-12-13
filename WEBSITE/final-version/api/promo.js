// GET /api/promo?code=XXX&type=proposal&pack=express&video=1
// -> { ok: true, code, base, total, discount }  or  400 { error: 'invalid' | 'used' }
const B = require('./_booking');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const q = req.query || {};
  const sel = B.pick(q.type, q.pack);
  if (!sel) return res.status(400).json({ error: 'bad_pack' });
  try {
    const promo = await B.findPromo(q.code);
    const a = B.amounts(sel.p, q.video === '1', 'full', promo);
    res.json({ ok: true, code: promo.code, base: a.base, total: a.total, discount: a.discount });
  } catch (e) {
    const err = ['invalid', 'used'].includes(e.message) ? e.message : 'invalid';
    if (err !== e.message) console.error('promo', e.message);
    res.status(400).json({ error: err });
  }
};
