// Online booking page: loads free slots from /api/slots, sends the booking to /api/book (Stripe Checkout),
// and shows the confirmation after payment (?b=<booking id>).
(function () {
  const C = window.BOOKING;
  if (!C) return;
  const t = C.t, $ = id => document.getElementById(id);
  const euro = x => C.euro.replace('{x}', x);
  const q = new URLSearchParams(location.search);
  const state = { from: null, days: [] };

  function opt(value, label, selected) {
    const o = document.createElement('option');
    o.value = value; o.textContent = label; if (selected) o.selected = true;
    return o;
  }
  const typeSel = $('bk-type'), packSel = $('bk-pack'), dateSel = $('bk-date'), timeSel = $('bk-time');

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

  // ---------- slots
  async function loadSlots(more) {
    dateSel.disabled = timeSel.disabled = true;
    if (!more) { state.days = []; state.from = null; dateSel.textContent = ''; dateSel.appendChild(opt('', t.loading)); timeSel.textContent = ''; }
    const params = new URLSearchParams({ type: typeSel.value, pack: packSel.value, days: '21', lang: C.lang });
    if (state.from) params.set('from', state.from);
    try {
      const r = await fetch('/api/slots?' + params);
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      state.days = state.days.concat(j.days.filter(d => d.slots.length));
      const last = j.days[j.days.length - 1];
      if (last) { const d = new Date(last.date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); state.from = d.toISOString().slice(0, 10); }
      renderDates(more);
    } catch (e) {
      dateSel.textContent = ''; dateSel.appendChild(opt('', t.errDown));
    }
  }
  function renderDates(keep) {
    const prev = keep ? dateSel.value : '';
    dateSel.textContent = '';
    if (!state.days.length) dateSel.appendChild(opt('', t.none));
    state.days.forEach(d => dateSel.appendChild(opt(d.date, d.label, d.date === prev)));
    dateSel.appendChild(opt('__more', '+ ' + t.more));
    dateSel.disabled = false;
    if (!state.days.length) { timeSel.textContent = ''; timeSel.disabled = true; return; }
    renderTimes();
  }
  function renderTimes() {
    const d = state.days.find(x => x.date === dateSel.value);
    const prev = timeSel.value;
    timeSel.textContent = '';
    if (!d) { timeSel.disabled = true; return; }
    d.slots.forEach(s => timeSel.appendChild(opt(s.t, s.label, s.t === prev)));
    timeSel.disabled = false;
  }

  // ---------- amounts
  const payMode = () => (document.querySelector('input[name="bk-pay"]:checked') || {}).value || 'deposit';
  function update() {
    const p = curPack(); if (!p) return;
    const total = p.price + ($('bk-video').checked ? C.video : 0);
    const dep = Math.min(C.deposit, total);
    $('bk-video-price').textContent = '+' + euro(C.video);
    $('bk-dep-amt').textContent = euro(dep);
    $('bk-full-amt').textContent = euro(total);
    $('bk-rest-info').textContent = `${t.payDepositInfo} (${euro(total - dep)})`;
    $('bk-total').textContent = euro(total);
    $('bk-pack-info').textContent = p.info;
    $('bk-pay').textContent = t.payBtn.replace('{x}', payMode() === 'full' ? total : dep);
  }

  typeSel.addEventListener('change', () => { fillPacks(); update(); loadSlots(false); });
  packSel.addEventListener('change', () => { update(); loadSlots(false); });
  dateSel.addEventListener('change', () => {
    if (dateSel.value === '__more') { const keep = state.days.length ? state.days[state.days.length - 1].date : ''; loadSlots(true).then(() => { if (keep) { dateSel.value = keep; renderTimes(); } }); return; }
    renderTimes();
  });
  $('bk-video').addEventListener('change', update);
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
    if (!dateSel.value || dateSel.value === '__more' || !timeSel.value) { err.textContent = t.errSlot; return; }
    if (!name || !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) { err.textContent = t.errContact; return; }
    const btn = $('bk-pay'); btn.disabled = true;
    try {
      const r = await fetch('/api/book', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        type: typeSel.value, pack: packSel.value, date: dateSel.value, time: timeSel.value, video: $('bk-video').checked, pay: payMode(),
        name, email, phone: phone(), notes: $('bk-notes').value.trim(), lang: C.lang, website: $('bk-website').value,
      }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.url) { location.href = j.url; return; }
      if (j.error === 'taken') { err.textContent = t.errTaken; loadSlots(false); }
      else if (j.error === 'bad_contact') err.textContent = t.errContact;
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
              if (window.mpAnalytics && window.mpAnalytics.leadSent) window.mpAnalytics.leadSent();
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
  fillPacks(); update(); loadSlots(false);
})();
