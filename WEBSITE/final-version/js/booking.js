// Online booking page: loads free slots from /api/slots, sends the booking to /api/book (Stripe Checkout),
// and shows the confirmation after payment (?b=<booking id>).
(function () {
  const C = window.BOOKING;
  if (!C) return;
  const t = C.t, $ = id => document.getElementById(id);
  const euro = x => C.euro.replace('{x}', x);
  const q = new URLSearchParams(location.search);
  const state = { month: '', days: {}, loaded: {}, promo: null, seq: 0 };

  function opt(value, label, selected) {
    const o = document.createElement('option');
    o.value = value; o.textContent = label; if (selected) o.selected = true;
    return o;
  }
  const typeSel = $('bk-type'), packSel = $('bk-pack'), dateIn = $('bk-date'), timeSel = $('bk-time');

  // ---------- catalogue
  const wanted = (q.get('type') || '').toLowerCase();
  Object.entries(C.catalog).forEach(([k, v]) => typeSel.appendChild(opt(k, v.name, k === wanted)));
  function fillPacks() {
    const T = C.catalog[typeSel.value];
    packSel.textContent = '';
    const def = typeSel.value === 'proposal' ? 1 : 0;   // Express+ is the usual pick for proposals
    T.packs.forEach((p, i) => packSel.appendChild(opt(p.id, `${p.name} · ${euro(p.price)}`, i === def)));
    $('bk-slot-note').textContent = T.sparkle ? t.sparkleNote : t.sunsetNote;
  }
  const curPack = () => C.catalog[typeSel.value].packs.find(p => p.id === packSel.value);

  // ---------- calendar (one month at a time, only days with a free slot can be picked)
  const pad = n => String(n).padStart(2, '0');
  const loc = { fr: 'fr-FR', en: 'en-GB', ar: 'ar' }[C.lang] || 'fr-FR';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const lastDay = (() => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 120); return d.toISOString().slice(0, 10); })();
  const monthOf = day => day.slice(0, 7);
  const shiftMonth = (m, n) => { const d = new Date(m + '-01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
  const daysIn = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
  const grid = $('bk-grid'), calMsg = $('bk-cal-msg');

  async function loadMonth(m) {
    const seq = ++state.seq;
    state.month = m;
    renderCal();
    if (state.loaded[m]) return;
    calMsg.textContent = t.loading;
    const from = m === monthOf(today) ? today : m + '-01';
    const days = daysIn(m) - Number(from.slice(8)) + 1;
    const params = new URLSearchParams({ type: typeSel.value, pack: packSel.value, from, days: String(days), lang: C.lang });
    try {
      const r = await fetch('/api/slots?' + params);
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      if (seq !== state.seq) return;
      j.days.forEach(d => { if (d.slots.length) state.days[d.date] = d; });
      state.loaded[m] = true;
      renderCal();
    } catch (e) {
      if (seq === state.seq) calMsg.textContent = t.errDown;
    }
  }
  function renderCal() {
    const m = state.month;
    $('bk-month').textContent = new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m + '-15T12:00:00Z'));
    $('bk-mprev').disabled = m <= monthOf(today);
    $('bk-mnext').disabled = m >= monthOf(lastDay);
    grid.textContent = '';
    const wd = new Intl.DateTimeFormat(loc, { weekday: 'short', timeZone: 'UTC' });
    for (let i = 0; i < 7; i++) {   // weeks start on Monday (2024-01-01 was a Monday)
      const h = document.createElement('span'); h.className = 'wd'; h.textContent = wd.format(new Date(Date.UTC(2024, 0, 1 + i)));
      grid.appendChild(h);
    }
    const first = (new Date(m + '-01T12:00:00Z').getUTCDay() + 6) % 7;
    for (let i = 0; i < first; i++) grid.appendChild(document.createElement('span'));
    let free = 0;
    for (let d = 1; d <= daysIn(m); d++) {
      const day = `${m}-${pad(d)}`;
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = d; b.dataset.day = day;
      const ok = state.loaded[m] && !!state.days[day];
      if (ok) { b.className = 'free'; free++; } else b.disabled = true;
      if (day === today) b.classList.add('today');
      if (day === dateIn.value) { b.classList.add('sel'); b.setAttribute('aria-pressed', 'true'); }
      b.setAttribute('aria-label', new Intl.DateTimeFormat(loc, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z')));
      grid.appendChild(b);
    }
    if (state.loaded[m]) calMsg.textContent = !free ? t.noDay : dateIn.value
      ? t.chosen.replace('{d}', new Intl.DateTimeFormat(loc, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(dateIn.value + 'T12:00:00Z')))
      : t.pickDay;
  }
  grid.addEventListener('click', e => {
    const b = e.target.closest('button.free'); if (!b) return;
    dateIn.value = b.dataset.day; renderCal(); renderTimes();
  });
  $('bk-mprev').addEventListener('click', () => loadMonth(shiftMonth(state.month, -1)));
  $('bk-mnext').addEventListener('click', () => loadMonth(shiftMonth(state.month, 1)));

  // new session or package: forget the slots, start again from the first month with a free day
  async function resetSlots() {
    state.days = {}; state.loaded = {}; dateIn.value = '';
    renderTimes();
    let m = monthOf(today);
    for (let i = 0; i < 5; i++) {
      await loadMonth(m);
      if (!state.loaded[m]) return;
      const firstFree = Object.keys(state.days).filter(d => monthOf(d) === m).sort()[0];
      if (firstFree) { renderCal(); return; }   // show the month, but let the client pick the day herself
      if (m >= monthOf(lastDay)) return;
      m = shiftMonth(m, 1);
    }
  }
  function renderTimes() {
    const d = state.days[dateIn.value];
    const prev = timeSel.value;
    timeSel.textContent = '';
    if (!d) { timeSel.appendChild(opt('', t.pickDay)); timeSel.disabled = true; return; }
    d.slots.forEach(s => timeSel.appendChild(opt(s.t, s.label, s.t === prev)));
    timeSel.disabled = false;
  }

  // ---------- amounts and promo code
  const payMode = () => (document.querySelector('input[name="bk-pay"]:checked') || {}).value || 'deposit';
  const baseTotal = () => { const p = curPack(); return p ? p.price + ($('bk-video').checked && !p.videoIncluded ? C.video : 0) : 0; };
  // Express+ includes the Reel video: tick and lock the box
  function syncVideo() {
    const p = curPack(), box = $('bk-video');
    if (!p) return;
    if (p.videoIncluded) { box.dataset.was = box.dataset.was || (box.checked ? '1' : '0'); box.checked = true; box.disabled = true; }
    else if (box.disabled) { box.disabled = false; box.checked = box.dataset.was === '1'; delete box.dataset.was; }
  }
  function update() {
    const p = curPack(); if (!p) return;
    syncVideo();
    const base = baseTotal();
    const total = state.promo ? state.promo.total : base;
    const dep = Math.min(C.deposit, total);
    $('bk-video-price').textContent = p.videoIncluded ? t.videoFree : '+' + euro(C.video);
    $('bk-dep-amt').textContent = euro(dep);
    $('bk-full-amt').textContent = euro(total);
    $('bk-rest-info').textContent = `${t.payDepositInfo} (${euro(total - dep)})`;
    $('bk-total').textContent = euro(total);
    const bs = $('bk-base'); bs.hidden = total === base; bs.textContent = euro(base);
    $('bk-pack-info').textContent = p.info;
    $('bk-pay').textContent = t.payBtn.replace('{x}', payMode() === 'full' ? total : dep);
  }
  const promoMsg = (text, cls) => { const m = $('bk-promo-msg'); m.textContent = text; m.className = 'bk-hint ' + (cls || ''); };
  async function applyPromo(quiet) {
    const code = $('bk-promo').value.trim();
    if (!code) { state.promo = null; promoMsg(''); update(); return; }
    const params = new URLSearchParams({ code, type: typeSel.value, pack: packSel.value, video: $('bk-video').checked ? '1' : '0' });
    try {
      const r = await fetch('/api/promo?' + params);
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        state.promo = j;
        promoMsg(t.promoOk.replace('{c}', j.code).replace('{x}', euro(j.discount)), 'ok');
      } else {
        state.promo = null;
        if (!quiet || j.error) promoMsg(j.error === 'used' ? t.promoUsed : t.promoBad, 'bad');
      }
    } catch (e) { state.promo = null; promoMsg(t.errDown, 'bad'); }
    update();
  }
  $('bk-promo-go').addEventListener('click', () => applyPromo(false));
  $('bk-promo').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); applyPromo(false); } });
  $('bk-promo').addEventListener('input', () => { if (state.promo) { state.promo = null; promoMsg(''); update(); } });
  const refreshPromo = () => { if (state.promo) applyPromo(true); };

  typeSel.addEventListener('change', () => { fillPacks(); update(); refreshPromo(); resetSlots(); });
  packSel.addEventListener('change', () => { update(); refreshPromo(); resetSlots(); });
  $('bk-video').addEventListener('change', () => { update(); refreshPromo(); });
  document.querySelectorAll('input[name="bk-pay"]').forEach(r => r.addEventListener('change', update));

  // country code from the browser language
  (function () {
    const cc = $('bk-cc'); if (!cc) return;
    let region = '';
    try { region = ((navigator.languages && navigator.languages[0]) || navigator.language || '').split('-')[1] || ''; } catch (e) { /* ignore */ }
    const o = (region && cc.querySelector('option[data-cc="' + region.toUpperCase() + '"]')) || cc.querySelector('option[data-cc="' + (C.lang === 'en' ? 'GB' : 'FR') + '"]');
    if (o) cc.value = o.value;
  })();
  function phone() {
    let n = ($('bk-phone').value || '').trim().replace(/[^\d+ ]/g, '').replace(/\s+/g, ' ');
    if (!n) return '';
    if (n.startsWith('00')) n = '+' + n.slice(2);
    return n.startsWith('+') ? n : $('bk-cc').value + ' ' + n.replace(/^0+/, '');
  }

  // ---------- pay
  $('bk-pay').addEventListener('click', async () => {
    const err = $('bk-err'); err.textContent = '';
    const name = $('bk-name').value.trim(), email = $('bk-email').value.trim();
    if (!dateIn.value || !timeSel.value) { err.textContent = t.errSlot; return; }
    if (!name || !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) { err.textContent = t.errContact; return; }
    if (!$('bk-terms').checked) { err.textContent = t.errTerms; return; }
    const btn = $('bk-pay'); btn.disabled = true;
    try {
      const r = await fetch('/api/book', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        type: typeSel.value, pack: packSel.value, date: dateIn.value, time: timeSel.value, video: $('bk-video').checked, pay: payMode(),
        promo: state.promo ? state.promo.code : '',
        name, email, phone: phone(), notes: $('bk-notes').value.trim(), lang: C.lang, website: $('bk-website').value,
        terms: true, share: $('bk-share').checked,
      }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.url) { location.href = j.url; return; }
      if (j.error === 'taken') { err.textContent = t.errTaken; resetSlots(); }
      else if (j.error === 'promo_used' || j.error === 'promo_invalid') { err.textContent = j.error === 'promo_used' ? t.promoUsed : t.promoBad; state.promo = null; update(); }
      else if (j.error === 'bad_contact') err.textContent = t.errContact;
      else if (j.error === 'terms') err.textContent = t.errTerms;
      else err.textContent = t.errDown;
    } catch (e) { err.textContent = t.errDown; }
    btn.disabled = false;
  });

  // ---------- confirmation after Stripe
  async function showDone(id) {
    $('bk-form').hidden = true; $('bk-done').hidden = false;
    for (let i = 0; i < 20; i++) {
      try {
        const r = await fetch(`/api/booking?id=${encodeURIComponent(id)}&lang=${C.lang}`);
        const b = await r.json();
        if (b.status === 'paid') {
          $('bk-done-title').textContent = t.doneTitle;
          $('bk-done-lede').textContent = t.doneLede.replace('{n}', b.name || '');
          $('d-type').textContent = `${b.type} · ${b.pack}${b.video ? ' + Reel' : ''}`;
          $('d-date').textContent = `${b.date}, ${b.time}`;
          $('d-paid').textContent = euro(b.paid);
          $('d-rest').textContent = euro(b.rest);
          $('bk-sum').hidden = false; $('bk-next').hidden = false;
          const ics = $('bk-ics');
          ics.href = icsUrl(b); ics.download = 'melissa-photography-paris.ics'; ics.hidden = false;
          try {
            if (!sessionStorage.getItem('bk-conv-' + id)) {
              sessionStorage.setItem('bk-conv-' + id, '1');
              if (window.mpAnalytics && window.mpAnalytics.leadSent) window.mpAnalytics.leadSent((Number(b.paid) || 0) + (Number(b.rest) || 0), id);
            }
          } catch (e) { /* ignore */ }
          return;
        }
      } catch (e) { /* retry */ }
      await new Promise(res => setTimeout(res, 1500));
    }
  }
  function icsUrl(b) {
    // a small .ics file so the client can add the session to their own calendar
    if (!b.start || !b.end) return '#';
    const f = s => s.replace(/[-:]/g, '').replace(/\.\d+/, '');
    const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Melissa Photography Paris//Booking//EN', 'BEGIN:VEVENT',
      'UID:' + b.start + '@melissaphotographyparis.fr', 'DTSTAMP:' + f(new Date().toISOString()),
      'DTSTART:' + f(b.start), 'DTEND:' + f(b.end), 'SUMMARY:' + `${b.type} · Melissa Photography Paris`,
      'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    return 'data:text/calendar;charset=utf-8,' + encodeURIComponent(body);
  }

  if (q.get('b')) { showDone(q.get('b')); return; }
  if (q.get('cancel')) $('bk-cancel').hidden = false;
  fillPacks(); update(); resetSlots();
})();
