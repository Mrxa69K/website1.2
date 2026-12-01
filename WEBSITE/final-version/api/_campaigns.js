// Seasonal campaigns: on the first day of each one, the bot sends Melissa everything ready to use:
// an e-mail for her past clients (sent in one tap, with an unsubscribe link), an Instagram post,
// a story and a Google Business post. Dates are month-day in Paris time and repeat every year.
// Rule for every text: nothing invented, no long dash, no emoji in e-mails.

const page = {
  gift: { fr: '/fr/offrir-une-seance-photo-paris/', en: '/gift-photo-session-paris/', ar: '/ar/gift-photo-session-paris/' },
  couple: { fr: '/fr/photographe-couple-paris/', en: '/couple-photographer-paris/', ar: '/ar/couple-photographer-paris/' },
  proposal: { fr: '/fr/photographe-demande-en-mariage-paris/', en: '/proposal-photographer-paris/', ar: '/ar/proposal-photographer-paris/' },
  wedding: { fr: '/fr/photographe-mariage-paris/', en: '/wedding-photographer-paris/', ar: '/ar/wedding-photographer-paris/' },
};

const CAMPAIGNS = [
  {
    id: 'noel', name: 'Noël', start: '12-01', end: '12-20',
    email: {
      link: page.gift,
      fr: { subject: 'Une idée cadeau pour Noël', button: 'Offrir une séance', body: n => `Bonjour ${n},\n\nNoël approche, et si vous cherchez un cadeau qui a du sens, vous pouvez offrir une séance photo à quelqu'un que vous aimez : un couple, une maman, une amie, ou des amis qui se fiancent bientôt.\n\nLe bon cadeau est personnalisé avec son prénom et votre message, envoyé en PDF et valable 12 mois. Toutes mes séances peuvent être offertes, ou un montant libre.\n\nBelles fêtes,\nMelissa` },
      en: { subject: 'A Christmas gift idea', button: 'Gift a session', body: n => `Hi ${n},\n\nChristmas is coming, and if you are looking for a gift that really means something, you can offer a photo session to someone you love: a couple, a mother, a friend, or friends about to get engaged.\n\nThe gift voucher is personalised with their name and your message, sent as a PDF and valid for 12 months. Every session can be offered, or a free amount.\n\nHappy holidays,\nMelissa` },
      ar: { subject: 'فكرة هدية لعيد الميلاد', button: 'أهدوا جلسة', body: n => `مرحباً ${n}،\n\nتقترب الأعياد، وإذا كنتم تبحثون عن هدية لها معنى، يمكنكم إهداء جلسة تصوير لشخص تحبونه: زوجين، أم، صديقة، أو أصدقاء على وشك الخطوبة.\n\nقسيمة الهدية تحمل اسم الشخص ورسالتكم، تُرسل بصيغة PDF وصالحة لمدة 12 شهراً. يمكن إهداء كل جلساتي، أو مبلغ حر.\n\nأعياداً سعيدة،\nميليسا` },
    },
    instagram: 'Cette année, offrez un souvenir plutôt qu\'un objet 🎁\n\nUne séance photo à Paris pour un couple, une maman, une amie… Le bon cadeau est personnalisé avec son prénom et votre message, envoyé en PDF, valable 12 mois.\n\nToutes les séances peuvent être offertes, ou un montant libre. Lien en bio, réponse sous 24 h.',
    story: 'Idée cadeau de Noël : une séance photo à Paris. Bon cadeau en PDF, valable 12 mois. Lien en bio !',
    google: 'Offrez une séance photo pour Noël : couple, portrait, demande en mariage ou montant libre. Bon cadeau personnalisé en PDF, valable 12 mois, envoyé dès réception du paiement. Réponse sous 24 h.',
    tip: 'Épingle le post en haut de ton profil jusqu’au 20 décembre, et repartage la story chaque semaine.',
  },
  {
    id: 'fetes', name: 'Fêtes de fin d’année', start: '12-21', end: '12-31',
    instagram: 'Paris en décembre, c\'est les illuminations, l\'air froid et cette lumière dorée qui tombe dès 16 h ✨\n\nUne demande en mariage pendant les fêtes ? Je vous aide à choisir le lieu et l\'heure, je me fais passer pour une touriste et je capture le oui. Photos livrées en 24 h.\n\nDisponibilités entre Noël et le Nouvel An : écrivez-moi.',
    story: 'Une demande en mariage pendant les fêtes ? Il me reste quelques créneaux entre Noël et le Nouvel An.',
    google: 'Demande en mariage pendant les fêtes à Paris : je vous aide à choisir le lieu et l’heure, photos livrées en 24 h. Quelques créneaux disponibles entre Noël et le Nouvel An.',
    tip: 'Ne publie « quelques créneaux disponibles » que si c’est vrai. Sinon, garde seulement la première partie.',
  },
  {
    id: 'saint-valentin', name: 'Saint-Valentin', start: '01-20', end: '02-12',
    email: {
      link: page.gift,
      fr: { subject: 'Et pour la Saint-Valentin ?', button: 'Offrir une séance', body: n => `Bonjour ${n},\n\nLa Saint-Valentin arrive. Si vous cherchez une idée qui change des fleurs et du restaurant, une séance couple à Paris laisse des souvenirs pour longtemps, et elle peut aussi s'offrir en bon cadeau.\n\nJe vous aide à choisir le lieu et l'heure, et vos photos arrivent dans une galerie privée.\n\nÀ très vite,\nMelissa` },
      en: { subject: "And for Valentine's Day?", button: 'Gift a session', body: n => `Hi ${n},\n\nValentine's Day is coming. If you'd like something different from flowers and dinner, a couple session in Paris leaves memories that last, and it can be offered as a gift voucher too.\n\nI help you choose the spot and the time, and your photos arrive in a private gallery.\n\nSpeak soon,\nMelissa` },
      ar: { subject: 'وماذا عن عيد الحب؟', button: 'أهدوا جلسة', body: n => `مرحباً ${n}،\n\nيقترب عيد الحب. إذا كنتم تبحثون عن فكرة مختلفة عن الورود والعشاء، فجلسة تصوير للأزواج في باريس تترك ذكريات تدوم، ويمكن أيضاً إهداؤها بقسيمة هدية.\n\nأساعدكم في اختيار المكان والتوقيت، وتصلكم الصور في معرض خاص.\n\nإلى اللقاء قريباً،\nميليسا` },
    },
    instagram: 'Saint-Valentin à Paris 💕\n\nUne séance couple, une demande en mariage surprise, ou un bon cadeau à glisser dans une carte : c\'est le moment de réserver, les week-ends autour du 14 partent vite.\n\nLien en bio, réponse sous 24 h.',
    story: 'Saint-Valentin : séance couple, demande surprise ou bon cadeau. Réservez votre créneau, lien en bio.',
    google: 'Saint-Valentin à Paris : séance couple, demande en mariage surprise ou bon cadeau personnalisé. Photos dans une galerie privée, réponse sous 24 h.',
    tip: 'C’est la meilleure période pour une petite pub Google ou Instagram : 5 à 10 € par jour du 25 janvier au 10 février.',
  },
  {
    id: 'mariages', name: 'Saison des mariages', start: '03-01', end: '03-31',
    email: {
      link: page.wedding,
      fr: { subject: 'La saison des mariages arrive', button: 'Voir les formules mariage', body: n => `Bonjour ${n},\n\nLe printemps arrive, et avec lui la saison des mariages. Si un mariage se prépare pour vous ou pour vos proches, de la mairie à la journée complète, je serais ravie d'en faire partie.\n\nJe photographie aussi les mariages religieux et orientaux, en français, en anglais ou en arabe.\n\nBelle journée,\nMelissa` },
      en: { subject: 'Wedding season is coming', button: 'See wedding packages', body: n => `Hi ${n},\n\nSpring is coming, and with it wedding season. If a wedding is being planned, yours or a loved one's, from the town hall to the full day, I would love to be part of it.\n\nI also photograph religious and oriental weddings, in French, English or Arabic.\n\nHave a lovely day,\nMelissa` },
      ar: { subject: 'موسم الأعراس يقترب', button: 'باقات الأعراس', body: n => `مرحباً ${n}،\n\nيقترب الربيع ومعه موسم الأعراس. إذا كان هناك زفاف قيد التحضير، زفافكم أو زفاف أحد المقرّبين، من البلدية إلى اليوم الكامل، يسعدني أن أكون جزءاً منه.\n\nأصوّر أيضاً الأعراس الدينية والشرقية، بالعربية أو الفرنسية أو الإنجليزية.\n\nيوماً سعيداً،\nميليسا` },
    },
    instagram: 'La saison des mariages commence 🤍\n\nMairie, demi-journée ou journée complète, mariages religieux et orientaux : je photographie votre journée telle qu\'elle se passe, en français, anglais ou arabe.\n\nLes samedis de mai à septembre partent en premier. Lien en bio.',
    story: 'Mariage en 2027 ? Les samedis de mai à septembre partent en premier. Écrivez-moi !',
    google: 'Photographe de mariage à Paris et dans le 92 : mairie dès 250 €, demi-journée 500 €, journée complète 750 €. Mariages religieux et orientaux, en français, anglais et arabe.',
    tip: 'Tes anciennes clientes de demandes en mariage sont les meilleures cibles : elles préparent souvent leur mariage maintenant.',
  },
  {
    id: 'fete-des-meres', name: 'Fête des mères', start: '05-05', end: '05-29',
    email: {
      link: page.gift,
      fr: { subject: 'Une idée pour la fête des mères', button: 'Offrir une séance', body: n => `Bonjour ${n},\n\nLa fête des mères approche. Une séance portrait, ou une séance avec ses enfants, c'est un cadeau qu'elle gardera longtemps, et le bon cadeau est valable 12 mois.\n\nPersonnalisé avec son prénom et votre message, il est envoyé en PDF dès réception du paiement.\n\nBelle journée,\nMelissa` },
      en: { subject: "A Mother's Day idea", button: 'Gift a session', body: n => `Hi ${n},\n\nMother's Day is coming. A portrait session, or a session with her children, is a gift she will keep for a long time, and the voucher is valid for 12 months.\n\nPersonalised with her name and your message, it is sent as a PDF as soon as the payment arrives.\n\nHave a lovely day,\nMelissa` },
      ar: { subject: 'فكرة لعيد الأم', button: 'أهدوا جلسة', body: n => `مرحباً ${n}،\n\nيقترب عيد الأم. جلسة بورتريه، أو جلسة مع أبنائها، هدية ستحتفظ بها طويلاً، والقسيمة صالحة لمدة 12 شهراً.\n\nتحمل اسمها ورسالتكم، وتُرسل بصيغة PDF فور وصول الدفع.\n\nيوماً سعيداً،\nميليسا` },
    },
    instagram: 'Fête des mères : offrez-lui un vrai moment 🌷\n\nUne séance portrait à Paris, seule ou avec ses enfants. Bon cadeau personnalisé en PDF, valable 12 mois.\n\nLien en bio, réponse sous 24 h.',
    story: 'Fête des mères : offrez une séance photo. Bon cadeau en PDF, lien en bio.',
    google: 'Fête des mères : offrez une séance portrait à Paris, seule ou en famille. Bon cadeau personnalisé en PDF, valable 12 mois.',
    tip: 'En France, la fête des mères tombe le dernier dimanche de mai (ou début juin les années de Pentecôte) : vérifie la date de l’année.',
  },
  {
    id: 'ete', name: 'Été à Paris', start: '06-01', end: '06-30',
    instagram: 'L\'été à Paris, c\'est la lumière dorée jusqu\'à 22 h ☀️\n\nDemande en mariage, séance couple ou portrait : on choisit ensemble le lieu et l\'heure, loin de la foule. Vous êtes de passage ? On organise tout par message avant votre arrivée.\n\nLien en bio.',
    story: 'De passage à Paris cet été ? Demande, couple ou portrait : on organise tout par message. Lien en bio.',
    google: 'Séance photo à Paris cet été : demande en mariage, couple ou portrait. Organisation par message avant votre voyage, photos de demande livrées en 24 h.',
    tip: 'L’été, beaucoup de touristes cherchent en anglais : pense à publier aussi une version anglaise du post.',
  },
];

// Paris date as "MM-DD" and year
function parisToday(d = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const g = t => p.find(x => x.type === t).value;
  return { md: `${g('month')}-${g('day')}`, year: Number(g('year')) };
}
const inWindow = (c, md) => (c.start <= c.end ? md >= c.start && md <= c.end : md >= c.start || md <= c.end);
const active = (d) => { const { md } = parisToday(d); return CAMPAIGNS.find(c => inWindow(c, md)) || null; };
const startingToday = (d) => { const { md } = parisToday(d); return CAMPAIGNS.find(c => c.start === md) || null; };
function next(d) {
  const { md } = parisToday(d);
  const sorted = [...CAMPAIGNS].sort((a, b) => (a.start < b.start ? -1 : 1));
  return sorted.find(c => c.start > md) || sorted[0];
}
// one key per campaign and season, so a client never receives the same campaign twice in a year
function keyOf(c, d) {
  const { md, year } = parisToday(d);
  return `${c.id}-${c.start > c.end && md <= c.end ? year - 1 : year}`;
}
const byId = id => CAMPAIGNS.find(c => c.id === id) || null;
const fmtStart = c => { const [m, d] = c.start.split('-').map(Number); return new Date(Date.UTC(2027, m - 1, d)).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' }); };

module.exports = { CAMPAIGNS, active, startingToday, next, keyOf, byId, fmtStart, parisToday };
