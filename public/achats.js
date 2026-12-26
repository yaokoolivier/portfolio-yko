// Petites bulles en bas de la page Livres : les achats RÉELS (avec l'accord de l'acheteur) et quelques
// informations vraies sur le livre en vente. Aucun achat n'est inventé. 15 secondes entre deux bulles.
(() => {
  const en = document.documentElement.lang === 'en';
  const quand = (j) => (en ? (j === 0 ? 'today' : j === 1 ? 'yesterday' : j + ' days ago') : (j === 0 ? "aujourd'hui" : j === 1 ? 'hier' : 'il y a ' + j + ' jours'));
  // Six bulles, en alternant les deux livres. Chaque phrase doit rester vraie : à tenir à jour si un livre change.
  const messages = (enVente2) => (en ? [
    '“L\'Art du Prompting”: create images and videos with AI.',
    '“Créez des vidéos réalistes avec l\'IA”: ' + (enVente2 ? 'available as a PDF.' : 'coming soon.'),
    '“L\'Art du Prompting”: examples in French and English.',
    '“Créez des vidéos réalistes”: from idea to screen, simply.',
    '“L\'Art du Prompting”: 2,500 FCFA, PDF download after payment.',
    '“Créez des vidéos réalistes”: ' + (enVente2 ? '2,500 FCFA, PDF download after payment.' : '2,500 FCFA when released.'),
  ] : [
    "« L'Art du Prompting » : créez des images et des vidéos avec l'IA.",
    "« Créez des vidéos réalistes avec l'IA » : " + (enVente2 ? 'disponible en PDF.' : 'bientôt disponible.'),
    "« L'Art du Prompting » : des exemples en français et en anglais.",
    "« Créez des vidéos réalistes » : de l'idée à l'écran, simplement.",
    "« L'Art du Prompting » : 2 500 FCFA, PDF téléchargeable après paiement.",
    "« Créez des vidéos réalistes » : " + (enVente2 ? '2 500 FCFA, PDF téléchargeable après paiement.' : '2 500 FCFA à sa sortie.'),
  ]);
  // Aperçu pour le vendeur (adresse terminée par ?apercu=1) : des clients imaginaires, toujours marqués « EXEMPLE ».
  const apercu = new URLSearchParams(location.search).get('apercu') === '1';
  const exemples = [1, 2, 3, 4, 5, 6].map((n) => (en ? 'EXAMPLE: Customer ' : 'EXEMPLE : Client ') + n + (en ? ' bought “' : ' a acheté « ')
    + (n % 2 ? "L'Art du Prompting" : "Créez des vidéos réalistes avec l'IA") + (en ? '” ' : ' » ') + quand((n % 3) + 1));
  const lire = (adresse, defaut) => fetch(adresse).then((r) => r.json()).catch(() => defaut);
  Promise.all([lire('/api/achats', { achats: [] }), lire('/api/livres', { actifs: [] })]).then(([{ achats }, { actifs }]) => {
    achats.sort(() => Math.random() - 0.5);
    const phrases = achats.map((a) => a.prenom + (en ? ' bought “' : ' a acheté « ') + a.livre + (en ? '” ' : ' » ') + quand(a.jours));
    if (apercu) phrases.splice(0, phrases.length, ...exemples);
    const utiles = !apercu && actifs.includes('commande-0') ? messages(actifs.includes('commande-1')) : [];
    if (!phrases.length && !utiles.length) return;
    const boite = document.createElement('div'), texte = document.createElement('span'), fermer = document.createElement('button');
    boite.setAttribute('role', 'status');
    boite.style.cssText = 'position:fixed;left:14px;bottom:14px;z-index:60;display:flex;gap:10px;align-items:center;max-width:min(340px,calc(100vw - 100px));padding:12px 8px 12px 14px;background:#fff;color:#2e2e48;border:1px solid #dedcef;border-left:4px solid #faa606;border-radius:12px;box-shadow:0 8px 24px rgba(39,29,118,.14);font:400 14px/1.45 Inter,sans-serif;transition:opacity .4s,transform .4s;opacity:0;transform:translateY(12px);visibility:hidden';
    fermer.type = 'button'; fermer.textContent = '×'; fermer.setAttribute('aria-label', en ? 'Close' : 'Fermer');
    fermer.style.cssText = 'flex:none;width:32px;height:32px;border:0;border-radius:50%;background:#f1f0f9;color:#271d76;font-size:18px;cursor:pointer';
    boite.append(texte, fermer);
    document.body.appendChild(boite);
    let i = 0, attente;
    const montrer = (oui) => { boite.style.opacity = oui ? '1' : '0'; boite.style.transform = oui ? 'none' : 'translateY(12px)'; boite.style.visibility = oui ? 'visible' : 'hidden'; };
    const suivant = () => {
      // Pas de notification par-dessus le formulaire d'achat ouvert.
      if (document.querySelector('.fiche-outil:popover-open')) { attente = setTimeout(suivant, 5000); return; }
      // D'abord chaque achat une fois (une information sur deux), puis les informations en boucle.
      const achat = apercu || i % 2 === 0 ? phrases.shift() : undefined;
      texte.textContent = achat || utiles.shift() || phrases.shift();
      i += 1;
      if (!texte.textContent) return;
      montrer(true);
      attente = setTimeout(() => {
        montrer(false);
        if (utiles.length || phrases.length) attente = setTimeout(suivant, 15000);
      }, 6000);
    };
    attente = setTimeout(suivant, 5000);
    fermer.addEventListener('click', () => { clearTimeout(attente); boite.remove(); });
  }).catch(() => {});
})();
