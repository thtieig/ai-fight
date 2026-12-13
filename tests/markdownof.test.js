// Replies are read from the page as Markdown (not innerText), so formatting survives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const ctx = { console }; ctx.globalThis = ctx;
vm.runInNewContext(readFileSync(new URL('../extension/adapters/common.js', import.meta.url), 'utf8'), ctx);
const { markdownOf } = ctx.AIF;

// Tiny DOM stand-in: enough for the walker (nodeType, tagName, childNodes, children, attributes, matches, querySelector).
const t = s => ({ nodeType: 3, nodeValue: s, get textContent() { return s; } });
function h(tag, attrs = {}, ...kids) {
  kids = kids.map(k => (typeof k === 'string' ? t(k) : k));
  const n = {
    nodeType: 1, tagName: tag.toUpperCase(), childNodes: kids, attrs,
    get children() { return kids.filter(k => k.nodeType === 1); },
    get textContent() { return kids.map(k => k.textContent).join(''); },
    getAttribute: a => attrs[a] ?? null,
    matches: sel => sel.split(',').map(s => s.trim()).some(s => (s.startsWith('.') ? (attrs.class ?? '').split(' ').includes(s.slice(1)) : s === tag)),
    querySelector: sel => { for (const k of n.children) { if (k.matches(sel)) return k; const f = k.querySelector(sel); if (f) return f; } return null; },
  };
  return n;
}

test('headings, bold, italic, links and paragraphs', () => {
  const md = markdownOf(h('div', {},
    h('h3', {}, 'Agenzie consigliate'),
    h('p', {}, 'Contatta ', h('strong', {}, 'Rossi Immobiliare'), ' e ', h('em', {}, 'Bianchi'), ' (', h('a', { href: 'https://rossi.example/' }, 'sito'), ').'),
    h('p', {}, 'STATUS: AGREED')));
  assert.equal(md, '### Agenzie consigliate\n\nContatta **Rossi Immobiliare** e *Bianchi* ([sito](https://rossi.example/)).\n\nSTATUS: AGREED');
});
test('nested lists keep their markers and indent', () => {
  const md = markdownOf(h('div', {}, h('ol', {},
    h('li', {}, h('p', {}, 'Uno')),
    h('li', {}, 'Due', h('ul', {}, h('li', {}, 'sotto a'), h('li', {}, 'sotto b'))))));
  assert.equal(md, '1. Uno\n2. Due\n   - sotto a\n   - sotto b');
});
test('tables become pipe tables', () => {
  const md = markdownOf(h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'Agenzia'), h('th', {}, 'Provvigione'))),
    h('tbody', {}, h('tr', {}, h('td', {}, 'Rossi'), h('td', {}, '3% + IVA')), h('tr', {}, h('td', {}, 'A|B'), h('td', {}, '2%')))));
  assert.equal(md, '| Agenzia | Provvigione |\n| --- | --- |\n| Rossi | 3% + IVA |\n| A\\|B | 2% |');
});
test('code blocks use the code element only; buttons, chips and hidden labels are dropped', () => {
  const md = markdownOf(h('div', {},
    h('pre', {}, h('div', {}, 'python', h('button', {}, 'Copy code')), h('code', {}, 'print(1)\n')),
    h('p', {}, 'Vedi ', h('source-inline-chip', {}, 'Reddit'), h('span', { class: 'cdk-visually-hidden' }, 'hidden'), 'fine')), { skip: 'source-inline-chip' });
  assert.equal(md, '```\nprint(1)\n```\n\nVedi fine');
});
