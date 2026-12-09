// AI for the Telegram assistant, called straight from the site functions so the answer comes in a few seconds.
// Environment variable: GEMINI_API_KEY (the same free key as in GitHub, aistudio.google.com).
// Free models are sometimes busy: each model is tried in turn until one answers.

const MODELS = (process.env.GEMINI_MODEL || 'gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite').split(',').map(x => x.trim()).filter(Boolean);
const ready = () => !!process.env.GEMINI_API_KEY;

function parseJson(text) {
  const i = text.indexOf('{'), j = text.lastIndexOf('}');
  if (i < 0 || j < i) throw new Error('réponse illisible');
  return JSON.parse(text.slice(i, j + 1));
}

// system: instructions; turns: [{role:'user'|'assistant', content}] (last one = the new message)
async function json(system, turns, { maxTokens = 4096, temperature = 0.6, timeoutMs = 50000, perModelMs = 22000 } = {}) {
  if (!ready()) throw new Error('GEMINI_API_KEY manquant dans Cloudflare');
  const contents = turns.map(t => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(t.content) }] }));
  let last = '';
  const started = Date.now();
  const call = async (model, fast) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), Math.min(perModelMs, Math.max(3000, timeoutMs - (Date.now() - started))));
    try {
      const generationConfig = { maxOutputTokens: maxTokens, responseMimeType: 'application/json', temperature };
      // little "thinking": a chat answer must come in a few seconds
      if (fast) generationConfig.thinkingConfig = { thinkingLevel: 'low' };
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', signal: ctrl.signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig }),
      });
      return { r, j: await r.json().catch(() => ({})) };
    } finally { clearTimeout(timer); }
  };
  for (const model of MODELS) {
    if (Date.now() - started > timeoutMs - 3000) break;
    try {
      let { r, j } = await call(model, true);
      // a model that does not know thinkingLevel: same model, normal settings
      if (r.status === 400 && /thinking/i.test((j.error && j.error.message) || '')) ({ r, j } = await call(model, false));
      if (r.ok) {
        const c = (j.candidates || [])[0];
        const text = ((c && c.content && c.content.parts) || []).map(p => p.text || '').join('');
        if (text) return parseJson(text);
        last = `${model}: réponse vide`;
      } else last = `${model}: ${(j.error && j.error.message) || r.status}`;
    } catch (e) {
      last = `${model}: ${e.name === 'AbortError' ? 'trop long' : e.message}`;
    }
  }
  throw new Error('IA indisponible (' + last.slice(0, 140) + ')');
}

module.exports = { json, ready, parseJson };
