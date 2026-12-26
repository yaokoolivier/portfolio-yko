// Codes promo : créés dans /admin/codes, vérifiés uniquement par le serveur.

const FORME = /^[A-Z0-9-]{3,20}$/;
export const normaliser = (c) => String(c || "").trim().toUpperCase().slice(0, 30);
// Un code « utilisé » est un code avec lequel un vrai paiement a réussi.
export const UTILISATIONS = "(SELECT COUNT(*) FROM codes_utilises u JOIN paiements p USING (reference) WHERE u.code = codes.code AND p.paye_le IS NOT NULL AND p.essai = 0)";

// Renvoie { code, pourcent, prix } si le code vaut pour ce livre, sinon null.
export async function appliquer(env, saisi, livre, prixNormal) {
  const code = normaliser(saisi);
  if (!FORME.test(code)) return null;
  const c = await env.DB.prepare(`SELECT pourcent FROM codes WHERE code = ? AND actif = 1 AND (livre = '' OR livre = ?)
    AND (fin = '' OR date('now') <= fin) AND (max = 0 OR ${UTILISATIONS} < max)`).bind(code, livre).first();
  return c && { code, pourcent: c.pourcent, prix: Math.round(prixNormal * (100 - c.pourcent) / 100) };
}

export async function pageCodes(env, o, url, titres, message = "") {
  const { results } = await env.DB.prepare(`SELECT *, ${UTILISATIONS} AS utilise FROM codes ORDER BY cree_le DESC, code`).all();
  const liste = results.map((c) => {
    const lien = `${url.origin}/livres?code=${c.code}${c.livre ? "&livre=" + c.livre : ""}`;
    return `<article><strong>${o.e(c.code)}</strong> · −${c.pourcent} % · ${c.actif ? "actif" : "<b>désactivé</b>"}<br>
<small>${o.e(titres[c.livre] || "Tous les livres")} · ${c.fin ? "jusqu'au " + o.e(c.fin.split("-").reverse().join("/")) : "sans date limite"} · utilisé ${c.utilise} fois${c.max ? " sur " + c.max : ""}</small>
<p>Lien à envoyer :<br><a href="${o.e(lien)}">${o.e(lien)}</a></p>
<form method="post" action="/admin/codes/etat"><input type="hidden" name="code" value="${o.e(c.code)}"><button${c.actif ? ' class="rouge"' : ""}>${c.actif ? "Désactiver" : "Réactiver"}</button></form></article>`;
  }).join("");
  return o.page("Codes promo", `<h1>Codes promo</h1>${message}
<article><form method="post" action="/admin/codes">
<p><label>Code (ex. NOEL20)<br><input name="code" minlength="3" maxlength="20" pattern="[A-Za-z0-9\\-]+" required></label></p>
<p><label>Réduction en %<br><input name="pourcent" type="number" min="1" max="100" required></label></p>
<p><small>À 100 %, le livre est offert, sans passer par Paystack : le nombre d'utilisations devient obligatoire.</small></p>
<p><label>Livre<br><select name="livre"><option value="">Tous les livres</option>${Object.entries(titres).map(([id, t]) => `<option value="${id}">${o.e(t)}</option>`).join("")}</select></label></p>
<p><label>Valable jusqu'au (facultatif)<br><input name="fin" type="date"></label></p>
<p><label>Nombre d'utilisations au plus (facultatif)<br><input name="max" type="number" min="1" max="100000"></label></p>
<button>Créer le code</button></form></article>${liste || "<p>Aucun code pour le moment.</p>"}`);
}

export async function creerCode(request, env, o, url, titres) {
  const dire = (m) => pageCodes(env, o, url, titres, `<p role="alert"><strong>${m}</strong></p>`);
  const f = await o.lireFormulaire(request);
  const code = normaliser(f?.get("code")), pourcent = Number(f?.get("pourcent")), livre = f?.get("livre") || "",
    fin = f?.get("fin") || "", max = Number(f?.get("max") || 0);
  if (!FORME.test(code)) return dire("Le code doit faire 3 à 20 caractères : lettres sans accent, chiffres ou tiret.");
  if (!Number.isInteger(pourcent) || pourcent < 1 || pourcent > 100) return dire("La réduction doit aller de 1 à 100 %.");
  if ((livre && !Object.hasOwn(titres, livre)) || (fin && !/^\d{4}-\d{2}-\d{2}$/.test(fin)) || !Number.isInteger(max) || max < 0) return dire("Formulaire incomplet.");
  if (pourcent === 100 && !max) return dire("Pour un livre offert (100 %), indiquez le nombre d'utilisations.");
  const r = await env.DB.prepare("INSERT OR IGNORE INTO codes (code, pourcent, livre, fin, max) VALUES (?,?,?,?,?)").bind(code, pourcent, livre, fin, max).run();
  return dire(r.meta.changes ? "Code " + code + " créé." : "Ce code existe déjà.");
}

export async function changerEtat(request, env, o, url, titres) {
  const f = await o.lireFormulaire(request);
  await env.DB.prepare("UPDATE codes SET actif = 1 - actif WHERE code = ?").bind(normaliser(f?.get("code"))).run();
  return pageCodes(env, o, url, titres);
}
