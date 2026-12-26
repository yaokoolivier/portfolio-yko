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
    note.textContent = "L'envoi a échoué. Écrivez-moi sur WhatsApp ou à yaoko.olivier@gmail.com.";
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
    fiche.querySelector('form + p').textContent = 'Paiement sécurisé par Paystack. Le PDF se télécharge juste après.';
  })).catch(() => {});
}
