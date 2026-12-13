// Fixes from the final 0.2 -> 0.4 review.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createSide } from '../extension/src/side.js';
import { parseStatus } from '../extension/src/status.js';
import { migrateDebate } from '../extension/src/storage.js';

test('Abort before sending sends nothing', async () => {
  const sent = [];
  const transport = { async call(op, a) { if (op === 'send') { sent.push(a.text); return { ok: true }; }
    return { visible: true, loggedIn: true, inputFound: true, blocker: null, userCount: 0, replyCount: 0, lastUserText: '', temporary: true }; } };
  const side = createSide({ name: 'chatgpt', transport, cancelled: () => true });
  await assert.rejects(side.ask('P', { previous: null }), e => e.code === 'ABORTED');
  assert.equal(sent.length, 0);
});

test('a real answer that starts streaming with "network error" is not a site error', () => {
  const ctx = { console }; ctx.globalThis = ctx;
  vm.runInNewContext(readFileSync(new URL('../extension/adapters/common.js', import.meta.url), 'utf8'), ctx);
  const errorRe = /something went wrong|an error occurred|network error/i;
  const c = o => ctx.AIF.classifyBlocker({ limitRe: /zzz/, captchaRe: /zzz/, errorRe, alerts: '', reply: '', ...o })?.[0];
  assert.equal(c({ reply: 'The npm network error happens when', generating: true }), undefined);
  assert.equal(c({ reply: 'Your npm install fails with a network error because the proxy…' }), undefined);
  assert.equal(c({ reply: 'Something went wrong. Try again.' }), 'SITE_ERROR');
  assert.equal(c({ alerts: 'Network error', generating: true }), 'SITE_ERROR');
});

test('a STATUS line written as a list item is still read', () => {
  assert.equal(parseStatus('Answer\n- STATUS: AGREED').kind, 'AGREED');
  assert.equal(parseStatus('Answer\n3. STATUS: DISPUTED: fees').claims, 'fees');
});

test('debates saved before 0.3 get lastSent, including the summarizer\'s summary prompt', () => {
  const d = migrateDebate({ id: 'x', settings: { prompts: {} }, summary: { side: 'chatgpt', prompt: 'SUMMARY PROMPT', text: 'F' },
    rounds: [{ chatgpt: { prompt: 'O1' }, gemini: { prompt: 'O2' } }, { chatgpt: { prompt: 'C1' }, gemini: { prompt: 'C2' } }] });
  assert.deepEqual(d.lastSent, { chatgpt: 'SUMMARY PROMPT', gemini: 'C2' });
});
