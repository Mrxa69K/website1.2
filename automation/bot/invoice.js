// Turns an invoice drafted on Telegram (table bot_invoices) into a PDF in the colours of the site,
// printed by the Chrome that comes with the GitHub runner. Melissa's details (name, address,
// SIREN, IBAN) come from the table bot_settings: nothing personal is written in this public repo.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const br = s => esc(s).replace(/\n/g, '<br>');
const eur = n => Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const longDate = d => new Date(d + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });

function html(inv, s, logoPath) {
  const items = Array.isArray(inv.items) ? inv.items : [];
  const rows = items.map(i => `<tr><td><b>${esc(i.desc)}</b>${i.detail ? `<br>${br(i.detail)}` : ''}</td><td class="r">${esc(i.qty || 1)}</td><td class="r">${eur(i.unit)}</td><td class="r">${eur((i.qty || 1) * i.unit)}</td></tr>`).join('');
  const total = items.reduce((a, i) => a + (i.qty || 1) * i.unit, 0);
  const me = [`<b>${esc(s.legal_name || '')}, EI</b>`, esc(s.trade_name || 'Melissa Photography Paris'), br(s.address || ''), s.siren ? `SIREN : ${esc(s.siren)}` : '', esc(s.email || '')].filter(Boolean).join('<br>');
  const [first, ...rest] = String(inv.client_block || inv.client).split('\n');
  const client = [`<b>${esc(first)}</b>`, ...rest.map(esc)].join('<br>');
  const bank = s.iban ? `<p style="margin-top:2mm"><b>IBAN :</b> ${esc(s.iban)}<br><b>BIC :</b> ${esc(s.bic || '')}<br><b>Titulaire :</b> ${esc(s.legal_name || '')}</p>` : '';
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,600;9..144,700&display=swap" rel="stylesheet">
<style>
:root{--navy:#1f3a4d;--sky:#7ab8cb;--pink:#f6c3cf;--rose:#a83a5a;--deep:#e58aa2;--butter:#f5d67f;--cream:#fffaf1}
@page{size:A4;margin:0}*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Fraunces,Georgia,serif;color:var(--navy);background:#fff;font-size:10pt;line-height:1.5}
.page{width:210mm;height:296mm;position:relative}
.top{background:var(--navy);padding:7mm 16mm 5.5mm;display:flex;justify-content:space-between;align-items:flex-end;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.top img{height:13mm}.top .ref{color:var(--pink);font-size:9pt;text-align:right;letter-spacing:.05em}
.band{height:2.2mm;background:linear-gradient(90deg,var(--sky) 0 25%,var(--pink) 25% 50%,var(--butter) 50% 75%,var(--deep) 75%);-webkit-print-color-adjust:exact}
.wrap{padding:10mm 18mm 0}
h1{font-size:22pt;font-weight:700}.meta{margin-top:1mm;color:var(--rose)}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:12mm;margin:8mm 0;padding:5mm 0;border-top:1px solid rgba(31,58,77,.25);border-bottom:1px solid rgba(31,58,77,.25)}
h3{font-size:8pt;letter-spacing:.18em;text-transform:uppercase;color:var(--rose);margin-bottom:1.5mm}
.parties p{line-height:1.65}
table{width:100%;border-collapse:collapse;margin-top:2mm}
th{background:var(--navy);color:var(--cream);font-weight:600;font-size:9pt;text-align:left;padding:2.5mm 3mm;-webkit-print-color-adjust:exact}
td{padding:3mm;border-bottom:1px solid rgba(31,58,77,.2);vertical-align:top}
.r{text-align:right;white-space:nowrap}
.tot{margin-left:auto;width:80mm;margin-top:5mm}.tot div{display:flex;justify-content:space-between;padding:1.5mm 3mm}
.tot .g{background:var(--pink);font-weight:700;font-size:12pt;border-radius:2mm;-webkit-print-color-adjust:exact}
.small{font-size:8.6pt;color:rgba(31,58,77,.85);margin-top:2mm;line-height:1.55}.sec{margin-top:8mm}
.foot{position:absolute;bottom:8mm;left:18mm;right:18mm;font-size:7.8pt;color:rgba(31,58,77,.65);text-align:center;border-top:1px solid rgba(31,58,77,.2);padding-top:2.5mm}
</style></head><body><div class="page">
<div class="top"><img src="file://${logoPath}" alt="Melissa Photography Paris"><div class="ref">FACTURE N° ${esc(inv.no)}<br>Date : ${longDate(inv.issued_on)}</div></div>
<div class="band"></div>
<div class="wrap">
<h1>Facture</h1>
<div class="meta">N° ${esc(inv.no)} · émise le ${longDate(inv.issued_on)} · payable à réception</div>
<div class="parties"><div><h3>Prestataire</h3><p>${me}</p></div><div><h3>Client</h3><p>${client}</p></div></div>
<table><tr><th>Description</th><th class="r">Qté</th><th class="r">Prix unitaire</th><th class="r">Total</th></tr>${rows}</table>
<div class="tot"><div><span>Total HT</span><span>${eur(total)}</span></div><div><span>TVA</span><span>0,00 €</span></div><div class="g"><span>Total à payer</span><span>${eur(total)}</span></div></div>
<p class="small" style="text-align:right">TVA non applicable, article 293 B du CGI.</p>
<div class="sec"><h3>Règlement</h3>
<p>Par virement bancaire ou par PayPal (lien envoyé avec la facture), à réception de la facture.</p>${bank}
<p class="small">En cas de retard de paiement, des pénalités au taux de 3 fois le taux d'intérêt légal sont exigibles, ainsi qu'une indemnité forfaitaire pour frais de recouvrement de 40 € (articles L441-10 et D441-5 du Code de commerce). Pas d'escompte pour paiement anticipé.</p></div>
</div>
<div class="foot">${esc(s.trade_name || 'Melissa Photography Paris')} · melissaphotographyparis.fr · ${esc(s.legal_name || '')}, entrepreneur individuel</div>
</div></body></html>`;
}

function chrome() {
  for (const c of [process.env.CHROME_PATH, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    if (!c) continue;
    try { execFileSync(c, ['--version'], { stdio: 'ignore' }); return c; } catch (e) { /* next */ }
  }
  throw new Error('Chrome introuvable pour imprimer la facture');
}

// returns the path of the PDF
function render(inv, settings, logoPath) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'facture-'));
  const src = path.join(dir, 'facture.html');
  const out = path.join(dir, `Facture_${inv.no}.pdf`);
  fs.writeFileSync(src, html(inv, settings, logoPath));
  execFileSync(chrome(), ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-pdf-header-footer', '--run-all-compositor-stages-before-draw', '--virtual-time-budget=8000', `--print-to-pdf=${out}`, 'file://' + src], { stdio: 'ignore', timeout: 60000 });
  if (!fs.existsSync(out)) throw new Error('le PDF n’a pas été créé');
  return out;
}

module.exports = { html, render };
