import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mdToHtml } from '../extension/src/markdown.js';
import { toMarkdown, toHtmlReport, reportFileName } from '../extension/src/transcript.js';

test('markdown: never lets page or model text become HTML', () => {
  const h = mdToHtml('<img src=x onerror=alert(1)> **<b>x</b>** [click](javascript:alert(1))');
  assert.ok(!h.includes('<img'));
  assert.ok(!h.includes('<b>x'));
  assert.ok(!h.includes('href="javascript'));
  assert.ok(h.includes('&lt;img'));
});
test('markdown: headings, bold, italic, code, links', () => {
  const h = mdToHtml('## Agenzie\nUna **Rossi** e *Bianchi* con `3%` vedi [sito](https://a.example/x?a=1&b=2) o https://b.example');
  assert.ok(h.includes('<h2>Agenzie</h2>'));
  assert.ok(h.includes('<strong>Rossi</strong>'));
  assert.ok(h.includes('<em>Bianchi</em>'));
  assert.ok(h.includes('<code>3%</code>'));
  assert.ok(h.includes('<a href="https://a.example/x?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">sito</a>'));
  assert.ok(h.includes('<a href="https://b.example"'));
});
test('markdown: lists (nested), tables, quotes, rules, code blocks', () => {
  const h = mdToHtml('1. uno\n2. due\n   - sotto\n\n| Agenzia | Provvigione |\n|---|---:|\n| Rossi | 3% |\n\n> nota\n\n---\n\n```\na < b\n```');
  assert.match(h, /<ol><li>uno<\/li><li>due<ul><li>sotto<\/li><\/ul><\/li><\/ol>/);
  assert.match(h, /<table><thead><tr><th>Agenzia<\/th><th>Provvigione<\/th><\/tr><\/thead><tbody><tr><td>Rossi<\/td><td>3%<\/td><\/tr><\/tbody><\/table>/);
  assert.ok(h.includes('<blockquote><p>nota</p></blockquote>'));
  assert.ok(h.includes('<hr>'));
  assert.ok(h.includes('<pre><code>a &lt; b</code></pre>'));
});
test('markdown: plain lines in a paragraph keep their line breaks', () => {
  assert.equal(mdToHtml('riga uno\nriga due'), '<p>riga uno<br>riga due</p>');
});

const msg = (text, sources = []) => ({ prompt: 'p', text, sources, status: { kind: 'DISPUTED', claims: null, missing: false } });
const state = {
  id: 'd1', createdAt: '2026-12-10T10:00:00Z', question: 'Is a tomato a fruit?', status: 'done',
  outcome: { agreed: true, rounds: 1 }, summary: { side: 'chatgpt', text: '**Yes**, botanically.' },
  rounds: [
    { chatgpt: msg('GPT opening'), gemini: msg('GEM opening', ['https://a.example']) },
    { chatgpt: msg('GPT r1\nSTATUS: AGREED'), gemini: msg('GEM r1\nSTATUS: AGREED') },
  ],
};

test('markdown export: final answer first, then how they got there', () => {
  const md = toMarkdown(state);
  for (const s of ['Is a tomato a fruit?', 'agreed after 1 round', '## Final answer', '**Yes**, botanically.', '### Opening', '### Round 1', '#### ChatGPT', '#### Gemini', 'GEM r1', '- https://a.example'])
    assert.ok(md.includes(s), 'missing: ' + s);
  assert.ok(md.indexOf('## Final answer') < md.indexOf('### Opening'));
});
test('markdown export handles a missing reply and no final answer', () => {
  const md = toMarkdown({ ...state, status: 'stopped', summary: null, outcome: null, rounds: [{ chatgpt: msg('only gpt'), gemini: null }] });
  assert.ok(md.includes('only gpt'));
  assert.ok(md.includes('(no reply)'));
});
test('HTML report is a standalone formatted page with the answer rendered', () => {
  const h = toHtmlReport(state);
  assert.ok(h.startsWith('<!DOCTYPE html>'));
  assert.ok(h.includes('<style>'));
  assert.ok(h.includes('<strong>Yes</strong>, botanically.'));
  assert.ok(h.includes('Is a tomato a fruit?'));
  assert.ok(h.includes('<details'));
  assert.ok(!h.includes('<script'));
  const evil = toHtmlReport({ ...state, question: '<script>x</script>' });
  assert.ok(!evil.includes('<script>x'));
});
test('report file name has the date and a slug of the question', () => {
  assert.equal(reportFileName(state, 'html'), 'ai-fight-2026-12-10-is-a-tomato-a-fruit.html');
  assert.equal(reportFileName({ ...state, question: 'Quali agenzie devo contattare a Bologna per vendere?' }, 'md'), 'ai-fight-2026-12-10-quali-agenzie-devo-contattare-a-bologna.md');
});
test("reports show each chat's questions, your answers and their updated answers", () => {
  const s = { ...state, clarify: { done: true, assume: ['gemini'], asks: [{
    questions: { chatgpt: ['Zona?'], gemini: ['Budget?'] }, answers: { chatgpt: 'Bologna centro', gemini: '' },
    replies: { chatgpt: { text: '**Updated** answer', sources: [] } } }] } };
  for (const out of [toMarkdown(s), toHtmlReport(s)]) {
    for (const x of ['Zona?', 'Budget?', 'Bologna centro', 'Updated']) assert.ok(out.includes(x), 'missing ' + x);
    assert.ok(out.includes('skipped'));
  }
});

test('report shows the chats setup', () => {
  const line = 'ChatGPT: Unpersonalized · Think off · Temporary; Gemini: Mode: Pro · Temporary';
  const s = { ...state, setup: { chatgpt: 'Unpersonalized · Think off · Temporary', gemini: 'Mode: Pro · Temporary' } };
  assert.ok(toMarkdown(s).includes(`**Chats:** ${line}`));
  assert.ok(toHtmlReport(s).includes(line));
  const odd = toHtmlReport({ ...state, setup: { chatgpt: 'Mode: <b>x</b>', gemini: 'y' } });
  assert.ok(odd.includes('Mode: &lt;b&gt;x&lt;/b&gt;'));
  assert.ok(!toMarkdown(state).includes('**Chats:**'));
  assert.ok(!toHtmlReport(state).includes('Chats:'));
});
