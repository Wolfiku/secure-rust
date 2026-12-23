/* Kleine Laufzeit, damit die Entwürfe ohne Server im Browser laufen.
   Nur für die Ansicht der Entwürfe. Nicht in die echten Apps übernehmen. */
(function () {
  document.head.insertAdjacentHTML('beforeend', '<style>x-dc{display:none}</style>');
  class DCLogic {
    constructor(props) { this.props = props || {}; this.state = {}; }
    setState(p, cb) { Object.assign(this.state, typeof p === 'function' ? p(this.state) : p); this.__draw(); if (cb) cb(); }
    forceUpdate() { this.__draw(); }
  }
  const get = (path, scope) => {
    path = path.trim();
    if (path === 'true') return true; if (path === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), scope);
  };
  const WHOLE = /^\s*\{\{([^}]+)\}\}\s*$/;
  const value = (s, scope) => { const m = s.match(WHOLE); return m ? get(m[1], scope) : s.replace(/\{\{([^}]+)\}\}/g, (_, p) => { const v = get(p, scope); return v == null ? '' : v; }); };
  const build = (node, scope, out) => {
    if (node.nodeType === 3) { const v = value(node.data, scope); out.push(document.createTextNode(node.data.includes('{{') ? (v == null || v === false ? '' : String(v)) : node.data)); return; }
    if (node.nodeType !== 1) return;
    const tag = node.localName;
    if (tag === 'sc-if') { if (value(node.getAttribute('value') || '', scope)) node.childNodes.forEach((c) => build(c, scope, out)); return; }
    if (tag === 'sc-for') { const as = node.getAttribute('as') || 'item'; (value(node.getAttribute('list') || '', scope) || []).forEach((it, i) => { const s = Object.create(scope); s[as] = it; s.$index = i; node.childNodes.forEach((c) => build(c, s, out)); }); return; }
    const el = node.cloneNode(false); el.__h = {}; el.__p = {};
    for (const a of [...node.attributes]) {
      const n = a.name.toLowerCase();
      if (n.startsWith('hint-')) { el.removeAttribute(a.name); continue; }
      if (n.startsWith('on')) { el.removeAttribute(a.name); const f = value(a.value, scope); if (typeof f === 'function') el.__h[n.slice(2)] = f; continue; }
      if (n === 'defaultvalue' || n === 'defaultchecked' || (n === 'value' && /^(input|select|textarea)$/.test(tag)) || n === 'checked') { el.removeAttribute(a.name); el.__p[n] = value(a.value, scope); continue; }
      if (a.value.includes('{{')) { const v = value(a.value, scope); if (v == null || v === false) el.removeAttribute(a.name); else el.setAttribute(a.name, v === true ? '' : v); }
    }
    const kids = []; node.childNodes.forEach((c) => build(c, scope, kids)); kids.forEach((k) => el.appendChild(k));
    out.push(el);
  };
  const bind = (el) => {
    if (el.nodeType !== 1) return;
    for (const n in el.__h) {
      const live = n === 'change' && ((el.localName === 'input' && !/^(checkbox|radio)$/.test(el.type)) || el.localName === 'textarea') ? 'input' : n;
      el.__on = el.__on || {};
      if (!el.__on[n]) { el.__on[n] = 1; el.addEventListener(live, (e) => { const f = el.__h[n]; if (f) f(e); }); }
    }
  };
  const props = (el, first) => {
    const p = el.__p || {};
    if (first && 'defaultvalue' in p) el.value = p.defaultvalue == null ? '' : p.defaultvalue;
    if (first && 'defaultchecked' in p) el.checked = !!p.defaultchecked;
    if ('value' in p && el.value !== String(p.value == null ? '' : p.value)) el.value = p.value == null ? '' : p.value;
    if ('checked' in p) el.checked = !!p.checked;
  };
  const init = (el) => { if (el.nodeType !== 1) return; [...el.childNodes].forEach(init); bind(el); props(el, true); };
  const morph = (parent, next) => {
    const old = [...parent.childNodes];
    next.forEach((n, i) => {
      const o = old[i];
      if (!o) { parent.appendChild(n); init(n); return; }
      if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) { parent.replaceChild(n, o); init(n); return; }
      if (n.nodeType === 3) { if (o.data !== n.data) o.data = n.data; return; }
      [...o.attributes].forEach((a) => { if (!n.hasAttribute(a.name)) o.removeAttribute(a.name); });
      [...n.attributes].forEach((a) => { if (o.getAttribute(a.name) !== a.value) o.setAttribute(a.name, a.value); });
      o.__h = n.__h; o.__p = n.__p; morph(o, [...n.childNodes]); bind(o); props(o, false);
    });
    old.slice(next.length).forEach((o) => o.remove());
  };
  document.addEventListener('submit', (e) => e.preventDefault());
  document.addEventListener('DOMContentLoaded', () => {
    const x = document.querySelector('x-dc'); if (!x) return;
    const h = x.querySelector('helmet'); if (h) { [...h.childNodes].forEach((c) => document.head.appendChild(c)); h.remove(); }
    const tpl = [...x.childNodes]; const root = document.createElement('div'); x.replaceWith(root);
    const src = document.querySelector('script[data-dc-script]');
    const C = new Function('DCLogic', src.textContent + '\nreturn Component;')(DCLogic);
    const c = new C({}); let queued = false;
    const draw = () => { const out = []; const v = c.renderVals(); tpl.forEach((t) => build(t, v, out)); morph(root, out); };
    c.__draw = () => { if (queued) return; queued = true; Promise.resolve().then(() => { queued = false; draw(); }); };
    draw(); if (c.componentDidMount) c.componentDidMount();
  });
})();
