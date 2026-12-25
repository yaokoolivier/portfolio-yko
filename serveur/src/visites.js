// Statistiques de visites, sans traceur publicitaire et sans garder d'adresse IP.

const ROBOTS = /bot|crawl|spider|preview|facebookexternalhit|whatsapp\/|curl|wget|python|headless/i;
export const CLICS = ["WhatsApp", "E-mail", "LinkedIn", "Facebook", "X"];

const hex = (o) => [...new Uint8Array(o)].map((x) => x.toString(16).padStart(2, "0")).join("");

// Empreinte d'un visiteur, valable une seule journée : le « sel » du jour est ensuite effacé.
async function empreinte(request, env) {
  const jour = new Date().toISOString().slice(0, 10);
  const [, , lecture] = await env.DB.batch([
    env.DB.prepare("DELETE FROM sels WHERE jour < ?").bind(jour),
    env.DB.prepare("INSERT OR IGNORE INTO sels (jour, sel) VALUES (?, ?)").bind(jour, crypto.randomUUID()),
    env.DB.prepare("SELECT sel FROM sels WHERE jour = ?").bind(jour),
  ]);
  const texte = [lecture.results[0].sel, request.headers.get("CF-Connecting-IP") || "local", request.headers.get("User-Agent") || ""].join("|");
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte))).slice(0, 24);
}

// D'où vient la visite : lien suivi (?s=code), autre site, ou accès direct.
async function provenance(request, env) {
  const url = new URL(request.url), code = url.searchParams.get("s");
  if (code) {
    const lien = await env.DB.prepare("SELECT code FROM liens WHERE code = ?").bind(code.slice(0, 40)).first();
    if (lien) return "lien:" + lien.code;
  }
  let hote = "";
  try { hote = new URL(request.headers.get("Referer")).hostname.replace(/^(www|m|l|lm)\./, ""); } catch {}
  if (!hote) return "Accès direct";
  return hote === url.hostname ? null : hote; // null = simple passage d'une page à l'autre
}

// Enregistre une ligne. Les robots et vos propres visites (cookie « moi ») ne comptent pas.
export async function noter(request, env, type, page) {
  const agent = request.headers.get("User-Agent") || "";
  if (!agent || ROBOTS.test(agent) || /(^|;\s*)moi=1/.test(request.headers.get("Cookie") || "")) return;
  const appareil = /ipad|tablet/i.test(agent) ? "Tablette" : /mobi|android|iphone/i.test(agent) ? "Téléphone" : "Ordinateur";
  await env.DB.prepare("INSERT INTO visites (type, page, source, appareil, visiteur) VALUES (?,?,?,?,?)")
    .bind(type, page, type === "clic" ? null : await provenance(request, env), appareil, await empreinte(request, env)).run();
}

// Tous les chiffres de la page « Visites », sur « jours » jours.
export async function chiffres(env, jours) {
  const depuis = new Date(Date.now() - (jours - 1) * 86400000).toISOString().slice(0, 10);
  const q = (sql) => env.DB.prepare(sql).bind(depuis);
  const r = await env.DB.batch([
    q("SELECT COUNT(*) AS visites, COUNT(DISTINCT visiteur || substr(quand,1,10)) AS visiteurs FROM visites WHERE type='page' AND quand >= ?"),
    q("SELECT COUNT(*) AS n FROM visites WHERE type='cv' AND quand >= ?"),
    q("SELECT COUNT(*) AS n FROM commandes WHERE cree_le >= ?"),
    q("SELECT substr(quand,1,10) AS nom, COUNT(*) AS n FROM visites WHERE type='page' AND quand >= ? GROUP BY nom ORDER BY nom"),
    q("SELECT page AS nom, COUNT(*) AS n FROM visites WHERE type='page' AND quand >= ? GROUP BY page ORDER BY n DESC LIMIT 8"),
    q("SELECT COALESCE(l.nom, v.source) AS nom, COUNT(*) AS n FROM visites v LEFT JOIN liens l ON v.source = 'lien:' || l.code WHERE v.type='page' AND v.source IS NOT NULL AND v.quand >= ? GROUP BY nom ORDER BY n DESC LIMIT 8"),
    q("SELECT appareil AS nom, COUNT(*) AS n FROM visites WHERE type='page' AND quand >= ? GROUP BY nom ORDER BY n DESC"),
    q("SELECT page AS nom, COUNT(*) AS n FROM visites WHERE type='clic' AND quand >= ? GROUP BY page ORDER BY n DESC"),
    env.DB.prepare("SELECT l.code, l.nom, COUNT(v.quand) AS n, MAX(v.quand) AS dernier FROM liens l LEFT JOIN visites v ON v.source = 'lien:' || l.code GROUP BY l.code ORDER BY l.cree_le DESC"),
    env.DB.prepare("DELETE FROM visites WHERE quand < datetime('now','-13 months')"),
  ]);
  const [total, cv, commandes, parJour, pages, sources, appareils, clics, liens] = r.map((x) => x.results);
  return { ...total[0], cv: cv[0].n, commandes: commandes[0].n, parJour, pages, sources, appareils, clics, liens };
}
