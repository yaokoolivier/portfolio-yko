// Bulles d'achat en bas de la page Livres. Seulement de vrais achats, avec l'accord de l'acheteur
// ET l'autorisation du vendeur (dans /admin/commandes). Sans cela, rien ne s'affiche.
(() => {
  const en = document.documentElement.lang === 'en';
  const quand = (j) => (en ? (j === 0 ? 'today' : j === 1 ? 'yesterday' : j + ' days ago') : (j === 0 ? "aujourd'hui" : j === 1 ? 'hier' : 'il y a ' + j + ' jours'));
  fetch('/api/achats').then((r) => r.json()).then(({ achats }) => {
    if (!achats.length) return;
    achats.sort(() => Math.random() - 0.5);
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
      const a = achats[i++];
      texte.textContent = a.prenom + (en ? ' bought “' : ' a acheté « ') + a.livre + (en ? '” ' : ' » ') + quand(a.jours);
      montrer(true);
      attente = setTimeout(() => {
        montrer(false);
        if (i < achats.length) attente = setTimeout(suivant, 15000);
      }, 6000);
    };
    attente = setTimeout(suivant, 5000);
    fermer.addEventListener('click', () => { clearTimeout(attente); boite.remove(); });
  }).catch(() => {});
})();
