// Serveur du portfolio.
// 1. reçoit les formulaires du site (/api/...)
// 2. affiche le back-office (/admin...), réservé à la personne qui connaît le mot de passe.
// 3. vend les livres en PDF (voir boutique.js).

import { noter, chiffres, CLICS } from "./visites.js";
import * as boutique from "./boutique.js";
import * as codes from "./codes.js";
import * as fiches from "./fiches.js";

const LIVRES = { "commande-0": "L'Art du Prompting", "commande-1": "Créez des vidéos réalistes avec l'IA" };
const STATUTS = { commandes: ["Nouvelle", "Payée", "Livrée"], messages: ["À traiter", "Répondu"] };
const DUREE_SESSION = 12 * 3600; // en secondes

export default {
  async fetch(request, env, ctx) {
    try {
      return await router(request, env, ctx);
    } catch (e) {
      console.error(JSON.stringify({ erreur: e.message }));
      return new Response("Erreur du serveur.", { status: 500 });
    }
  },
};

// Aiguillage : selon l'adresse demandée, on appelle la bonne fonction.
async function router(request, env, ctx) {
  const url = new URL(request.url), chemin = url.pathname.replace(/\/+$/, "") || "/", post = request.method === "POST";

  // Exception à la règle suivante : Paystack écrit depuis ses propres serveurs.
  if (chemin === "/api/paystack" && post) return boutique.notification(request, env, outils(env, ctx));

  // Un envoi n'est accepté que s'il vient de ce site.
  if (post && request.headers.get("Origin") !== url.origin) return new Response("Refusé.", { status: 403 });

  if (chemin === "/api/commande" && post) return recevoirCommande(request, env, ctx);
  if (chemin === "/api/contact" && post) return recevoirMessage(request, env, ctx);
  if (chemin === "/api/livres" && !post) return livresEnVente(env);
  if (chemin === "/api/achats" && !post) return achatsRecents(env);
  if (chemin === "/api/code" && !post) return verifierCode(request, env, url);
  if (chemin === "/achat" && !post) return boutique.pageAchat(request, env, outils(env, ctx), url);
  if (chemin === "/achat/pdf" && request.method === "GET") return boutique.telecharger(request, env, outils(env, ctx), url, LIVRES);
  if (chemin === "/api/clic" && post) return recevoirClic(request, env);
  if (chemin.startsWith("/api/")) return new Response("Introuvable.", { status: 404 });
  if (!(chemin === "/admin" || chemin.startsWith("/admin/"))) return servir(request, env, ctx, url);

  if (chemin === "/admin/connexion") return post ? seConnecter(request, env) : pageConnexion();

  // Tout ce qui suit exige d'être connecté.
  const session = await lireSession(request, env);
  if (!session) return aller("/admin/connexion");

  if (post) {
    if (chemin === "/admin/deconnexion") return seDeconnecter(env, session);
    const m = chemin.match(/^\/admin\/(commandes|messages)\/(statut|supprimer)$/);
    if (m) return modifier(request, env, m[1], m[2]);
    if (chemin === "/admin/livres/fiche") {
      const message = await fiches.enregistrer(request, env, outils(env, ctx), LIVRES);
      return boutique.pageLivres(env, outils(env, ctx), url, LIVRES, `<p role="alert"><strong>${e(message)}</strong></p>`);
    }
    if (chemin === "/admin/commandes/bulle") return basculerBulle(request, env);
    if (chemin === "/admin/liens") return creerLien(request, env);
    if (chemin === "/admin/codes") return codes.creerCode(request, env, outils(env, ctx), url, LIVRES);
    if (chemin === "/admin/codes/etat") return codes.changerEtat(request, env, outils(env, ctx), url, LIVRES);
    if (chemin === "/admin/livres/pdf") return boutique.deposerPdf(request, env, outils(env, ctx), url, LIVRES);
    if (chemin === "/admin/livres/essai") return boutique.essai(request, env, outils(env, ctx), url, LIVRES);
  } else {
    if (chemin === "/admin") return pageVisites(env, url);
    if (chemin === "/admin/commandes") return pageCommandes(env);
    if (chemin === "/admin/messages") return pageMessages(env);
    if (chemin === "/admin/codes") return codes.pageCodes(env, outils(env, ctx), url, LIVRES);
    if (chemin === "/admin/export.csv") return exporter(env);
    if (chemin === "/admin/livres") return boutique.pageLivres(env, outils(env, ctx), url, LIVRES);
  }
  return new Response("Introuvable.", { status: 404 });
}

/* ---------- Pages du site ---------- */

// Sert la page demandée, puis la compte dans les statistiques sans faire attendre le visiteur.
async function servir(request, env, ctx, url) {
  const langueLivres = fiches.estPageLivres(url.pathname);
  const reponse = langueLivres ? await fiches.pagePublique(request, env, langueLivres) : await env.ASSETS.fetch(request);
  if (request.method === "GET" && (reponse.status === 200 || reponse.status === 304)) {
    const cv = url.pathname.endsWith(".pdf");
    const page = /^\/(index)?$/.test(url.pathname) ? "Accueil" : url.pathname.slice(1).replace(/\.html$/, "");
    if (cv || (reponse.headers.get("Content-Type") || "text/html").includes("text/html"))
      ctx.waitUntil(noter(request, env, cv ? "cv" : "page", page).catch((e) => console.error(JSON.stringify({ erreur: e.message }))));
  }
  return reponse;
}

async function recevoirClic(request, env) {
  const f = await lireFormulaire(request), type = f && champ(f, "type");
  if (!CLICS.includes(type)) return new Response("Demande invalide.", { status: 400 });
  if (!(await tropDEssais(request, env, "clic", 30, 600))) await noter(request, env, "clic", type);
  return new Response(null, { status: 204 });
}

/* ---------- Formulaires du site ---------- */

// Lit un formulaire, en refusant les envois trop gros.
async function lireFormulaire(request) {
  if (Number(request.headers.get("Content-Length") || 0) > 20000) return null;
  const texte = await request.text();
  return texte.length > 20000 ? null : new URLSearchParams(texte);
}
const champ = (f, nom, max = 200) => (f.get(nom) || "").trim().slice(0, max);

// Ce dont la boutique a besoin dans ce fichier.
const outils = (env, ctx) => ({
  page, e, hex, lireFormulaire,
  // Vous prévient qu'un paiement vient d'être confirmé.
  prevenir: (request, p) => {
    const sujet = (p.essai ? "Essai réussi : " : p.montant ? "Paiement reçu : " : "Livre offert par code : ") + LIVRES[p.livre];
    ctx.waitUntil((async () => {
      const accord = p.reference && !p.essai && await env.DB.prepare("SELECT 1 FROM accords_affichage WHERE reference = ?").bind(p.reference).first();
      await alerter(env, sujet, [["Livre", LIVRES[p.livre]], ["Montant", p.montant / 100 + " FCFA"],
        ...(accord ? [["Bulle sur la page Livres", "l'acheteur accepte : autorisez-la dans Commandes"]] : [])], "", url(request, "/admin/commandes"));
    })());
    ctx.waitUntil(alerterWhatsApp(env, "Paiement reçu sur votre portfolio", url(request, "/admin/commandes")));
  },
});

// Indique à la page Livres quels livres peuvent être payés en ligne.
async function livresEnVente(env) {
  const actifs = [];
  for (const id of Object.keys(LIVRES)) if (await boutique.enVente(env, id)) actifs.push(id);
  return Response.json({ actifs }, { headers: { "Cache-Control": "no-store" } });
}

// Derniers achats réels (argent encaissé, pas d'essai, pas de livre offert), avec l'accord de l'acheteur
// et l'autorisation du vendeur.
// Seuls le prénom, le titre du livre et l'ancienneté sortent d'ici.
async function achatsRecents(env) {
  const { results } = await env.DB.prepare(`SELECT c.prenom, p.livre, CAST(julianday(date('now')) - julianday(date(p.paye_le)) AS INTEGER) AS jours
    FROM accords_affichage a JOIN bulles_autorisees b USING (reference) JOIN paiements p USING (reference) JOIN commandes c ON c.id = p.commande
    WHERE p.paye_le IS NOT NULL AND p.essai = 0 AND p.montant > 0 AND p.paye_le > datetime('now', '-90 days') ORDER BY p.paye_le DESC LIMIT 20`).all();
  const achats = results.map((r) => ({ prenom: (/^[\p{L}'’-]{2,20}/u.exec(r.prenom.trim()) || [""])[0], livre: LIVRES[r.livre], jours: r.jours }))
    .filter((r) => r.prenom && r.livre);
  return Response.json({ achats }, { headers: { "Cache-Control": "no-store" } });
}

// Indique le nouveau prix d'un code promo (limité, pour qu'on ne puisse pas deviner les codes en rafale).
async function verifierCode(request, env, url) {
  if (await tropDEssais(request, env, "code", 30, 600)) return new Response("Trop d'essais.", { status: 429 });
  const promo = await codes.appliquer(env, url.searchParams.get("code"), url.searchParams.get("livre") || "", await fiches.prixDe(env, url.searchParams.get("livre") || ""));
  return Response.json(promo ? { prix: promo.prix, pourcent: promo.pourcent } : {}, { headers: { "Cache-Control": "no-store" } });
}

async function recevoirCommande(request, env, ctx) {
  const f = await lireFormulaire(request);
  if (!f) return new Response("Trop long.", { status: 413 });
  const id = champ(f, "page"), livre = LIVRES[id], prenom = champ(f, "prenom"), wa = champ(f, "wa", 30);
  if (!livre || !prenom || wa.replace(/\D/g, "").length < 8) return new Response("Champs manquants.", { status: 400 });
  if (await tropDEssais(request, env, "envoi", 5, 600)) return new Response("Trop d'envois.", { status: 429 });
  // Livre en vente en ligne : on envoie le client payer chez Paystack.
  if (await boutique.enVente(env, id)) {
    const mail = champ(f, "mail");
    if (!champ(f, "nomc")) return new Response("Champs manquants.", { status: 400 });
    if (!/^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/.test(mail)) return new Response("Adresse e-mail nécessaire.", { status: 400 });
    // Un code saisi mais non valable arrête l'achat : on ne fait jamais payer le plein tarif par surprise.
    const saisi = champ(f, "code", 30);
    const promo = saisi ? await codes.appliquer(env, saisi, id, await fiches.prixDe(env, id)) : null;
    if (saisi && !promo) return new Response("Code promo non valable.", { status: 409 });
    const acheter = promo && promo.prix === 0 ? boutique.offrir : boutique.preparerPaiement;
    const paiement = await acheter(request, env, outils(env, ctx), {
      id, promo, accord: champ(f, "accord") === "oui", titre: livre, langue: champ(f, "langue", 2), client: { prenom, nom: champ(f, "nomc"), wa, mail, ville: champ(f, "ville") } });
    return paiement ? Response.json({ ok: true, paiement }) : new Response("Paiement indisponible.", { status: 502 });
  }
  // Les « ? » évitent qu'un texte saisi soit exécuté comme une commande de la base.
  await env.DB.prepare("INSERT INTO commandes (livre, prenom, nom, whatsapp, email, ville) VALUES (?,?,?,?,?,?)")
    .bind(livre, prenom, champ(f, "nomc"), wa, champ(f, "mail"), champ(f, "ville")).run();
  ctx.waitUntil(alerter(env, "Nouvelle commande : " + livre, [["Livre", livre], ["Prénom", prenom], ["Nom", champ(f, "nomc")],
    ["WhatsApp", wa], ["E-mail", champ(f, "mail")], ["Ville", champ(f, "ville")]], champ(f, "mail"), url(request, "/admin/commandes")));
  ctx.waitUntil(alerterWhatsApp(env, "Nouvelle commande sur votre portfolio", url(request, "/admin/commandes")));
  return Response.json({ ok: true });
}

async function recevoirMessage(request, env, ctx) {
  const f = await lireFormulaire(request);
  if (!f) return new Response("Trop long.", { status: 413 });
  const nom = champ(f, "nom"), message = champ(f, "message", 4000);
  if (!nom || !message) return new Response("Champs manquants.", { status: 400 });
  if (await tropDEssais(request, env, "envoi", 5, 600)) return new Response("Trop d'envois.", { status: 429 });
  await env.DB.prepare("INSERT INTO messages (nom, entreprise, email, tel, besoin, budget, message) VALUES (?,?,?,?,?,?,?)")
    .bind(nom, champ(f, "entreprise"), champ(f, "email"), champ(f, "tel", 30), champ(f, "besoin"), champ(f, "budget"), message).run();
  ctx.waitUntil(alerter(env, "Nouveau message de " + nom, [["Nom", nom], ["Entreprise", champ(f, "entreprise")], ["E-mail", champ(f, "email")],
    ["Téléphone", champ(f, "tel", 30)], ["Besoin", champ(f, "besoin")], ["Budget", champ(f, "budget")], ["Message", message]], champ(f, "email"), url(request, "/admin/messages")));
  ctx.waitUntil(alerterWhatsApp(env, "Nouveau message sur votre portfolio", url(request, "/admin/messages")));
  return Response.json({ ok: true });
}

/* ---------- Alerte par e-mail ---------- */

const url = (request, chemin) => new URL(chemin, request.url).href;

// Vous prévient par e-mail (service Resend). Sans la clé RESEND_API_KEY, rien n'est envoyé.
// Le message reste dans la base même si l'envoi échoue.
async function alerter(env, sujet, lignes, repondreA, lien) {
  const destinataire = env.ALERTE_EMAIL || env.ADMIN_EMAIL;
  if (!env.RESEND_API_KEY || !destinataire) return;
  const email = {
    from: "Portfolio <onboarding@resend.dev>",
    to: [destinataire],
    subject: sujet.replace(/\s+/g, " ").slice(0, 150),
    text: lignes.filter(([, v]) => v).map(([n, v]) => `${n} : ${v}`).join("\n") + "\n\nBack-office : " + lien,
  };
  // « Répondre » dans votre boîte mail écrira directement à la personne.
  if (/^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/.test(repondreA)) email.reply_to = repondreA;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(email),
    });
    if (!r.ok) console.error(JSON.stringify({ alerte: r.status, detail: (await r.text()).slice(0, 300) }));
  } catch (e) {
    console.error(JSON.stringify({ alerte: e.message }));
  }
}

// Vous prévient aussi sur WhatsApp (service CallMeBot, non officiel). On n'y envoie ni nom ni message du visiteur.
// Sans les deux secrets WHATSAPP_NUMERO et CALLMEBOT_CLE, rien n'est envoyé.
async function alerterWhatsApp(env, titre, lien) {
  if (!env.WHATSAPP_NUMERO || !env.CALLMEBOT_CLE) return;
  const demande = new URL("https://api.callmebot.com/whatsapp.php");
  demande.search = new URLSearchParams({ phone: env.WHATSAPP_NUMERO.trim(), text: titre + "\n" + lien, apikey: env.CALLMEBOT_CLE.trim() });
  try {
    const r = await fetch(demande);
    if (!r.ok) console.error(JSON.stringify({ alerteWhatsApp: r.status }));
  } catch {
    // L'adresse contient la clé : on ne l'écrit pas dans le journal.
    console.error(JSON.stringify({ alerteWhatsApp: "envoi impossible" }));
  }
}

/* ---------- Sécurité et connexion ---------- */

const maintenant = () => Math.floor(Date.now() / 1000);
const hex = (octets) => [...new Uint8Array(octets)].map((o) => o.toString(16).padStart(2, "0")).join("");
const sha256 = (texte) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte));

// Compare deux textes sans révéler, par le temps de réponse, où ils diffèrent.
async function identiques(a, b) {
  return crypto.subtle.timingSafeEqual(await sha256(a), await sha256(b));
}

// Note un essai, puis dit si la même adresse en a fait plus que « max » pendant la durée donnée.
async function tropDEssais(request, env, type, max, duree) {
  const cle = type + ":" + hex(await sha256(request.headers.get("CF-Connecting-IP") || "local"));
  const t = maintenant();
  const [, , compte] = await env.DB.batch([
    env.DB.prepare("DELETE FROM essais WHERE quand < ?").bind(t - 3600),
    env.DB.prepare("INSERT INTO essais (cle, quand) VALUES (?, ?)").bind(cle, t),
    env.DB.prepare("SELECT COUNT(*) AS n FROM essais WHERE cle = ? AND quand > ?").bind(cle, t - duree),
  ]);
  return compte.results[0].n > max;
}

const cookie = (valeur, age) => `session=${valeur}; Path=/admin; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;

async function seConnecter(request, env) {
  // Le mot de passe est un « secret » enregistré chez Cloudflare, jamais écrit dans le code.
  if (!env.ADMIN_EMAIL || !env.ADMIN_MOTDEPASSE || env.ADMIN_MOTDEPASSE.length < 12)
    return pageConnexion("Le back-office n'est pas encore configuré (mot de passe de 12 caractères au moins).", 503);
  if (await tropDEssais(request, env, "connexion", 5, 900)) return pageConnexion("Trop d'essais. Réessayez dans 15 minutes.", 429);
  const f = await lireFormulaire(request);
  if (!f) return pageConnexion("Saisie trop longue.", 413);
  const bonMail = await identiques(champ(f, "email").toLowerCase(), env.ADMIN_EMAIL.toLowerCase());
  const bonMdp = await identiques(f.get("motdepasse") || "", env.ADMIN_MOTDEPASSE);
  if (!bonMail || !bonMdp) return pageConnexion("E-mail ou mot de passe incorrect.", 401);
  const jeton = hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expire < ?").bind(maintenant()),
    env.DB.prepare("INSERT INTO sessions (empreinte, expire) VALUES (?, ?)").bind(hex(await sha256(jeton)), maintenant() + DUREE_SESSION),
  ]);
  const reponse = aller("/admin", { "Set-Cookie": cookie(jeton, DUREE_SESSION) });
  // Ce second cookie évite de compter vos propres visites sur cet appareil.
  reponse.headers.append("Set-Cookie", "moi=1; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax");
  return reponse;
}

async function lireSession(request, env) {
  const jeton = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)session=([a-f0-9]{64})/)?.[1];
  if (!jeton) return null;
  const empreinte = hex(await sha256(jeton));
  const ligne = await env.DB.prepare("SELECT 1 FROM sessions WHERE empreinte = ? AND expire > ?").bind(empreinte, maintenant()).first();
  return ligne ? empreinte : null;
}

async function seDeconnecter(env, empreinte) {
  await env.DB.prepare("DELETE FROM sessions WHERE empreinte = ?").bind(empreinte).run();
  return aller("/admin/connexion", { "Set-Cookie": cookie("", 0) });
}

/* ---------- Actions du back-office ---------- */

async function modifier(request, env, table, action) {
  // « table » ne peut valoir que commandes ou messages (vérifié par l'aiguillage).
  const f = await lireFormulaire(request), id = Number(f?.get("id"));
  if (!Number.isInteger(id)) return new Response("Demande invalide.", { status: 400 });
  if (action === "supprimer") {
    await env.DB.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(id).run();
  } else {
    const statut = f.get("statut");
    if (!STATUTS[table].includes(statut)) return new Response("Statut inconnu.", { status: 400 });
    await env.DB.prepare(`UPDATE ${table} SET statut = ? WHERE id = ?`).bind(statut, id).run();
  }
  return aller("/admin/" + table);
}

// Fichier pour Excel. Un texte commençant par = + - @ est neutralisé pour ne pas devenir une formule.
async function exporter(env) {
  const { results } = await env.DB.prepare("SELECT cree_le, livre, prenom, nom, whatsapp, email, ville, statut FROM commandes ORDER BY id DESC").all();
  const cellule = (v) => { let t = String(v ?? ""); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
  const lignes = [["Date", "Livre", "Prénom", "Nom", "WhatsApp", "E-mail", "Ville", "Statut"], ...results.map((r) => Object.values(r))];
  return new Response("\uFEFF" + lignes.map((l) => l.map(cellule).join(";")).join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="commandes.csv"', "Cache-Control": "no-store" },
  });
}

/* ---------- Pages du back-office ---------- */

// Transforme les caractères spéciaux : un visiteur ne peut pas glisser de code dans vos pages.
const e = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const aller = (vers, entetes = {}) => new Response(null, { status: 303, headers: { Location: vers, "Cache-Control": "no-store", ...entetes } });

function page(titre, corps, { statut = 200, menu = true, langue = "fr" } = {}) {
  const html = `<!doctype html><html lang="${langue}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${titre} · ${menu ? "Back-office" : "YAO Koffi Olivier"}</title><style>
*{box-sizing:border-box}body{margin:0;background:#f7f6fc;color:#2e2e48;font:16px/1.5 Inter,system-ui,sans-serif}
header,main{max-width:860px;margin:auto;padding:16px}header{display:flex;gap:16px;align-items:center;flex-wrap:wrap}
h1{color:#271d76;font-size:24px}a{color:#271d76}article{background:#fff;border-radius:14px;padding:16px;margin:0 0 12px;border-left:4px solid #faa606;overflow-wrap:anywhere}
form{display:inline}button,input,select{font:inherit;padding:9px 14px;border-radius:10px;border:1px solid #dedcef;background:#fff;max-width:100%}
button{background:#271d76;color:#fff;border:0;cursor:pointer}.rouge{background:#a32626}small{color:#66667f}summary{cursor:pointer;color:#a32626;margin-top:8px}
.chiffres{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px}.chiffres b{display:block;font-size:30px;color:#271d76}
table{width:100%;border-collapse:collapse;table-layout:fixed}td{padding:5px 0;border-bottom:1px solid #eeedf6;overflow-wrap:anywhere;vertical-align:middle}td:last-child{text-align:right;width:52px}td:nth-child(2){width:38%}
progress{width:100%;height:8px;accent-color:#faa606}h2{font-size:18px;color:#271d76;margin:24px 0 8px}
.entree{max-width:380px;margin:8vh auto}.entree input,.entree button{width:100%;margin:6px 0}
.action{display:block;text-align:center;background:#faa606;color:#271d76;font-weight:600;padding:12px 18px;border-radius:10px;text-decoration:none}
</style></head><body>
${menu ? `<header><strong>Back-office</strong><a href="/admin">Visites</a><a href="/admin/commandes">Commandes</a><a href="/admin/messages">Messages</a><a href="/admin/livres">Livres</a><a href="/admin/codes">Codes promo</a><a href="/">Voir le site</a><form method="post" action="/admin/deconnexion"><button>Se déconnecter</button></form></header>` : ""}
<main>${corps}</main></body></html>`;
  return new Response(html, { status: statut, headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  } });
}

const pageConnexion = (erreur = "", statut = 200) => page("Connexion", `<div class="entree"><h1>Connexion</h1>
<p role="alert">${e(erreur)}</p><form method="post" action="/admin/connexion">
<input type="email" name="email" placeholder="E-mail" autocomplete="username" required>
<input type="password" name="motdepasse" placeholder="Mot de passe" autocomplete="current-password" required>
<button>Se connecter</button></form></div>`, { statut, menu: false });

// Numéro ivoirien à 10 chiffres : on ajoute l'indicatif 225 pour le lien WhatsApp.
const lienWhatsApp = (n) => { let c = n.replace(/\D/g, "").replace(/^00/, ""); if (c.length === 10 && c[0] === "0") c = "225" + c; return "https://wa.me/" + c; };

const actions = (table, r) => `<p><form method="post" action="/admin/${table}/statut"><input type="hidden" name="id" value="${r.id}">
<select name="statut" aria-label="Statut">${STATUTS[table].map((s) => `<option${s === r.statut ? " selected" : ""}>${s}</option>`).join("")}</select> <button>Enregistrer</button></form></p>
<details><summary>Supprimer les données</summary><p><form method="post" action="/admin/${table}/supprimer"><input type="hidden" name="id" value="${r.id}"><button class="rouge">Confirmer la suppression définitive</button></form></p></details>`;

// Autorise (ou retire) l'affichage d'un achat sur la page Livres, si l'acheteur a lui-même accepté.
async function basculerBulle(request, env) {
  const f = await lireFormulaire(request), id = Number(f?.get("id"));
  const a = await env.DB.prepare(`SELECT a.reference, b.reference AS autorisee FROM accords_affichage a JOIN paiements p USING (reference)
    LEFT JOIN bulles_autorisees b USING (reference) WHERE p.commande = ? AND p.paye_le IS NOT NULL AND p.essai = 0 AND p.montant > 0`).bind(id).first();
  if (a) await env.DB.prepare(a.autorisee ? "DELETE FROM bulles_autorisees WHERE reference = ?" : "INSERT OR IGNORE INTO bulles_autorisees (reference) VALUES (?)").bind(a.reference).run();
  return aller("/admin/commandes");
}

async function pageCommandes(env) {
  const { results } = await env.DB.prepare("SELECT * FROM commandes ORDER BY id DESC LIMIT 200").all();
  // Achats payés dont l'acheteur accepte d'être affiché sur la page Livres.
  const { results: accords } = await env.DB.prepare(`SELECT p.commande, b.reference AS autorisee FROM accords_affichage a JOIN paiements p USING (reference)
    LEFT JOIN bulles_autorisees b USING (reference) WHERE p.paye_le IS NOT NULL AND p.essai = 0 AND p.montant > 0`).all();
  const bulle = (r) => {
    const a = accords.find((x) => x.commande === r.id);
    return a ? `<p><small>L'acheteur accepte que son prénom soit affiché. ${a.autorisee ? "<b>Bulle affichée sur la page Livres.</b>" : "En attente de votre autorisation."}</small><br>
<form method="post" action="/admin/commandes/bulle"><input type="hidden" name="id" value="${r.id}"><button${a.autorisee ? ' class="rouge"' : ""}>${a.autorisee ? "Retirer la bulle" : "Autoriser la bulle"}</button></form></p>` : "";
  };
  return page("Commandes", `<h1>Commandes (${results.length})</h1><p><a href="/admin/export.csv">Exporter pour Excel</a></p>` +
    (results.map((r) => `<article><strong>${e(r.prenom || r.email)} ${e(r.nom)}</strong> · ${e(r.livre)}<br><small>${e(r.cree_le)} · ${e(r.ville)} ${e(r.email)}</small><br>
${r.whatsapp ? `<a href="${lienWhatsApp(r.whatsapp)}" rel="noreferrer">WhatsApp ${e(r.whatsapp)}</a>` : ""}${bulle(r)}${actions("commandes", r)}</article>`).join("") || "<p>Aucune commande pour le moment.</p>"));
}

async function pageMessages(env) {
  const { results } = await env.DB.prepare("SELECT * FROM messages ORDER BY id DESC LIMIT 200").all();
  return page("Messages", `<h1>Messages (${results.length})</h1>` +
    (results.map((r) => `<article><strong>${e(r.nom)}</strong> ${e(r.entreprise)}<br><small>${e(r.cree_le)} · ${e(r.besoin)} · ${e(r.budget)}</small>
<p style="white-space:pre-wrap">${e(r.message)}</p>${r.email ? `<a href="mailto:${encodeURIComponent(r.email)}">${e(r.email)}</a> ` : ""}${r.tel ? `<a href="${lienWhatsApp(r.tel)}" rel="noreferrer">WhatsApp ${e(r.tel)}</a>` : ""}${actions("messages", r)}</article>`).join("") || "<p>Aucun message pour le moment.</p>"));
}

// Une liste avec une petite barre proportionnelle. (La sécurité de la page interdit le code dans les styles en ligne.)
const barres = (titre, lignes) => {
  const max = Math.max(1, ...lignes.map((l) => l.n));
  return `<h2>${titre}</h2>` + (lignes.length
    ? `<table>${lignes.map((l) => `<tr><td>${e(l.nom)}</td><td><progress max="${max}" value="${l.n}"></progress></td><td>${l.n}</td></tr>`).join("")}</table>`
    : "<p><small>Rien pour le moment.</small></p>");
};

async function pageVisites(env, url) {
  const jours = url.searchParams.get("jours") === "7" ? 7 : 30;
  const c = await chiffres(env, jours);
  const bloc = (n, texte) => `<article><b>${n}</b>${texte}</article>`;
  return page("Visites", `<h1>Visites, ${jours} derniers jours</h1><p><a href="/admin?jours=7">7 jours</a> · <a href="/admin?jours=30">30 jours</a></p>
<div class="chiffres">${bloc(c.visites, "pages vues")}${bloc(c.visiteurs, "visiteurs par jour, cumulés")}${bloc(c.cv, "ouvertures du CV")}${bloc(c.commandes, "commandes")}</div>
${barres("Par jour", c.parJour)}${barres("Pages les plus vues", c.pages)}${barres("Provenance", c.sources)}${barres("Appareils", c.appareils)}${barres("Clics importants", c.clics)}
<h2>Liens suivis</h2><p><small>Créez un lien par candidature : vous verrez s'il a été ouvert.</small></p>
<form method="post" action="/admin/liens"><input name="nom" placeholder="Ex. : Candidature Entreprise X" maxlength="60" required> <button>Créer un lien suivi</button></form>
${c.liens.map((l) => `<article><strong>${e(l.nom)}</strong><br>${e(url.origin)}/?s=${e(l.code)}<br><small>${l.n ? `${l.n} page(s) ouverte(s), dernière le ${e(l.dernier)}` : "Pas encore ouvert"}</small></article>`).join("")}`);
}

async function creerLien(request, env) {
  const f = await lireFormulaire(request), nom = f && champ(f, "nom", 60);
  if (!nom) return new Response("Donnez un nom au lien.", { status: 400 });
  const code = hex(crypto.getRandomValues(new Uint8Array(4)));
  await env.DB.prepare("INSERT INTO liens (code, nom) VALUES (?, ?)").bind(code, nom).run();
  return aller("/admin");
}
