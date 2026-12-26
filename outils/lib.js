// Repère tous les textes d'une page (HTML, modèle, scripts) et les remplace.
const acorn = require('acorn'), walk = require('acorn-walk');
const ATTR = /\b(alt|title|aria-label|placeholder|content|data-info|data-nom|data-texte|value)="([^"]*)"/g;
const humain = (s) => /[A-Za-zÀ-ÿ]{2}/.test(s) && !/^(https?:|mailto:|tel:|#|\/|\.\.?\/|\.[\w-]+$|img\/|M[\d ]|data:)/.test(s.trim())
  && !/^[\w./-]+\.(html|png|jpe?g|webp|svg|pdf|js)$/.test(s.trim()) && !/^\s*\{\{[^}]*\}\}\s*$/.test(s);
function html(src, f) {
  return src.split(/(<!--[\s\S]*?-->|<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<(?:"[^"]*"|'[^']*'|[^'">])*>)/).map((p, i) => {
    if (i % 2 === 0) { const m = p.match(/^(\s*)([\s\S]*?)(\s*)$/); const t = humain(m[2]) ? f(m[2]) : m[2]; return m[1] + (f.nombres ? f.nombres(t) : t) + m[3]; }
    if (p.startsWith('<!--') || p.startsWith('<style')) return p;
    if (p.startsWith('<script')) {
      const m = p.match(/^(<script[^>]*>)([\s\S]*)(<\/script>)$/);
      return m[1] + (m[1].includes('text/template') ? html(m[2], f) : js(m[2], f)) + m[3];
    }
    return p.replace(ATTR, (t, n, v) => (humain(v) && !(n === 'content' && /width=|^#/.test(v)) ? `${n}="${f(v)}"` : t));
  }).join('');
}
function js(code, f) {
  if (!code.trim()) return code;
  const trous = [];
  const ast = acorn.parse(code, { ecmaVersion: 'latest' });
  const ajoute = (n, brut, q) => {
    if (f.nombres && /^[+−-]?[\d\s,.]+\s?(%|K|M\+?|FCFA|x)?\+?$/.test(brut) && f.nombres(brut) !== brut) return trous.push([n.start, n.end, q, f.nombres(brut)]);
    if (!humain(brut)) return;
    if (/<[a-z]/i.test(brut)) return trous.push([n.start, n.end, q, html(brut, f)]);
    if (!/[ À-ÿ’']/.test(brut.trim()) && !/^[A-ZÀ-Ý][a-zà-ÿ]{2,}\.?$/.test(brut.trim())) return;
    if (/(px|rem|vw|%|rgba?\(|gradient|cubic-bezier|translate|scale\()|^[\w-]+:|^[.#\[]|;/.test(brut) && !/[À-ÿ]/.test(brut)) return;
    trous.push([n.start, n.end, q, f(brut)]);
  };
  walk.full(ast, (n) => {
    if (n.type === 'Literal' && typeof n.value === 'string') ajoute(n, n.value, code[n.start]);
    if (n.type === 'TemplateElement') ajoute(n, n.value.raw, '');
  });
  trous.sort((a, b) => b[0] - a[0]);
  for (const [a, b, q, v] of trous) {
    const e = q ? q + v.replace(/\\/g, '\\\\').replace(new RegExp(q, 'g'), '\\' + q).replace(/\n/g, '\\n') + q : v;
    if (f.ecrit) code = code.slice(0, a) + e + code.slice(b);
  }
  return code;
}
module.exports = { html, js };
