import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeRead, setupText, panelView, setupSummary } from '../extension/src/chats.js';

const gpt = (o = {}) => ({ items: [{ name: 'Personalized', value: 'Unpersonalized' }, { name: 'Think', value: 'off' }], temporary: true, fresh: true, ...o });
const gem = (o = {}) => ({ items: [{ name: 'Mode', value: 'Pro' }], temporary: true, fresh: true, ...o });
const fail = code => Object.assign(new Error('x'), { code });
const view = (o = {}) => panelView({ open: true, opening: false, reads: { chatgpt: mergeRead(null, gpt()), gemini: mergeRead(null, gem()) }, question: 'Q?', running: false, wantTemporary: true, ...o });

test('setupText formats items', () => {
  assert.equal(setupText(gpt().items), 'Unpersonalized · Think off');
  assert.equal(setupText([{ name: 'Think', value: 'on' }]), 'Think on');
  assert.equal(setupText(gem().items), 'Mode: Pro');
  assert.equal(setupText([{ name: 'Think', value: null }, { name: 'Mode', value: null }]), "Think: ? · Mode: ?");
  assert.equal(setupText([]), '');
});

test('three failed reads before "couldn\'t read"', () => {
  let r = mergeRead(null, gpt());
  r = mergeRead(r, fail('TIMEOUT'));
  assert.equal(r.fails, 1); assert.equal(r.ok, true);
  assert.equal(r.items[1].value, 'off', 'the last good value stays');
  r = mergeRead(r, { error: fail('NOT_FOUND') });
  assert.equal(r.ok, true);
  r = mergeRead(r, fail('NO_TAB'));
  assert.equal(r.fails, 3); assert.equal(r.ok, false);
  assert.equal(r.fresh, true, 'a failed read alone does not say the chat was used');
  const v = view({ reads: { chatgpt: r, gemini: mergeRead(null, gem()) } });
  assert.equal(v.rows.chatgpt.problem, "couldn't read, check in the window");
  assert.equal(v.button, 'start'); assert.equal(v.enabled, true, "couldn't read never blocks");
  r = mergeRead(r, gpt());
  assert.equal(r.fails, 0); assert.equal(r.ok, true);
});

test('a closed tab blocks start', () => {
  for (const code of ['CLOSED', 'NAVIGATED']) {
    const r = mergeRead(mergeRead(null, gpt()), fail(code));
    assert.equal(r.fresh, false);
    const v = view({ reads: { chatgpt: r, gemini: mergeRead(null, gem()) } });
    assert.equal(v.rows.chatgpt.problem, 'not a new chat any more');
    assert.equal(v.button, 'open');
    assert.equal(v.enabled, true);
    assert.equal(v.hint, "ChatGPT isn't a new chat any more: Open new chats");
  }
});

test('a used chat blocks start with a hint', () => {
  const v = view({ reads: { chatgpt: mergeRead(null, gpt()), gemini: mergeRead(null, gem({ fresh: false })) } });
  assert.equal(v.button, 'open');
  assert.equal(v.rows.gemini.problem, 'not a new chat any more');
  assert.equal(v.rows.chatgpt.problem, '');
  assert.equal(v.hint, "Gemini isn't a new chat any more: Open new chats");
});

test('not temporary is shown but does not block', () => {
  const v = view({ reads: { chatgpt: mergeRead(null, gpt({ temporary: false, items: [{ name: 'Think', value: 'on' }] })), gemini: mergeRead(null, gem()) } });
  assert.equal(v.rows.chatgpt.text, 'Think on · Normal chat');
  assert.equal(v.rows.chatgpt.problem, 'not temporary');
  assert.equal(v.rows.gemini.text, 'Mode: Pro · Temporary');
  assert.equal(v.button, 'start'); assert.equal(v.enabled, true);
  const n = view({ wantTemporary: false, reads: { chatgpt: mergeRead(null, gpt({ temporary: false })), gemini: mergeRead(null, gem({ temporary: false })) } });
  assert.equal(n.rows.chatgpt.problem, '');
});

test('empty question: start disabled with hint', () => {
  const v = view({ question: '   ' });
  assert.equal(v.button, 'start'); assert.equal(v.enabled, false);
  assert.equal(v.hint, 'Type your question, then Start');
  assert.equal(view({ running: true }).enabled, false);
  assert.equal(view().hint, '');
});

test('not opened: open button, enabled unless running', () => {
  const v = panelView({ open: false, opening: false, reads: { chatgpt: null, gemini: null }, question: '', running: false, wantTemporary: true });
  assert.equal(v.button, 'open'); assert.equal(v.enabled, true);
  assert.equal(v.rows.chatgpt.text, 'Not opened yet.'); assert.equal(v.rows.gemini.problem, '');
  const o = panelView({ open: false, opening: true, reads: { chatgpt: null, gemini: null }, question: 'Q', running: false, wantTemporary: true });
  assert.equal(o.rows.gemini.text, 'Opening…'); assert.equal(o.enabled, false);
  assert.equal(panelView({ open: false, opening: false, reads: {}, question: 'Q', running: true, wantTemporary: true }).enabled, false);
});

test('open but not read yet: start waits for the first read', () => {
  const v = view({ reads: { chatgpt: null, gemini: mergeRead(null, gem()) } });
  assert.equal(v.rows.chatgpt.text, 'Reading…');
  assert.equal(v.button, 'start'); assert.equal(v.enabled, false);
});

test('setupSummary gives the row texts', () => {
  const reads = { chatgpt: mergeRead(null, gpt()), gemini: mergeRead(null, gem()) };
  assert.deepEqual(setupSummary(reads), { chatgpt: 'Unpersonalized · Think off · Temporary', gemini: 'Mode: Pro · Temporary' });
});

test('a chat never read successfully keeps Start disabled (0.6.0 review)', () => {
  const v = view({ reads: { chatgpt: mergeRead(null, fail('TIMEOUT')), gemini: mergeRead(null, gem()) } });
  assert.equal(v.rows.chatgpt.text, 'Reading…');
  assert.equal(v.button, 'start'); assert.equal(v.enabled, false);
});

test('setupText shows Gemini model and thinking level', () => {
  assert.equal(setupText([{ name: 'Mode', value: 'Hydrogen' }, { name: 'Thinking', value: 'Low' }]), 'Mode: Hydrogen · Thinking: Low');
});
