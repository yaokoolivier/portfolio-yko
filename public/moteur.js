// Affiche un modèle : {{valeur}}, <sc-for> (répéter) et <sc-if> (afficher si).
function ykRendre(t, ctx, actions) {
  const lire = (k) => k.trim().split('.').reduce((a, p) => (a == null ? a : a[p]), ctx);
  const m = t.match(/<sc-(for|if)\b[^>]*>/);
  if (!m) {
    return t
      .replace(/onClick="\{\{([^}]+)\}\}"/g, (_, k) => 'data-clic="' + (actions.push(lire(k)) - 1) + '"')
      .replace(/\{\{([^}]+)\}\}/g, (_, k) => { const v = lire(k); return typeof v === 'function' ? '' : (v ?? ''); });
  }
  const balise = m[1], re = new RegExp('<sc-' + balise + '\\b|</sc-' + balise + '>', 'g');
  re.lastIndex = m.index + 1;
  let prof = 1, e;
  while (prof && (e = re.exec(t))) prof += e[0][1] === '/' ? -1 : 1;
  const dedans = t.slice(m.index + m[0].length, e.index), reste = t.slice(e.index + e[0].length);
  let sortie = '';
  if (balise === 'if') {
    if (lire(m[0].match(/value="\{\{([^}]+)\}\}"/)[1])) sortie = ykRendre(dedans, ctx, actions);
  } else {
    const liste = lire(m[0].match(/list="\{\{([^}]+)\}\}"/)[1]) || [], un = m[0].match(/as="(\w+)"/)[1];
    sortie = liste.map((x) => ykRendre(dedans, { ...ctx, [un]: x }, actions)).join('');
  }
  return ykRendre(t.slice(0, m.index), ctx, actions) + sortie + ykRendre(reste, ctx, actions);
}

// Base commune des pages : quand l'état change, seul ce qui diffère est mis à jour.
class DCLogic {
  constructor() { this.props = {}; }
  setState(o) { Object.assign(this.state, o); if (this.redessiner) this.redessiner(); }
}
function ykMettreAJour(ancien, neuf) {
  const a = [...ancien.childNodes], b = [...neuf.childNodes];
  b.forEach((n, i) => {
    const v = a[i];
    if (!v) return ancien.appendChild(n);
    if (v.nodeType !== n.nodeType || v.nodeName !== n.nodeName) return ancien.replaceChild(n, v);
    if (v.nodeType !== 1) { if (v.nodeValue !== n.nodeValue) v.nodeValue = n.nodeValue; return; }
    [...v.attributes].forEach((x) => { if (!n.hasAttribute(x.name)) v.removeAttribute(x.name); });
    [...n.attributes].forEach((x) => { if (v.getAttribute(x.name) !== x.value) v.setAttribute(x.name, x.value); });
    ykMettreAJour(v, n);
  });
  a.slice(b.length).forEach((v) => v.remove());
}
function ykDemarrer(Page) {
  const page = new Page(), modele = document.getElementById('modele');
  if (modele) {
    const zone = document.getElementById('app');
    let actions = [];
    page.redessiner = () => {
      actions = [];
      const t = document.createElement('template');
      t.innerHTML = ykRendre(modele.textContent, page.renderVals(), actions);
      ykMettreAJour(zone, t.content);
    };
    zone.addEventListener('click', (e) => {
      const el = e.target.closest('[data-clic]');
      if (el && actions[el.dataset.clic]) actions[el.dataset.clic](e);
    });
    page.redessiner();
  }
  if (page.componentDidMount) page.componentDidMount();
}
