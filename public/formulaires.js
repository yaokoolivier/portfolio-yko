// Envoi des formulaires Contact et Commande vers le serveur.
document.addEventListener('submit', (e) => { e.preventDefault(); ykEnvoyer(e.target); });
// Compte les clics sur WhatsApp, l'e-mail et les réseaux (statistiques du back-office).
document.addEventListener('click', (e) => {
  const lien = e.target.closest('a[href]'); if (!lien) return;
  const h = lien.getAttribute('href');
  const type = /wa\.me|whatsapp/.test(h) ? 'WhatsApp' : h.startsWith('mailto:') ? 'E-mail' : /linkedin\.com/.test(h) ? 'LinkedIn' : /facebook\.com/.test(h) ? 'Facebook' : /\/\/(www\.)?x\.com/.test(h) ? 'X' : '';
  if (type) navigator.sendBeacon('/api/clic', new URLSearchParams({ type }));
});
async function ykEnvoyer(form) {
  if (!form.reportValidity()) return;
  const contact = location.pathname.includes('contact');
  let note = form.querySelector('.yk-note');
  if (!note) { note = document.createElement('p'); note.className = 'yk-note'; note.setAttribute('role', 'status'); form.appendChild(note); }
  note.textContent = 'Envoi en cours…';
  try {
    const r = await fetch(contact ? '/api/contact' : '/api/commande', { method: 'POST', body: new URLSearchParams([...[...new FormData(form)].map(([k, v]) => [k.replace(/\d+$/, ''), v]), ['page', form.closest('[id]')?.id || ''], ['langue', document.documentElement.lang]]) });
    if (!r.ok) throw new Error(r.status);
    if (contact) { form.reset(); note.textContent = 'Merci, votre message est bien envoyé.'; }
    else location.href = (await r.json()).paiement || 'merci.html';
  } catch (err) {
    note.textContent = err.message === '409' ? 'Ce code n\'est pas valable pour ce livre.' : "L'envoi a échoué. Écrivez-moi sur WhatsApp ou à yaoko.olivier@gmail.com.";
  }
}
// Champ « code promo » : le serveur calcule le prix, la page ne fait que l'afficher.
function ykCodePromo(fiche, id) {
  const rang = fiche.querySelector('input[type="email"]').parentElement.cloneNode(true);
  const champ = rang.querySelector('input'), etiquette = rang.querySelector('label'), message = document.createElement('small');
  champ.id = champ.name = 'code-' + id; champ.name = 'code'; champ.type = 'text'; champ.required = false; champ.value = '';
  champ.placeholder = 'Ex. : NOEL20'; champ.maxLength = 20; champ.autocapitalize = 'characters'; champ.autocomplete = 'off'; champ.style.textTransform = 'uppercase';
  etiquette.htmlFor = champ.id; etiquette.textContent = 'Code promo (facultatif)';
  message.setAttribute('role', 'status');
  rang.style.flex = '1 1 100%';
  rang.appendChild(message);
  const bouton = fiche.querySelector('button[type="submit"]');
  bouton.before(rang);
  let attente, dernier = 0;
  const verifier = async () => {
    const code = champ.value.trim(), tour = ++dernier;
    let r = null;
    if (code.length >= 3) r = await fetch('/api/code?' + new URLSearchParams({ code, livre: id })).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    if (tour !== dernier) return;
    const offert = r && r.prix === 0;
    const prix = r && r.prix ? r.prix.toLocaleString('fr-FR') + ' FCFA' : '';
    message.textContent = offert ? 'Réduction de 100 % : le livre est offert.' : prix ? 'Réduction de ' + r.pourcent + ' % : vous paierez ' + prix + '.' : r ? 'Ce code n\'est pas valable pour ce livre.' : '';
    bouton.textContent = offert ? 'Obtenir le livre gratuitement' : 'Valider le paiement' + (prix ? ' · ' + prix : '');
  };
  champ.addEventListener('input', () => { clearTimeout(attente); attente = setTimeout(verifier, 600); });
  // Lien envoyé par le vendeur : /livres?code=…&livre=… remplit le code et ouvre le formulaire.
  const recu = new URLSearchParams(location.search);
  if (recu.get('code')) {
    champ.value = recu.get('code').slice(0, 20);
    verifier();
    if (recu.get('livre') === id && fiche.showPopover) fiche.showPopover();
  }
}
// Livres en vente en ligne : le formulaire mène au paiement, l'e-mail devient obligatoire.
if (document.querySelector('.fiche-outil.commande')) {
  fetch('/api/livres').then((r) => r.json()).then(({ actifs }) => actifs.forEach((id) => {
    const fiche = document.getElementById(id); if (!fiche) return;
    // Achat en ligne : prénom, nom, WhatsApp et e-mail obligatoires ; pas de ville (le livre est un PDF).
    fiche.querySelectorAll('form input').forEach((champ) => { champ.required = !champ.name.startsWith('ville'); });
    const ville = fiche.querySelector('input[name^="ville"]').closest('form > div');
    ville.hidden = true;
    ville.style.display = 'none';
    fiche.querySelector('button[type="submit"]').textContent = 'Valider le paiement';
    ykCodePromo(fiche, id);
    // Accord facultatif, décoché par défaut, pour les notifications d'achats.
    const accord = document.createElement('label'), case_ = document.createElement('input');
    case_.type = 'checkbox'; case_.name = 'accord'; case_.value = 'oui';
    case_.style.cssText = 'flex:none;width:20px;height:20px;accent-color:#271d76';
    accord.style.cssText = 'flex:1 1 100%;display:flex;gap:10px;align-items:flex-start;font-size:14px;color:#2e2e48';
    accord.append(case_, 'J\'accepte que mon prénom apparaisse sur cette page après mon achat (facultatif).');
    fiche.querySelector('button[type="submit"]').before(accord);
    fiche.querySelector('form + p').textContent = 'Paiement sécurisé par Paystack. Le PDF se télécharge juste après.';
  })).catch(() => {});
}
