// Fixes from the 0.4.1 -> 0.5.1 bug review.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createDebate, runDebate, answerQuestions } from '../extension/src/engine.js';
import { normalizeSettings, answersPrompt } from '../extension/src/prompts.js';
import { sameMessage } from '../extension/src/side.js';
import { migrateDebate } from '../extension/src/storage.js';
import { toMarkdown, toHtmlReport } from '../extension/src/transcript.js';
import { fakeSide, fakeHooks } from './fakes.js';

const withQ = (ans, ...qs) => `${ans}\n\nQUESTIONS:\n${qs.map((q, i) => `${i + 1}. ${q}`).join('\n')}`;

test('ChatGPT text goes in by typing only: no synthetic paste that could become an attachment', async () => {
  const events = [], calls = [];
  const ed = { innerText: '', focus() {}, dispatchEvent(e) { events.push(e.type); } };
  const ctx = { console, getSelection: () => ({ selectAllChildren() {} }),
    document: { execCommand: c => { calls.push(c); if (c === 'insertText') ed.innerText = 'x'; return true; } },
    DataTransfer: class { setData() {} }, ClipboardEvent: class { constructor(t) { this.type = t; } }, setTimeout: f => f() };
  ctx.globalThis = ctx;
  vm.runInNewContext(readFileSync(new URL('../extension/adapters/common.js', import.meta.url), 'utf8'), ctx);
  assert.equal(await ctx.AIF.insertText(ed, 'hello', { paste: false }), 'insertText');
  assert.ok(!events.includes('paste'));
  assert.ok(calls.includes('insertText'));
});

test('answer messages quote the questions, so two rounds never look like the same message', () => {
  const a = answersPrompt(['Quante stanze?'], '3', true), b = answersPrompt(['Che budget?'], '500', true);
  assert.match(a, /^You asked:\n- Quante stanze\?\n\nMy answers:\n3\n/);
  assert.equal(sameMessage(a, b), false);
});

test('Stop during the question rounds: the final answer relays the updated answer, without questions', async () => {
  const state = createDebate('Q', normalizeSettings({ maxRounds: 3 }));
  const sides = { chatgpt: fakeSide('chatgpt', [withQ('A1', 'Zona?'), withQ('A2 updated', 'Budget?'), 'FINAL']), gemini: fakeSide('gemini', ['B1']) };
  let stop = false;
  const hooks = fakeHooks(); hooks.shouldStop = () => stop;
  let out = await runDebate(state, sides, hooks);
  answerQuestions(out, { chatgpt: 'Centro' });
  stop = true; // clicked while the answers were being read
  out = await runDebate(out, sides, hooks);
  assert.equal(out.status, 'done');
  assert.equal(out.outcome.stopped, true);
  const summaryPrompt = sides.chatgpt.calls.at(-1).prompt;
  assert.match(summaryPrompt, /discussion with the other AI is over/);
  assert.ok(summaryPrompt.includes('B1') && !summaryPrompt.includes('QUESTIONS'));
});

test('Gemini writing the final answer after Stop in the question rounds gets ChatGPT\'s updated answer', async () => {
  const state = createDebate('Q', normalizeSettings({ maxRounds: 3, summarizer: 'gemini' }));
  const sides = { chatgpt: fakeSide('chatgpt', [withQ('A1', 'Zona?'), 'A2 updated']), gemini: fakeSide('gemini', ['B1', 'FINAL']) };
  let stop = false;
  const hooks = fakeHooks(); hooks.shouldStop = () => stop;
  let out = await runDebate(state, sides, hooks);
  answerQuestions(out, { chatgpt: 'Centro' });
  stop = true;
  out = await runDebate(out, sides, hooks);
  const p = sides.gemini.calls.at(-1).prompt;
  assert.ok(p.includes('A2 updated') && !p.includes('A1'));
});

test('a 0.4 debate answered but paused before round 1 still sends the answers', () => {
  const d = migrateDebate({ v: 2, id: 'w', settings: { prompts: {} }, rounds: [{}],
    clarify: { questions: { chatgpt: ['Z?'], gemini: ['B?'] }, asked: true, answer: '' } });
  assert.equal(d.clarify.done, false);
  assert.deepEqual(d.clarify.assume.sort(), ['chatgpt', 'gemini']);
});

test('reports keep the question rounds when the debate ended during them', () => {
  const s = { id: 'x', question: 'Q', status: 'stopped', createdAt: '2026-12-10T10:00:00Z', outcome: null, summary: null,
    rounds: [{ chatgpt: { text: 'A1', sources: [] }, gemini: { text: 'B1', sources: [] } }],
    clarify: { done: false, assume: [], asks: [{ questions: { chatgpt: ['Zona?'], gemini: [] }, answers: { chatgpt: 'Centro' }, replies: { chatgpt: { text: 'A2 updated', sources: [] } } }] } };
  for (const out of [toMarkdown(s), toHtmlReport(s)]) assert.ok(out.includes('Zona?') && out.includes('A2 updated'));
});

// ---- 0.5.3: never send a box that holds anything but our message ----
function loadWith(ed, { deleteWorks = true } = {}) {
  const ctx = { console, getSelection: () => ({ selectAllChildren() {}, removeAllRanges() {}, addRange() {} }),
    document: { createRange: () => ({ selectNodeContents() {} }),
      execCommand: (c, _u, v) => { if (c === 'delete' && deleteWorks) ed.innerText = ''; if (c === 'insertText') ed.innerText += v; return true; } },
    DataTransfer: class { setData() {} }, ClipboardEvent: class {}, InputEvent: class { constructor(t) { this.type = t; } }, setTimeout: f => f() };
  ctx.globalThis = ctx;
  vm.runInNewContext(readFileSync(new URL('../extension/adapters/common.js', import.meta.url), 'utf8'), ctx);
  return ctx.AIF;
}
test('clearBox empties a box that still holds an earlier, unsent message', async () => {
  const ed = { innerText: 'old unsent text', focus() {}, dispatchEvent() {} };
  assert.equal(await loadWith(ed).clearBox(ed), true);
  assert.equal(ed.innerText, '');
});
test('clearBox reports failure instead of pretending', async () => {
  const ed = { innerText: 'stuck', focus() {}, dispatchEvent() {} };
  assert.equal(await loadWith(ed, { deleteWorks: false }).clearBox(ed), false);
});
test('boxHolds: exactly our message, ignoring list markers and spacing the editor adds', () => {
  const A = loadWith({});
  assert.equal(A.boxHolds('You asked:\n• Zona?\nMy answers:\nCentro', 'You asked:\n- Zona?\n\nMy answers:\nCentro'), true);
  assert.equal(A.boxHolds('old textYou asked:\n- Zona?', 'You asked:\n- Zona?'), false);
  assert.equal(A.boxHolds('You asked', 'You asked:\n- Zona?'), false);
});
