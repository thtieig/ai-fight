// A tiny fake page: just enough DOM for the adapters' read-only ops.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Supports selectors: compounds of a tag name and [attr] / [attr="v"] (`button`, `a[aria-current="page"]`),
// descendant combinators (`[data-test-id="x"] button`), and comma lists of those.
const compound = part => {
  const tag = (part.match(/^[a-z][\w-]*/) || [null])[0];
  const attrs = [...part.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)].map(m => [m[1], m[2]]);
  return n => (!tag || n.tag === tag) && attrs.every(([k, v]) => (v === undefined ? k in n.attrs : n.attrs[k] === v));
};
function matchesSel(n, sel) {
  const parts = sel.trim().split(/\s+/).map(compound);
  if (!parts.pop()(n)) return false;
  let p = n.parent;
  for (let i = parts.length - 1; i >= 0; i--) {
    while (p && !parts[i](p)) p = p.parent;
    if (!p) return false;
    p = p.parent;
  }
  return true;
}

export function el({ attrs = {}, text = '', children = [], onClick } = {}) {
  const e = {
    tag: attrs.tag || 'div', attrs, children, innerText: text, disabled: false, isConnected: true, parent: null,
    getAttribute: k => attrs[k] ?? null,
    click() { onClick?.(e); },
    add(...kids) { for (const k of kids) { k.parent = e; children.push(k); } return e; },
    matches(sel) { return sel.split(',').some(s => matchesSel(e, s)); },
    closest(sel) { for (let n = e; n; n = n.parent) if (n.matches(sel)) return n; return null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = n => n.children.forEach(c => { c.parent ??= n; if (c.matches(sel)) out.push(c); walk(c); });
      walk(e);
      return out;
    },
    querySelector(sel) { return e.querySelectorAll(sel)[0] ?? null; },
    focus() {},
  };
  // innerHTML: only what the ChatGPT adapter writes (<p>…</p> paragraphs, <p><br></p> for an empty one)
  let html = '';
  Object.defineProperty(e, 'innerHTML', {
    get: () => html,
    set(v) {
      html = v;
      const unesc = x => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
      e.innerText = [...v.matchAll(/<p>(.*?)<\/p>/g)].map(m => (m[1] === '<br>' ? '' : unesc(m[1]))).join('\n');
    },
  });
  for (const c of children) c.parent = e;
  return e;
}

export function page(children, { title = 'Chat' } = {}) {
  const root = el({ children });
  return { ...root, visibilityState: 'visible', title, querySelectorAll: root.querySelectorAll, querySelector: root.querySelector };
}

export function loadAdapter(site, doc, { search = '', pathname = '/', host = 'example.com' } = {}) {
  const ctx = { console, document: doc, location: { href: `https://${host}${pathname}${search}`, search, pathname, hostname: host },
    Node: { DOCUMENT_POSITION_FOLLOWING: 4 }, setTimeout,
    getSelection: () => ({ selectAllChildren() {}, removeAllRanges() {}, addRange() {} }), KeyboardEvent: class { constructor(t, o) { Object.assign(this, o, { type: t }); } } };
  ctx.globalThis = ctx;
  for (const f of ['common.js', `${site}.js`])
    vm.runInNewContext(readFileSync(new URL(`../extension/adapters/${f}`, import.meta.url), 'utf8'), ctx);
  return ctx.AIF_SITE;
}
