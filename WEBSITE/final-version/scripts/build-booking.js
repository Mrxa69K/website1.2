#!/usr/bin/env node
// Builds the online booking page in 3 languages:
//   /fr/reserver/   /book/   /ar/book/
// The page logic is in js/booking.js; the catalogue and prices live in api/_booking.js.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const SITE = 'https://www.melissaphotographyparis.fr';
const { CATALOG, VIDEO, DEPOSIT } = require('../api/_booking.js');

// country codes: same list as the order form
const tpl = fs.readFileSync(path.join(__dirname, 'shop-template.html'), 'utf8');
const ccOptions = (tpl.match(/<select id="o-cc"[^>]*>([\s\S]*?)<\/select>/) || [])[1] || '<option value="+33" data-cc="FR">+33</option>';

const T = {
  fr: {
    termsPath: '/fr/conditions-reservation/', termsAccept: "J'ai lu et j'accepte les {link}", termsLink: 'conditions de réservation', shareOk: "J'accepte que quelques photos de ma séance soient partagées sur le site et Instagram (facultatif)", errTerms: 'Merci d’accepter les conditions de réservation.',
    path: '/fr/reserver/', lang: 'fr', dir: 'ltr', home: '/fr/',
    title: 'Réserver une séance photo à Paris en ligne · Melissa Photography',
    desc: 'Réservez en ligne votre demande en mariage, séance couple, portrait ou séance famille à Paris : créneaux libres en direct, paiement sécurisé par Stripe.',
    h1: 'Réserver votre séance', lede: 'Choisissez votre séance et un créneau libre, puis réglez un acompte ou la totalité en ligne.',
    step1: 'Votre séance', step2: 'Vos coordonnées', step3: 'Paiement',
    type: 'Séance', pack: 'Formule', date: 'Date', time: 'Heure', loading: 'Chargement des créneaux…', none: 'Aucun créneau libre sur ces dates', more: 'Voir plus de dates',
    sparkleNote: 'À la nuit tombée, la tour Eiffel scintille 5 minutes au début de chaque heure.', sunsetNote: 'Le créneau du coucher du soleil donne la lumière la plus douce.',
    videoFree: 'Offerte avec Express+', video: 'Ajouter une vidéo Reel', videoInfo: '15 à 30 secondes, au format vertical, livrée sous une semaine.',
    name: 'Vos prénoms', namePh: 'Ex. Mark et Huriya', email: 'E-mail', wa: 'WhatsApp', waPh: 'Numéro', notes: 'Un mot sur votre projet (facultatif)', notesPh: 'Lieu souhaité, surprise ou non, nombre de personnes…',
    payDeposit: 'Acompte', payDepositInfo: 'Le reste se règle sur place', payFull: 'Tout payer', payFullInfo: 'Plus rien à prévoir le jour J',
    promoPh: 'Code promo', promoBtn: 'Appliquer', promoOk: 'Code {c} appliqué : -{x}', promoBad: 'Ce code n’est pas valide.', promoUsed: 'Ce code a déjà été utilisé.', noDay: 'Aucun créneau libre ce mois-ci.', pickDay: 'Choisissez un jour dans le calendrier.', chosen: 'Date choisie : {d}', prevM: 'Mois précédent', nextM: 'Mois suivant',
    total: 'Total', payBtn: 'Payer {x} € avec Stripe', payNote: 'Carte, Apple Pay ou Google Pay. Paiement sécurisé par Stripe.',
    other: "Un mariage, un événement ou une demande avec décoration ? Écrivez-moi pour un devis.", otherLink: '/fr/#shop',
    errContact: 'Indiquez vos prénoms et un e-mail valide.', errSlot: 'Choisissez une date et une heure.', errTaken: 'Ce créneau vient d’être réservé. Choisissez-en un autre.', errDown: 'La réservation en ligne est momentanément indisponible. Écrivez-moi via le formulaire de contact.',
    doneTitle: "C'est réservé !", doneWait: 'Paiement en cours de confirmation…', doneLede: 'Merci {n}. Votre paiement est bien reçu et un e-mail de confirmation vient de partir.',
    dType: 'Séance', dDate: 'Date', dPaid: 'Payé', dRest: 'Reste sur place', doneNext: 'Je vous écris sur WhatsApp sous 24 h pour convenir du lieu exact et de notre signal discret.', addCal: 'Ajouter à mon calendrier', back: 'Retour au site',
    cancelled: 'Le paiement a été annulé et le créneau est de nouveau libre. Vous pouvez recommencer quand vous voulez.',
    euro: x => `${x} €`, from: 'dès',
  },
  en: {
    termsPath: '/booking-terms/', termsAccept: 'I have read and accept the {link}', termsLink: 'booking terms', shareOk: 'I agree that a few photos from my session may be shared on the website and Instagram (optional)', errTerms: 'Please accept the booking terms.',
    path: '/book/', lang: 'en', dir: 'ltr', home: '/',
    title: 'Book a Photo Session in Paris Online · Melissa Photography',
    desc: 'Book your surprise proposal, couple session, portrait or family shoot in Paris online: live free slots, secure payment with Stripe.',
    h1: 'Book your session', lede: 'Pick your session and a free slot, then pay a deposit or the full amount online.',
    step1: 'Your session', step2: 'Your details', step3: 'Payment',
    type: 'Session', pack: 'Package', date: 'Date', time: 'Time', loading: 'Loading free slots…', none: 'No free slot on these dates', more: 'Show more dates',
    sparkleNote: 'After dark, the Eiffel Tower sparkles for 5 minutes at the start of every hour.', sunsetNote: 'The sunset slot gives the softest light.',
    videoFree: 'Included with Express+', video: 'Add a Reel video', videoInfo: '15 to 30 seconds, vertical format, delivered within a week.',
    name: 'Your first names', namePh: 'E.g. Mark and Huriya', email: 'E-mail', wa: 'WhatsApp', waPh: 'Number', notes: 'A word about your plans (optional)', notesPh: 'Preferred spot, surprise or not, number of people…',
    payDeposit: 'Deposit', payDepositInfo: 'The rest is paid on the day', payFull: 'Pay in full', payFullInfo: 'Nothing left to pay on the day',
    promoPh: 'Promo code', promoBtn: 'Apply', promoOk: 'Code {c} applied: -{x}', promoBad: 'This code is not valid.', promoUsed: 'This code has already been used.', noDay: 'No free slot this month.', pickDay: 'Pick a day in the calendar.', chosen: 'Selected date: {d}', prevM: 'Previous month', nextM: 'Next month',
    total: 'Total', payBtn: 'Pay €{x} with Stripe', payNote: 'Card, Apple Pay or Google Pay. Secure payment by Stripe.',
    other: 'A wedding, an event or a proposal with decoration? Write to me for a quote.', otherLink: '/#shop',
    errContact: 'Please enter your first names and a valid e-mail.', errSlot: 'Please choose a date and a time.', errTaken: 'This slot was just booked. Please choose another one.', errDown: 'Online booking is unavailable right now. Please write to me through the contact form.',
    doneTitle: "You're booked!", doneWait: 'Confirming your payment…', doneLede: 'Thank you {n}. Your payment is received and a confirmation e-mail is on its way.',
    dType: 'Session', dDate: 'Date', dPaid: 'Paid', dRest: 'Left to pay on the day', doneNext: 'I will message you on WhatsApp within 24 hours to agree on the exact spot and our discreet signal.', addCal: 'Add to my calendar', back: 'Back to the website',
    cancelled: 'The payment was cancelled and the slot is free again. You can start over whenever you like.',
    euro: x => `€${x}`, from: 'from',
  },
  ar: {
    termsPath: '/ar/booking-terms/', termsAccept: 'قرأت وأوافق على {link}', termsLink: 'شروط الحجز', shareOk: 'أوافق على مشاركة بعض صور جلستي على الموقع وإنستغرام (اختياري)', errTerms: 'يرجى الموافقة على شروط الحجز.',
    path: '/ar/book/', lang: 'ar', dir: 'rtl', home: '/ar/',
    title: 'احجزوا جلسة تصوير في باريس عبر الإنترنت · ميليسا للتصوير',
    desc: 'احجزوا عبر الإنترنت جلسة طلب الزواج أو جلسة الزوجين أو البورتريه أو العائلة في باريس: مواعيد متاحة مباشرة ودفع آمن عبر Stripe.',
    h1: 'احجزوا جلستكم', lede: 'اختاروا الجلسة وموعداً متاحاً، ثم ادفعوا عربوناً أو المبلغ كاملاً عبر الإنترنت.',
    step1: 'الجلسة', step2: 'معلوماتكم', step3: 'الدفع',
    type: 'الجلسة', pack: 'الباقة', date: 'التاريخ', time: 'الساعة', loading: 'جارٍ تحميل المواعيد…', none: 'لا توجد مواعيد متاحة في هذه الأيام', more: 'عرض مواعيد أخرى',
    sparkleNote: 'بعد حلول الظلام، يتلألأ برج إيفل 5 دقائق في بداية كل ساعة.', sunsetNote: 'موعد غروب الشمس يمنح أجمل ضوء.',
    videoFree: 'مجاني مع إكسبرس+', video: 'إضافة فيديو ريل', videoInfo: 'من 15 إلى 30 ثانية، بصيغة عمودية، يُسلَّم خلال أسبوع.',
    name: 'أسماؤكم', namePh: 'مثلاً: مارك وحورية', email: 'البريد الإلكتروني', wa: 'واتساب', waPh: 'الرقم', notes: 'كلمة عن مشروعكم (اختياري)', notesPh: 'المكان المفضل، مفاجأة أم لا، عدد الأشخاص…',
    payDeposit: 'عربون', payDepositInfo: 'يُدفع الباقي يوم الجلسة', payFull: 'الدفع الكامل', payFullInfo: 'لا شيء للدفع يوم الجلسة',
    promoPh: 'رمز الخصم', promoBtn: 'تطبيق', promoOk: 'تم تطبيق الرمز {c}: -{x}', promoBad: 'هذا الرمز غير صالح.', promoUsed: 'تم استخدام هذا الرمز من قبل.', noDay: 'لا توجد مواعيد متاحة هذا الشهر.', pickDay: 'اختاروا يوماً من التقويم.', chosen: 'التاريخ المختار: {d}', prevM: 'الشهر السابق', nextM: 'الشهر التالي',
    total: 'المجموع', payBtn: 'ادفعوا {x} € عبر Stripe', payNote: 'بطاقة بنكية أو Apple Pay أو Google Pay. دفع آمن عبر Stripe.',
    other: 'عرس أو مناسبة أو طلب زواج مع تزيين؟ راسلوني للحصول على عرض سعر.', otherLink: '/ar/#shop',
    errContact: 'يرجى كتابة الأسماء وبريد إلكتروني صحيح.', errSlot: 'يرجى اختيار التاريخ والساعة.', errTaken: 'تم حجز هذا الموعد للتو. يرجى اختيار موعد آخر.', errDown: 'الحجز عبر الإنترنت غير متاح حالياً. راسلوني عبر نموذج التواصل.',
    doneTitle: 'تم الحجز!', doneWait: 'جارٍ تأكيد الدفع…', doneLede: 'شكراً {n}. وصلني الدفع وأُرسل إليكم بريد التأكيد.',
    dType: 'الجلسة', dDate: 'التاريخ', dPaid: 'المدفوع', dRest: 'الباقي يوم الجلسة', doneNext: 'سأتواصل معكم عبر واتساب خلال 24 ساعة لنتفق على المكان بالضبط.', addCal: 'إضافة إلى التقويم', back: 'العودة إلى الموقع',
    cancelled: 'تم إلغاء الدفع وأصبح الموعد متاحاً من جديد. يمكنكم المحاولة متى شئتم.',
    euro: x => `${x} €`, from: 'ابتداءً من',
  },
};

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function page(L) {
  const lang = L.lang;
  const catalog = {};
  for (const [k, t] of Object.entries(CATALOG)) {
    catalog[k] = { name: t.name[lang], sparkle: t.plan === 'proposal', packs: Object.entries(t.packs).map(([pk, p]) => ({ id: pk, name: p.name[lang], info: p.info[lang], price: p.price, videoIncluded: !!p.videoIncluded })) };
  }
  const cfg = { lang, video: VIDEO, deposit: DEPOSIT, catalog,
    t: Object.fromEntries(Object.entries(L).filter(([k, v]) => typeof v === 'string')),
    euro: L.euro('{x}') };
  const alt = Object.values(T).map(o => `<link rel="alternate" hreflang="${o.lang}" href="${SITE}${o.path}">`).join('\n') + `\n<link rel="alternate" hreflang="x-default" href="${SITE}/book/">`;
  return `<!doctype html>
<html lang="${lang}" dir="${L.dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(L.title)}</title>
<meta name="description" content="${esc(L.desc)}">
<meta name="theme-color" content="#f6c3cf">
<link rel="canonical" href="${SITE}${L.path}">
${alt}
<meta property="og:title" content="${esc(L.title)}">
<meta property="og:description" content="${esc(L.desc)}">
<meta property="og:image" content="${SITE}/images/email/proposal-bir-hakeim-night.jpg">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400..700;1,9..144,400..700&amp;family=Inter:wght@400;500;600&amp;display=swap">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orestbida/cookieconsent@3.1.0/dist/cookieconsent.css">
<link rel="stylesheet" href="/css/booking.css?v=3">
<script>try { localStorage.setItem('shop-lang', '${lang}'); } catch (e) {}</script>
</head>
<body>
<header class="bk-top"><a href="${L.home}" class="bk-brand">Melissa Photography Paris</a></header>
<main class="bk">
  <section id="bk-form">
    <h1>${esc(L.h1)}</h1>
    <p class="bk-lede">${esc(L.lede)}</p>
    <p class="bk-msg" id="bk-cancel" hidden>${esc(L.cancelled)}</p>

    <h2>${esc(L.step1)}</h2>
    <label>${esc(L.type)}<select id="bk-type"></select></label>
    <label>${esc(L.pack)}<select id="bk-pack"></select><span class="bk-hint" id="bk-pack-info"></span></label>
    <p class="bk-lbl" id="bk-date-lbl">${esc(L.date)}</p>
    <div class="bk-cal" role="group" aria-labelledby="bk-date-lbl">
      <div class="bk-cal-head">
        <button type="button" class="bk-cal-nav" id="bk-mprev" aria-label="${esc(L.prevM)}">&lsaquo;</button>
        <strong id="bk-month"></strong>
        <button type="button" class="bk-cal-nav" id="bk-mnext" aria-label="${esc(L.nextM)}">&rsaquo;</button>
      </div>
      <div class="bk-cal-grid" id="bk-grid"></div>
      <p class="bk-cal-msg" id="bk-cal-msg">${esc(L.loading)}</p>
    </div>
    <input type="hidden" id="bk-date">
    <label>${esc(L.time)}<select id="bk-time" disabled><option>${esc(L.pickDay)}</option></select></label>
    <p class="bk-hint" id="bk-slot-note"></p>
    <label class="bk-check"><input type="checkbox" id="bk-video"><span><b>${esc(L.video)}</b><small>${esc(L.videoInfo)}</small></span><em id="bk-video-price"></em></label>

    <h2>${esc(L.step2)}</h2>
    <label>${esc(L.name)}<input id="bk-name" autocomplete="name" maxlength="120" placeholder="${esc(L.namePh)}"></label>
    <label>${esc(L.email)}<input id="bk-email" type="email" autocomplete="email" maxlength="200"></label>
    <label for="bk-phone">${esc(L.wa)}</label>
    <div class="bk-phone"><select id="bk-cc" aria-label="${esc(L.wa)}">${ccOptions}</select><input id="bk-phone" type="tel" autocomplete="tel-national" maxlength="30" placeholder="${esc(L.waPh)}"></div>
    <label>${esc(L.notes)}<textarea id="bk-notes" rows="3" maxlength="1500" placeholder="${esc(L.notesPh)}"></textarea></label>
    <input id="bk-website" class="bk-hp" tabindex="-1" autocomplete="off" aria-hidden="true">

    <h2>${esc(L.step3)}</h2>
    <label class="bk-radio"><input type="radio" name="bk-pay" value="deposit" checked><span><b>${esc(L.payDeposit)}</b><small id="bk-rest-info">${esc(L.payDepositInfo)}</small></span><em id="bk-dep-amt"></em></label>
    <label class="bk-radio"><input type="radio" name="bk-pay" value="full"><span><b>${esc(L.payFull)}</b><small>${esc(L.payFullInfo)}</small></span><em id="bk-full-amt"></em></label>

    <div class="bk-promo"><input id="bk-promo" autocomplete="off" autocapitalize="characters" maxlength="40" placeholder="${esc(L.promoPh)}" aria-label="${esc(L.promoPh)}"><button type="button" id="bk-promo-go">${esc(L.promoBtn)}</button></div>
    <p class="bk-hint" id="bk-promo-msg" role="status"></p>
    <div class="bk-total"><span>${esc(L.total)}</span><span><s id="bk-base" hidden></s> <strong id="bk-total"></strong></span></div>
    <label class="bk-check"><input type="checkbox" id="bk-terms"><span>${L.termsAccept.split('{link}').map(esc).join(`<a href="${L.termsPath}" target="_blank" rel="noopener">${esc(L.termsLink)}</a>`)}</span></label>
    <label class="bk-check"><input type="checkbox" id="bk-share"><span><small>${esc(L.shareOk)}</small></span></label>
    <p class="bk-err" id="bk-err" role="alert"></p>
    <button type="button" class="bk-btn" id="bk-pay"></button>
    <p class="bk-hint bk-center">${esc(L.payNote)}</p>
    <p class="bk-other"><a href="${L.otherLink}">${esc(L.other)}</a></p>
  </section>

  <section id="bk-done" hidden>
    <div class="bk-ok" aria-hidden="true"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>
    <h1 id="bk-done-title">${esc(L.doneWait)}</h1>
    <p class="bk-lede" id="bk-done-lede"></p>
    <dl class="bk-sum" id="bk-sum" hidden>
      <div><dt>${esc(L.dType)}</dt><dd id="d-type"></dd></div>
      <div><dt>${esc(L.dDate)}</dt><dd id="d-date"></dd></div>
      <div><dt>${esc(L.dPaid)}</dt><dd id="d-paid"></dd></div>
      <div><dt>${esc(L.dRest)}</dt><dd id="d-rest"></dd></div>
    </dl>
    <p class="bk-lede" id="bk-next" hidden>${esc(L.doneNext)}</p>
    <a class="bk-btn bk-btn-ghost" id="bk-ics" hidden href="#">${esc(L.addCal)}</a>
    <p class="bk-center"><a href="${L.home}">${esc(L.back)}</a></p>
  </section>
</main>
<script>window.BOOKING = ${JSON.stringify(cfg).replace(/</g, '\\u003c')};</script>
<script src="/js/booking.js?v=6" defer></script>
<script defer src="https://cdn.jsdelivr.net/gh/orestbida/cookieconsent@3.1.0/dist/cookieconsent.umd.js"></script>
<script src="/js/analytics.js?v=5" defer></script>
<script src="/js/cookieconsent-config.js" type="module"></script>
</body>
</html>
`;
}

for (const L of Object.values(T)) {
  const out = path.join(ROOT, L.path, 'index.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, page(L));
  console.log('wrote', L.path);
}

// ---------------------------------------------------------------- booking terms
// One page per language, linked from the checkbox the client ticks before paying.
const TERMS = {
  fr: { path: '/fr/conditions-reservation/', title: 'Conditions de réservation · Melissa Photography Paris', h1: 'Conditions de réservation', updated: 'Mise à jour : 29 décembre 2026', back: 'Retour à la réservation', items: [
    ['Acompte', "L'acompte bloque la date et l'heure de votre séance. Il n'est pas remboursable en cas d'annulation de votre part moins de 48 h avant la séance."],
    ['Report', 'Vous pouvez reporter votre séance une fois, sans frais, au moins 24 h avant, selon mes disponibilités.'],
    ['Météo', 'En cas de forte pluie, nous reportons la séance ou changeons de lieu, sans frais.'],
    ['Retard', "La séance se termine à l'heure prévue, même en cas de retard de votre part."],
    ['Dépassement', 'Le temps supplémentaire demandé sur place est facturé 50 € par demi-heure commencée.'],
    ['Livraison', 'Les photos retouchées sont livrées sous 24 h à 5 jours selon la formule, dans une galerie privée en ligne.'],
    ['Solde', 'Le solde se règle sur place à la fin de la séance. Les photos sont livrées après paiement complet.'],
    ["Droit à l'image", "Je ne publie aucune photo de votre séance sans votre accord. Vous pouvez donner cet accord en cochant la case prévue lors de la réservation, ou plus tard par écrit."],
    ['Fichiers RAW', 'Les fichiers bruts (RAW) ne sont pas inclus. Ils peuvent être fournis sur demande, avec supplément.'],
  ] },
  en: { path: '/booking-terms/', title: 'Booking terms · Melissa Photography Paris', h1: 'Booking terms', updated: 'Updated: 29 December 2026', back: 'Back to booking', items: [
    ['Deposit', 'The deposit secures the date and time of your session. It is not refundable if you cancel less than 48 hours before the session.'],
    ['Rescheduling', 'You can reschedule your session once, free of charge, at least 24 hours before, depending on my availability.'],
    ['Weather', 'In case of heavy rain, we reschedule or change location, at no extra cost.'],
    ['Late arrival', 'The session ends at the planned time, even if you arrive late.'],
    ['Extra time', 'Extra time requested on the day is charged €50 per half hour started.'],
    ['Delivery', 'Edited photos are delivered within 24 hours to 5 days depending on the package, in a private online gallery.'],
    ['Balance', 'The balance is paid on the day, at the end of the session. Photos are delivered once paid in full.'],
    ['Image rights', 'I never publish photos from your session without your consent. You can give it by ticking the box when booking, or later in writing.'],
    ['RAW files', 'Unedited RAW files are not included. They can be provided on request, for an extra fee.'],
  ] },
  ar: { path: '/ar/booking-terms/', title: 'شروط الحجز · Melissa Photography Paris', h1: 'شروط الحجز', updated: 'آخر تحديث: 29 ديسمبر 2026', back: 'العودة إلى الحجز', items: [
    ['العربون', 'العربون يثبّت تاريخ وموعد جلستكم، ولا يُسترد في حال الإلغاء قبل أقل من 48 ساعة من موعد الجلسة.'],
    ['تغيير الموعد', 'يمكنكم تغيير موعد الجلسة مرة واحدة مجاناً، قبل 24 ساعة على الأقل، حسب المواعيد المتاحة.'],
    ['الطقس', 'في حال الأمطار الغزيرة، نؤجل الجلسة أو نغيّر المكان بدون أي رسوم.'],
    ['التأخير', 'تنتهي الجلسة في الموعد المحدد حتى في حال تأخركم.'],
    ['الوقت الإضافي', 'الوقت الإضافي المطلوب في يوم الجلسة يُحتسب 50 € لكل نصف ساعة.'],
    ['التسليم', 'تُسلَّم الصور المعدّلة خلال 24 ساعة إلى 5 أيام حسب الباقة، في معرض خاص عبر الإنترنت.'],
    ['المبلغ المتبقي', 'يُدفع المبلغ المتبقي في نهاية الجلسة، وتُسلَّم الصور بعد الدفع الكامل.'],
    ['حق الصورة', 'لا أنشر أي صورة من جلستكم بدون موافقتكم. يمكنكم إعطاء الموافقة عبر الخانة المخصصة عند الحجز، أو لاحقاً كتابياً.'],
    ['ملفات RAW', 'الملفات الخام (RAW) غير مشمولة، ويمكن تقديمها عند الطلب مقابل رسوم إضافية.'],
  ] },
};
for (const [lang, P] of Object.entries(TERMS)) {
  const html = `<!DOCTYPE html>
<html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(P.title)}</title>
<meta name="robots" content="noindex">
<link rel="canonical" href="${SITE}${P.path}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400..700&amp;family=Inter:wght@400;500;600&amp;display=swap">
<link rel="stylesheet" href="/css/booking.css?v=3">
</head>
<body>
<header class="bk-top"><a href="${T[lang].home}" class="bk-brand">Melissa Photography Paris</a></header>
<main class="bk">
  <h1>${esc(P.h1)}</h1>
  <p class="bk-hint">${esc(P.updated)}</p>
  <ol class="bk-terms">
${P.items.map(([h, t]) => `    <li><h2>${esc(h)}</h2><p>${esc(t)}</p></li>`).join('\n')}
  </ol>
  <p class="bk-center"><a href="${T[lang].path}">${esc(P.back)}</a></p>
</main>
</body>
</html>
`;
  const out = path.join(ROOT, P.path, 'index.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  console.log('wrote', P.path);
}
