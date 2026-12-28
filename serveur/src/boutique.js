// Vente des livres au format PDF, payés avec Paystack.
//
// Le parcours : le client saisit son e-mail → il paie chez Paystack → il revient sur /achat (la page de remerciement)
// → le serveur demande à Paystack si le paiement a vraiment réussi → le bouton de téléchargement s'affiche.
//
// Réglages : le secret PAYSTACK_CLE_SECRETE (chez Cloudflare, jamais dans le code)
// et les PDF déposés dans /admin/livres (rangés dans un espace privé « KV », invisible du public).

import { UTILISATIONS } from "./codes.js";
import * as fiches from "./fiches.js";

const TAILLE_MAX = 25 * 1024 * 1024;
const TELECHARGEMENTS_MAX = 10;
const REFERENCE = /^yk-[a-f0-9]{32}$/;

// « live » : vrais paiements. « test » : argent fictif. « » : pas de clé.
const mode = (env) => (/^sk_(live|test)_/.exec(env.PAYSTACK_CLE_SECRETE?.trim() || "") || [])[1] || "";
const aLePdf = async (env, id) => (await env.LIVRES_PDF.list({ prefix: "pdf:" + id })).keys.some((k) => k.name === "pdf:" + id);

// Les visiteurs ne paient qu'avec une vraie clé et un PDF déposé.
// En mode test, sinon n'importe qui obtiendrait le livre avec une carte fictive.
export const enVente = async (env, id) => mode(env) === "live" && (await aLePdf(env, id));

function paystack(env, chemin, corps) {
  return fetch((env.PAYSTACK_API || "https://api.paystack.co") + chemin, {
    method: corps ? "POST" : "GET",
    headers: { Authorization: "Bearer " + env.PAYSTACK_CLE_SECRETE.trim(), "Content-Type": "application/json" },
    body: corps && JSON.stringify(corps),
  });
}

// Enregistre la commande, puis demande à Paystack l'adresse de sa page de paiement.
export async function preparerPaiement(request, env, o, { id, titre, client, langue, promo, accord }) {
  // Paystack compte en centièmes, même pour le franc CFA.
  const montant = (promo ? promo.prix : await fiches.prixDe(env, id)) * 100;
  const reference = "yk-" + o.hex(crypto.getRandomValues(new Uint8Array(16)));
  const essai = mode(env) === "test" ? 1 : 0;
  const ligne = await env.DB.prepare("INSERT INTO commandes (livre, prenom, nom, whatsapp, email, ville) VALUES (?,?,?,?,?,?) RETURNING id")
    .bind(titre + (promo ? " (code " + promo.code + ")" : "") + (essai ? " (essai)" : ""), client.prenom, client.nom, client.wa, client.mail, client.ville).first();
  await env.DB.prepare("INSERT INTO paiements (reference, commande, livre, montant, essai) VALUES (?,?,?,?,?)")
    .bind(reference, ligne.id, id, montant, essai).run();
  if (promo) await env.DB.prepare("INSERT INTO codes_utilises (reference, code) VALUES (?,?)").bind(reference, promo.code).run();
  if (accord) await env.DB.prepare("INSERT INTO accords_affichage (reference) VALUES (?)").bind(reference).run();
  const r = await paystack(env, "/transaction/initialize", {
    email: client.mail, amount: montant, currency: "XOF", reference,
    callback_url: new URL("/achat" + (langue === "en" ? "?lang=en" : ""), request.url).href,
  });
  const adresse = r.ok ? (await r.json()).data?.authorization_url : null;
  if (!adresse) console.error(JSON.stringify({ paystack: r.status, etape: "initialisation" }));
  return adresse;
}

// Code à 100 % : rien à payer, donc pas de Paystack. Le livre est accordé tout de suite.
// La limite d'utilisations est contrôlée dans la même opération que l'enregistrement, pour ne pas être dépassée.
export async function offrir(request, env, o, { id, titre, client, langue, promo }) {
  const reference = "yk-" + o.hex(crypto.getRandomValues(new Uint8Array(16)));
  const ligne = await env.DB.prepare("INSERT INTO commandes (livre, prenom, nom, whatsapp, email, ville) VALUES (?,?,?,?,?,?) RETURNING id")
    .bind(titre + " (code " + promo.code + ")", client.prenom, client.nom, client.wa, client.mail, client.ville).first();
  const [ajout] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO paiements (reference, commande, livre, montant, essai, paye_le)
      SELECT ?,?,?,0,0,datetime('now') FROM codes WHERE code = ? AND (max = 0 OR ${UTILISATIONS} < max)`).bind(reference, ligne.id, id, promo.code),
    env.DB.prepare("INSERT INTO codes_utilises (reference, code) SELECT reference, ? FROM paiements WHERE reference = ?").bind(promo.code, reference),
  ]);
  if (!ajout.meta.changes) { await env.DB.prepare("DELETE FROM commandes WHERE id = ?").bind(ligne.id).run(); return null; }
  await env.DB.prepare("UPDATE commandes SET statut = 'Payée' WHERE id = ?").bind(ligne.id).run();
  await o.prevenir(request, { livre: id, montant: 0, essai: 0 });
  return new URL("/achat?" + (langue === "en" ? "lang=en&" : "") + "reference=" + reference, request.url).href;
}

// Demande à Paystack l'état du paiement. C'est la seule preuve acceptée.
async function verifier(env, o, request, reference) {
  const p = await env.DB.prepare("SELECT * FROM paiements WHERE reference = ?").bind(reference).first();
  if (!p || p.paye_le || !mode(env)) return p;
  const r = await paystack(env, "/transaction/verify/" + reference);
  // 400 ou 404 : Paystack ne connaît pas (encore) ce paiement. Autre erreur : on réessaiera.
  if (!r.ok) { if (r.status === 400 || r.status === 404) return p; throw new Error("Paystack " + r.status); }
  const d = (await r.json()).data;
  if (d?.status !== "success" || (d.requested_amount ?? d.amount) !== p.montant || d.amount < p.montant || d.currency !== "XOF" || d.reference !== reference) return p;
  const maj = await env.DB.prepare("UPDATE paiements SET paye_le = datetime('now') WHERE reference = ? AND paye_le IS NULL").bind(reference).run();
  if (maj.meta.changes) { // une seule fois, même si le client et Paystack se présentent en même temps
    await env.DB.prepare("UPDATE commandes SET statut = 'Payée' WHERE id = ?").bind(p.commande).run();
    await o.prevenir(request, p);
  }
  return { ...p, paye_le: "oui" };
}

// Paystack appelle cette adresse après un paiement, même si le client a fermé la page.
// On ne croit pas son contenu : on en retient la référence, puis on vérifie auprès de Paystack.
export async function notification(request, env, o) {
  if (Number(request.headers.get("Content-Length") || 0) > 100000) return new Response(null, { status: 413 });
  let reference = "";
  try { reference = String(JSON.parse(await request.text())?.data?.reference || ""); } catch { /* pas du JSON */ }
  if (REFERENCE.test(reference)) await verifier(env, o, request, reference);
  return new Response(null, { status: 200 });
}

const TEXTES = {
  fr: { titre: "Votre achat", telechargement: "Téléchargement", commande: "Merci pour votre achat.", bravo: "Bonne lecture", encore: "Télécharger à nouveau", suivant: "J'ai mon PDF : continuer", mot: "Merci", pret: "Votre livre est prêt", merci: "Paiement reçu. Merci !", offert: "Votre code a été accepté.", bouton: "Télécharger le PDF", garde: "Gardez l'adresse de cette page : elle permet de télécharger à nouveau (10 fois au plus).",
    attente: "Paiement pas encore confirmé", suite: "Si vous venez de payer, patientez une minute puis actualisez.", actualiser: "Actualiser",
    inconnu: "Ce lien n'est pas valable.", epuise: "Nombre de téléchargements atteint. Écrivez-moi pour recevoir un nouveau lien.", retour: "Retour aux livres", aide: "Un souci ? yaoko.olivier@gmail.com" },
  en: { titre: "Your purchase", telechargement: "Download", commande: "Thank you for your purchase.", bravo: "Enjoy your reading", encore: "Download again", suivant: "I have my PDF: continue", mot: "Thank you", pret: "Your book is ready", merci: "Payment received. Thank you!", offert: "Your code has been accepted.", bouton: "Download the PDF", garde: "Keep this page's address: it lets you download again (10 times at most).",
    attente: "Payment not confirmed yet", suite: "If you have just paid, wait a minute and refresh.", actualiser: "Refresh",
    inconnu: "This link is not valid.", epuise: "Download limit reached. Write to me to get a new link.", retour: "Back to the books", aide: "A problem? yaoko.olivier@gmail.com" },
};

// La page de remerciement du site, adaptée à l'état du paiement.
async function remerciement(env, url, langue, { titre, sousTitre, encadre, paye, reference, statut }) {
  const source = await env.ASSETS.fetch(new URL(langue === "en" ? "/en/merci" : "/merci", url));
  let html = source.ok ? await source.text() : "";
  const debut = html.indexOf("<h2", html.indexOf("<main")), fin = html.indexOf("</div></div></section>", debut);
  if (debut < 0 || fin < 0) return null;
  const suite = reference ? "reference=" + reference : "";
  html = html.slice(0, debut) + encadre + html.slice(fin);
  if (!paye) html = html.replace(/<span aria-hidden="true" style="width: 72px[\s\S]*?<\/span>/, "");
  html = html
    .replace(/(<h1[^>]*>)[\s\S]*?(<\/h1>\s*<p[^>]*>)[\s\S]*?<\/p>/, `$1${titre}<span style="color: #faa606">.</span>$2${sousTitre}</p>`)
    .replace('<meta charset="utf-8">', `<meta charset="utf-8"><base href="${langue === "en" ? "/en/" : "/"}"><meta name="robots" content="noindex">`)
    .replaceAll(langue === "en" ? 'href="../merci.html"' : 'href="en/merci.html"', `href="/achat?${langue === "en" ? "" : "lang=en&amp;"}${suite}"`);
  return new Response(html, { status: statut, headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin",
  } });
}

const H2 = `<h2 style="margin: 0; font-family: 'Space Grotesk', sans-serif; font-size: 24px; color: #271d76">`;
const TEXTE = `<p style="margin: 0; max-width: 460px; line-height: 1.7">`;
const BOUTON = "display: inline-flex; align-items: center; justify-content: center; min-height: 48px; padding: 0 22px; border-radius: 10px; font: 600 16px Inter, sans-serif; text-decoration: none; ";
const PLEIN = BOUTON + "background: #faa606; color: #271d76", CONTOUR = BOUTON + "border: 1px solid #271d76; color: #271d76";

// Le serveur pose le témoin « recu » en envoyant le PDF : dès qu'il apparaît, le téléchargement a commencé
// et la page passe aux remerciements.
const versRemerciement = (reference, langue) => `<script>
document.getElementById('telecharger').addEventListener('click', () => {
  document.cookie = 'recu=; Path=/achat; Max-Age=0';
  const attente = setInterval(() => {
    if (!document.cookie.includes('recu=${reference}')) return;
    clearInterval(attente);
    setTimeout(() => { location.href = '/achat?${langue === "en" ? "lang=en&" : ""}reference=${reference}&fini=1'; }, 2500);
  }, 300);
});
</script>`;

// La page où le client revient après avoir payé.
export async function pageAchat(request, env, o, url) {
  const langue = url.searchParams.get("lang") === "en" ? "en" : "fr", t = TEXTES[langue];
  const reference = url.searchParams.get("reference") || "";
  let p = null, valide = REFERENCE.test(reference);
  if (valide) {
    try { p = await verifier(env, o, request, reference); } catch (e) {
      console.error(JSON.stringify({ paystack: e.message }));
      p = { paye_le: null };
    }
    valide = Boolean(p);
  }
  const paye = Boolean(p?.paye_le), ici = `/achat?${langue === "en" ? "lang=en&amp;" : ""}reference=${reference}`;
  // Après le téléchargement, la même adresse avec « fini=1 » affiche les remerciements.
  const fini = paye && url.searchParams.get("fini") === "1";
  const retour = `<a href="${langue === "en" ? "/en" : ""}/livres" style="${CONTOUR}">${t.retour}</a>`;
  const corps = !valide ? `${H2}${t.inconnu}</h2>`
    : !paye ? `${H2}${t.attente}</h2>${TEXTE}${t.suite}</p><a href="${ici}" style="${PLEIN}">${t.actualiser}</a>`
    : fini ? `${H2}${t.bravo}</h2>${TEXTE}${t.garde}</p><a href="/achat/pdf?reference=${reference}" style="${CONTOUR}">${t.encore}</a>`
    : `${H2}${t.pret}</h2>${TEXTE}${t.garde}</p><a id="telecharger" href="/achat/pdf?reference=${reference}" style="${PLEIN}">${t.bouton}</a><a href="${ici}&amp;fini=1">${t.suivant}</a>${versRemerciement(reference, langue)}`;
  const statut = valide ? 200 : 404;
  const page = await remerciement(env, url, langue, {
    titre: fini ? t.mot : paye ? t.telechargement : t.titre, sousTitre: fini ? t.commande : paye ? (p.montant === 0 ? t.offert : t.merci) : "", encadre: `${corps}${retour}${TEXTE}<small>${t.aide}</small></p>`,
    paye, reference: valide ? reference : "", statut });
  // Secours si la page du site est introuvable : une page simple, avec les mêmes boutons.
  return page || o.page(t.titre, `<div class="entree">${corps}<p>${retour}</p></div>`, { statut, menu: false, langue });
}

// Envoie le PDF, uniquement pour un paiement confirmé.
export async function telecharger(request, env, o, url, titres) {
  const reference = url.searchParams.get("reference") || "";
  if (!REFERENCE.test(reference)) return new Response("Introuvable.", { status: 404 });
  const p = await env.DB.prepare("UPDATE paiements SET telechargements = telechargements + 1 WHERE reference = ? AND paye_le IS NOT NULL AND telechargements < ? RETURNING livre")
    .bind(reference, TELECHARGEMENTS_MAX).first();
  if (!p) return new Response("Téléchargement non disponible. Écrivez à yaoko.olivier@gmail.com.", { status: 403 });
  const pdf = await env.LIVRES_PDF.get("pdf:" + p.livre, "stream");
  if (!pdf) return new Response("Fichier momentanément indisponible. Écrivez à yaoko.olivier@gmail.com.", { status: 503 });
  const nom = (titres[p.livre] || "livre").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return new Response(pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${nom}.pdf"`, "Cache-Control": "private, no-store",
    "Set-Cookie": `recu=${reference}; Path=/achat; Max-Age=60; Secure; SameSite=Lax` } });
}

/* ---------- Back-office : /admin/livres ---------- */

export async function pageLivres(env, o, url, titres, message = "") {
  const etat = { live: "Clé réelle : les visiteurs peuvent payer.", test: "Clé de test : seuls vos essais ci-dessous passent par Paystack. Les visiteurs voient l'ancien formulaire.", "": "Aucune clé Paystack : ajoutez le secret PAYSTACK_CLE_SECRETE chez Cloudflare." }[mode(env)];
  const blocs = await Promise.all(Object.entries(titres).map(async ([id, titre]) => {
    const depose = await aLePdf(env, id);
    return `<article><strong>${o.e(titre)}</strong> · ${await fiches.prixDe(env, id)} FCFA<br><small>${depose ? "PDF déposé." : "Pas encore de PDF."}</small>
<p><form method="post" action="/admin/livres/pdf" enctype="multipart/form-data"><input type="hidden" name="livre" value="${id}"><input type="file" name="pdf" accept="application/pdf" required> <button>${depose ? "Remplacer le PDF" : "Déposer le PDF"}</button></form></p>
${depose && mode(env) === "test" ? `<p><form method="post" action="/admin/livres/essai"><input type="hidden" name="livre" value="${id}"><input type="email" name="email" placeholder="Votre e-mail" required> <button>Faire un achat test</button></form></p>` : ""}</article>`;
  }));
  return o.page("Livres", `<h1>Livres</h1>${message}<p>${etat}</p>${blocs.join("")}
<h2>Résumé et prix</h2>${await fiches.formulaires(env, o, url, titres)}
<h2>À copier dans Paystack (Webhook URL)</h2><p>${o.e(url.origin)}/api/paystack</p>`);
}

export async function deposerPdf(request, env, o, url, titres) {
  const dire = (m) => pageLivres(env, o, url, titres, `<p role="alert"><strong>${m}</strong></p>`);
  if (Number(request.headers.get("Content-Length") || 0) > TAILLE_MAX + 10000) return dire("Fichier trop gros : 25 Mo au maximum.");
  const f = await request.formData(), id = f.get("livre"), fichier = f.get("pdf");
  if (!Object.hasOwn(titres, id) || !fichier?.arrayBuffer) return dire("Envoi incomplet.");
  const octets = await fichier.arrayBuffer();
  if (octets.byteLength > TAILLE_MAX) return dire("Fichier trop gros : 25 Mo au maximum.");
  if (new TextDecoder().decode(octets.slice(0, 5)) !== "%PDF-") return dire("Ce fichier n'est pas un PDF.");
  await env.LIVRES_PDF.put("pdf:" + id, octets);
  return dire("PDF enregistré pour « " + o.e(titres[id]) + " ».");
}

export async function essai(request, env, o, url, titres) {
  const f = await o.lireFormulaire(request), id = f?.get("livre"), mail = (f?.get("email") || "").trim().slice(0, 200);
  if (mode(env) !== "test" || !Object.hasOwn(titres, id) || !mail) return new Response("Demande invalide.", { status: 400 });
  const adresse = await preparerPaiement(request, env, o, { id, titre: titres[id], langue: "fr", client: { prenom: "Essai", nom: "", wa: "0000000000", mail, ville: "" } });
  return pageLivres(env, o, url, titres, adresse
    ? `<p role="alert"><a class="action" href="${o.e(adresse)}">Ouvrir la page de paiement de test</a></p>`
    : `<p role="alert"><strong>Paystack a refusé la demande. Vérifiez la clé.</strong></p>`);
}
