// Résumé et prix de chaque livre, modifiables dans /admin/livres. Sans réglage, la page garde son texte d'origine.

export const PRIX_PAR_DEFAUT = 2500; // en FCFA
const PAGES = { "/livres": "fr", "/en/livres": "en" };
const RESUME = /(color: #2e2e48">)([^<]*)(<\/p><strong)/g;
const PRIX_AFFICHE = /(color: #271d76; margin-top: auto">)([^<]*)(<\/strong>)/g;
// Les cartes de la page sont dans le même ordre que les livres : commande-0, commande-1.
const numero = (i) => "commande-" + i;
const proteger = (t) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const afficher = (prix, langue) => prix.toLocaleString(langue === "en" ? "en-US" : "fr-FR").replace(/[\u202f\u00a0]/g, " ") + " FCFA";

async function reglages(env) {
  const { results } = await env.DB.prepare("SELECT * FROM reglages_livres").all();
  return Object.fromEntries(results.map((r) => [r.livre, r]));
}

export async function prixDe(env, livre) {
  const r = await env.DB.prepare("SELECT prix FROM reglages_livres WHERE livre = ?").bind(livre).first();
  return r?.prix || PRIX_PAR_DEFAUT;
}

export const estPageLivres = (chemin) => PAGES[chemin.replace(/\.html$/, "")];

// Sert la page Livres avec les résumés et les prix choisis dans le back-office.
export async function pagePublique(request, env, langue) {
  const demande = new Request(request);
  demande.headers.delete("If-None-Match");
  demande.headers.delete("If-Modified-Since");
  const reponse = await env.ASSETS.fetch(demande);
  if (reponse.status !== 200 || request.method !== "GET") return reponse;
  let choix;
  try { choix = await reglages(env); } catch (e) {
    console.error(JSON.stringify({ erreur: e.message }));
    return reponse; // La page reste affichée même si la base ne répond pas.
  }
  let i = 0, j = 0;
  const html = (await reponse.text())
    .replace(RESUME, (tout, a, texte, b) => { const t = choix[numero(i++)]?.["resume_" + langue]; return t ? a + proteger(t) + b : tout; })
    .replace(PRIX_AFFICHE, (tout, a, texte, b) => { const p = choix[numero(j++)]?.prix; return p ? a + afficher(p, langue) + b : tout; });
  const entetes = new Headers(reponse.headers);
  entetes.delete("ETag");
  entetes.delete("Content-Length");
  entetes.set("Cache-Control", "no-cache");
  return new Response(html, { status: 200, headers: entetes });
}

// Les formulaires « résumé et prix » du back-office, déjà remplis avec ce qui est en ligne.
export async function formulaires(env, o, url, titres) {
  const enLigne = {};
  for (const [chemin, langue] of Object.entries(PAGES)) {
    const page = await pagePublique(new Request(new URL(chemin, url)), env, langue);
    enLigne[langue] = page.ok ? [...(await page.text()).matchAll(RESUME)].map((m) => m[2]) : [];
  }
  const choix = await reglages(env);
  return Object.keys(titres).map((id, n) => {
    // Le texte repris de la page est déjà protégé pour le HTML ; un texte enregistré doit l'être ici.
    const texte = (l) => (choix[id]?.["resume_" + l] ? proteger(choix[id]["resume_" + l]) : enLigne[l][n] || "");
    return `<article><strong>${o.e(titres[id])}</strong>
<form method="post" action="/admin/livres/fiche"><input type="hidden" name="livre" value="${id}">
<p><label>Prix en FCFA<br><input type="number" name="prix" min="100" max="1000000" step="1" value="${choix[id]?.prix || PRIX_PAR_DEFAUT}" required></label></p>
<p><label>Résumé en français<br><textarea name="resume_fr" rows="4" maxlength="600" style="width:100%" required>${texte("fr")}</textarea></label></p>
<p><label>Résumé en anglais<br><textarea name="resume_en" rows="4" maxlength="600" style="width:100%" required>${texte("en")}</textarea></label></p>
<button>Enregistrer le résumé et le prix</button></form></article>`;
  }).join("");
}

export async function enregistrer(request, env, o, titres) {
  const f = await o.lireFormulaire(request);
  const id = f?.get("livre"), prix = Number(f?.get("prix"));
  const resume = (l) => (f.get("resume_" + l) || "").trim().replace(/\s+/g, " ").slice(0, 600);
  if (!f || !Object.hasOwn(titres, id)) return "Formulaire incomplet.";
  if (!Number.isInteger(prix) || prix < 100 || prix > 1000000) return "Le prix doit être un nombre entier d'au moins 100 FCFA.";
  if (!resume("fr") || !resume("en")) return "Les deux résumés sont nécessaires.";
  await env.DB.prepare(`INSERT INTO reglages_livres (livre, prix, resume_fr, resume_en) VALUES (?,?,?,?)
    ON CONFLICT(livre) DO UPDATE SET prix = excluded.prix, resume_fr = excluded.resume_fr, resume_en = excluded.resume_en`)
    .bind(id, prix, resume("fr"), resume("en")).run();
  return "Enregistré : la page Livres est à jour.";
}
