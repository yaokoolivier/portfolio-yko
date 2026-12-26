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
  note.textContent = 'Sending…';
  try {
    const r = await fetch(contact ? '/api/contact' : '/api/commande', { method: 'POST', body: new URLSearchParams([...[...new FormData(form)].map(([k, v]) => [k.replace(/\d+$/, ''), v]), ['page', form.closest('[id]')?.id || ''], ['langue', document.documentElement.lang]]) });
    if (!r.ok) throw new Error(r.status);
    if (contact) { form.reset(); note.textContent = 'Thank you, your message has been sent.'; }
    else location.href = (await r.json()).paiement || 'merci.html';
  } catch (err) {
    note.textContent = "Sending failed. Write to me on WhatsApp or at yaoko.olivier@gmail.com.";
  }
}
// Livres en vente en ligne : le formulaire mène au paiement, l'e-mail devient obligatoire.
if (document.querySelector('.fiche-outil.commande')) {
  fetch('/api/livres').then((r) => r.json()).then(({ actifs }) => actifs.forEach((id) => {
    const fiche = document.getElementById(id); if (!fiche) return;
    // Achat en ligne : seule l'adresse e-mail est demandée (Paystack l'exige pour ouvrir le paiement).
    fiche.querySelectorAll('form input').forEach((champ) => {
      const mail = champ.type === 'email';
      champ.required = mail;
      champ.parentElement.style.display = mail ? '' : 'none';
    });
    fiche.querySelectorAll('form > div').forEach((rang) => { if (!rang.querySelector('input[type="email"]')) rang.style.display = 'none'; });
    fiche.querySelector('button[type="submit"]').textContent = 'Pay 2,500 FCFA';
    fiche.querySelector('form + p').textContent = 'Secure payment by Paystack. Download your PDF right after.';
  })).catch(() => {});
}
