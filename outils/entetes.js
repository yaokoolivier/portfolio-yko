// Ajoute à chaque page l'icône d'onglet, la description et l'aperçu affiché quand on partage le lien.
// Lancé automatiquement par anglais.js. Si le site change d'adresse, modifiez SITE.
const fs = require('fs'), path = require('path');
const SITE = 'https://portfolio.yaoko-olivier.workers.dev';
const PUBLIC = path.join(__dirname, '../public');
// page : [description française, description anglaise]
const DESCRIPTIONS = {
  index: ['Responsable Marketing Digital à Abidjan. Stratégie digitale, publicité Meta, contenus et résultats chiffrés.', 'Digital Marketing Manager in Abidjan. Digital strategy, Meta ads, content and measured results.'],
  experiences: ['Mon parcours professionnel en marketing digital depuis octobre 2024 : les marques accompagnées et les missions réalisées.', 'My digital marketing experience since October 2024: the brands I have supported and the work delivered.'],
  projets: ['Mes projets personnels, collaboratifs et réalisés pour des clients : e-commerce, média, mode et formation.', 'Personal, collaborative and client projects: e-commerce, media, fashion and training.'],
  services: ['Audit, stratégie digitale, tunnel de vente, publicité et e-mail marketing, avec les tarifs en FCFA.', 'Audit, digital strategy, sales funnel, ads and email marketing, with rates in FCFA.'],
  parcours: ['Qui je suis, mes formations, mes diplômes et les outils que j’utilise au quotidien.', 'Who I am, my training, my degrees and the tools I use every day.'],
  livres: ['Deux livres pour débutants : L’Art du Prompting et Créez des vidéos réalistes avec l’IA.', 'Two books in French for beginners on AI prompting and realistic AI videos.'],
  contact: ['Une offre d’emploi ou une mission ? Écrivez-moi ou prenez rendez-vous.', 'A job opening or an assignment? Write to me or book a meeting.'],
  merci: ['Merci pour votre commande.', 'Thank you for your order.'],
  mentions: ['Mentions légales et protection des données.', 'Legal notice and data protection.'],
  tikap: ['TikAp et les marques partenaires d’OC CIV : communication, acquisition clients et SEO.', 'TikAp and OC CIV partner brands: communication, customer acquisition and SEO.'],
  artsdeco: ['Arts Déco : gestion des réseaux sociaux, Reels et publicité.', 'Arts Déco: social media management, Reels and advertising.'],
  habidjan: ['Habi’djan : community management, site web et campagnes publicitaires.', 'Habi’djan: community management, website and ad campaigns.'],
  prodigecom: ['Prodige Com : community management et achat publicitaire pour une agence.', 'Prodige Com: community management and media buying for an agency.'],
  upa: ['UPA Marahoué : première mission en marketing digital, réseaux sociaux et visuels.', 'UPA Marahoué: first digital marketing assignment, social media and visuals.'],
  marketplus: ['Marketplus : réseaux sociaux, identité visuelle et site e-commerce.', 'Marketplus: social media, visual identity and e-commerce website.'],
  'etude-vanquisher': ['Vanquisher, ma marque de mode : stratégie, acquisition et résultats.', 'Vanquisher, my fashion brand: strategy, acquisition and results.'],
  sima: ['SIMA : une publicité assistée par IA pour promouvoir un cacao en poudre.', 'SIMA: an AI-assisted advertisement to promote a cocoa powder.'],
  angelscrea: ['Angel’s Créa : identité visuelle complète d’une marque de mode.', 'Angel’s Créa: the complete visual identity of a fashion brand.'],
};
const a = (t) => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const adresse = (langue, nom) => `${SITE}/${langue === 'en' ? 'en/' : ''}${nom === 'index' ? '' : nom}`;

for (const [langue, dossier] of [['fr', PUBLIC], ['en', path.join(PUBLIC, 'en')]]) {
  for (const fichier of fs.readdirSync(dossier).filter((f) => f.endsWith('.html'))) {
    const nom = fichier.slice(0, -5), chemin = path.join(dossier, fichier);
    let page = fs.readFileSync(chemin, 'utf8').replace(/<!-- entetes -->[\s\S]*?<!-- \/entetes -->\n/, '');
    const titre = page.match(/<title>(.*?)<\/title>/)[1];
    const texte = (DESCRIPTIONS[nom] || DESCRIPTIONS.index)[langue === 'en' ? 1 : 0];
    const bloc = `<!-- entetes -->
<meta name="description" content="${a(texte)}">
<link rel="canonical" href="${adresse(langue, nom)}">
<link rel="alternate" hreflang="fr" href="${adresse('fr', nom)}">
<link rel="alternate" hreflang="en" href="${adresse('en', nom)}">
<link rel="icon" type="image/png" sizes="64x64" href="/img/icone-64.png">
<link rel="apple-touch-icon" href="/img/icone-180.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="YAO Koffi Olivier">
<meta property="og:title" content="${titre.replace(/"/g, '&quot;')}">
<meta property="og:description" content="${a(texte)}">
<meta property="og:url" content="${adresse(langue, nom)}">
<meta property="og:image" content="${SITE}/img/partage-${langue}.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="${langue === 'en' ? 'en_US' : 'fr_FR'}">
<meta name="twitter:card" content="summary_large_image">
<!-- /entetes -->
`;
    fs.writeFileSync(chemin, page.replace('</title>\n', '</title>\n' + bloc));
  }
}
console.log('En-têtes de partage ajoutés.');
