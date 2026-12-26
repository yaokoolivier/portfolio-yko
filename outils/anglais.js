// Fabrique la version anglaise du site (public/en/) à partir des pages françaises.
// À relancer après chaque changement de texte :   cd outils && npm install && node anglais.js
// Les traductions sont dans en.json : "texte français": "English text".
const fs = require('fs'), path = require('path'), L = require('./lib');
const PUBLIC = path.join(__dirname, '../public'), EN = path.join(PUBLIC, 'en');
const dico = require('./en.json');
Object.assign(dico, { "Mme N'Guessan": "Mrs N'Guessan" });
const PAGES = fs.readdirSync(PUBLIC).filter((n) => n.endsWith('.html'));
const oublis = new Set();
// Nombres à l'anglaise : 805,7 devient 805.7 et 2 000 000 devient 2,000,000.
const nombres = (t) => t.replace(/(?<![\d,.])\d{1,3}(?:(?:[ \u00a0\u202f]|&nbsp;)\d{3})+(?![\d])/g, (n) => n.replace(/ |\u00a0|\u202f|&nbsp;/g, ','))
  .replace(/(?<=\d),(?=\d{1,2}(?![\d]))/g, '.').replace(/(?<=\d)(?: |\u00a0|&nbsp;)%/g, '%');
const traduire = (s) => { if (s in dico) return dico[s]; oublis.add(s); return s; };
traduire.ecrit = true; traduire.nombres = nombres;

const bouton = (langue, page) => {
  const actif = 'padding:0 6px;font-weight:700;color:#271d76;border-bottom:3px solid #faa606';
  const autre = 'display:inline-flex;align-items:center;min-height:44px;padding:0 8px;font-weight:600;color:#5a5a78;text-decoration:none';
  const lien = (code, href, nom) => code === langue ? `<span style="${actif}" aria-current="true">${code.toUpperCase()}</span>`
    : `<a href="${href}" hreflang="${code}" lang="${code}" aria-label="${nom}" style="${autre}">${code.toUpperCase()}</a>`;
  return `<span class="yk-langue" style="display:inline-flex;align-items:center;gap:4px;margin:0 6px">${lien('fr', '../' + page, 'Version française')}<span aria-hidden="true" style="color:#b9b7d4">|</span>${lien('en', 'en/' + page, 'English version')}</span>`;
};
// Le bouton se place juste avant le bouton « CV » du menu (ordinateur et téléphone).
const poser = (src, langue, page) => src.replace(/<span class="yk-langue"[\s\S]*?<\/span><\/span>|<span class="yk-langue".*?(?=<a href="(?:\.\.\/)?CV-)/g, '')
  .replace(/(>(?:Contact)<\/a>\s*)(?=<a href="(?:\.\.\/)?CV-YAO)/g, (t) => t + bouton(langue, page));

fs.mkdirSync(EN, { recursive: true });
for (const page of PAGES) {
  const fr = fs.readFileSync(path.join(PUBLIC, page), 'utf8').replace(/<span class="yk-langue".*?(?=<a href="CV-)/g, '');
  let en = L.html(fr, traduire)
    .replace('<html lang="fr"', '<html lang="en"')
    .replace(/(["'(]|&quot;)img\//g, '$1../img/')
    .replace(/(src=")moteur\.js"/g, '$1../moteur.js"')
    .replace(/CV-YAO-Koffi-Olivier\.pdf/g, '../CV-YAO-Koffi-Olivier.pdf')
    .replace(/data-suf=" %"/g, 'data-suf="%"')
    .replace(/\.replace\('\.', ','\)/g, ".replace('.', '.')")
    .replace(/(String\(Math\.round\(v\)\)\.replace\([^\n]*?, )'\\u00a0'\)/g, "$1',')");
  fs.writeFileSync(path.join(EN, page), poser(en, 'en', page));
  fs.writeFileSync(path.join(PUBLIC, page), poser(fr, 'fr', page));
}
fs.writeFileSync(path.join(EN, 'formulaires.js'), L.js(fs.readFileSync(path.join(PUBLIC, 'formulaires.js'), 'utf8'), traduire)
  .replace("'merci.html'", "'merci.html'"));
console.log(PAGES.length, 'pages anglaises.', oublis.size, 'textes laissés tels quels.');
if (process.argv.includes('--oublis')) console.log([...oublis].join(' | '));
require('./entetes');
