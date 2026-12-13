import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { sameMessage, createSide } from '../extension/src/side.js';
import { buildCritique, normalizeSettings } from '../extension/src/prompts.js';
import { createTransport } from '../extension/src/transport.js';
import { createDebate, runDebate, AifError } from '../extension/src/engine.js';
import { fakeSide, fakeHooks, r } from './fakes.js';

// F1 (critical): consecutive critique prompts share 200+ chars of instructions.
test('F1: two critique prompts with different opponents are not the same message', () => {
  const s = normalizeSettings({});
  const a = buildCritique(s, 'ROUND ONE reply text\nSTATUS: OPEN');
  const b = buildCritique(s, 'ROUND TWO reply text\nSTATUS: DISPUTED: 2');
  assert.equal(sameMessage(a, b), false);
  assert.equal(sameMessage(a, a), true);
});
test('F1: sameMessage survives markdown rendering of list markers and punctuation', () => {
  const sent = 'Intro line\n1. first claim [confidence: high]\n- https://a.example\nSTATUS: DISPUTED: 1';
  const shown = 'Intro line\nfirst claim [confidence: high]\nhttps://a.example\nSTATUS: DISPUTED: 1';
  assert.equal(sameMessage(sent, shown), true);
});

// F2 (chat gone on resume) is now checked by Side.ask before every send: see tests/v03.test.js.

// F3 / F5: shared adapter helpers, run in a sandbox.
function loadAIF(extra = {}) {
  const ctx = { console, ...extra };
  ctx.globalThis = ctx;
  vm.runInNewContext(readFileSync(new URL('../extension/adapters/common.js', import.meta.url), 'utf8'), ctx);
  return ctx.AIF;
}
// The adapters' own patterns, read from their source (they live inside page scripts).
const pattern = (file, name) => new Function(`return ${readFileSync(new URL(`../extension/adapters/${file}`, import.meta.url), 'utf8').match(new RegExp(`const ${name} = (/.*/[a-z]*);`))[1]}`)();
const LIM = pattern('chatgpt.js', 'LIMIT_RE'), CAP = pattern('chatgpt.js', 'CAPTCHA_RE');
test('F3: a debate reply (ends with STATUS) is never a limit, even if it talks about limits', () => {
  const A = loadAIF();
  assert.equal(A.classifyBlocker({ alerts: '', reply: 'HTTP 429 means you hit the rate limit reached.\nSTATUS: OPEN', limitRe: LIM, captchaRe: CAP }), null);
});
test('F3: site alerts and short non-debate replies are still detected', () => {
  const A = loadAIF();
  assert.equal(A.classifyBlocker({ alerts: "You've reached your limit for today", reply: '', limitRe: LIM, captchaRe: CAP })?.[0], 'LIMIT');
  assert.equal(A.classifyBlocker({ alerts: '', reply: "You've hit the Free plan limit for GPT-5.", limitRe: LIM, captchaRe: CAP })?.[0], 'LIMIT');
  assert.equal(A.classifyBlocker({ alerts: 'Our systems have detected unusual traffic', reply: '', limitRe: LIM, captchaRe: pattern('gemini.js', 'CAPTCHA_RE') })?.[0], 'CAPTCHA');
  assert.equal(A.classifyBlocker({ alerts: '', reply: 'Long ordinary text '.repeat(40), limitRe: LIM, captchaRe: CAP }), null);
});
test('F5: insertText without the typing fallback never calls execCommand insertText', async () => {
  const calls = [];
  const ed = { innerText: '', focus() {}, dispatchEvent() {} };
  const A = loadAIF({
    getSelection: () => ({ selectAllChildren() {} }),
    document: { execCommand: (c) => { calls.push(c); return true; } },
    DataTransfer: class { setData() {} }, ClipboardEvent: class { constructor() {} },
    setTimeout: (f) => f(),
  });
  assert.equal(await A.insertText(ed, 'a\nb', { typeFallback: false }), 'none');
  assert.ok(!calls.includes('insertText'));
});

// F4: hidden time must not count towards the reply timeout.
test('F4: time spent hidden does not count towards the timeout', async () => {
  let t = 0;
  const P = 'PROMPT';
  const base = { blocker: null, visible: true, loggedIn: true, inputFound: true, generating: false, finishedControls: true, sources: [] };
  const hidden = { ...base, visible: false, userCount: 1, replyCount: 1, lastUserText: P, generating: true, lastReplyText: '' };
  const states = [{ ...base, userCount: 0, replyCount: 0, lastUserText: '' }, { ...hidden }];
  for (let i = 0; i < 20; i++) states.push(hidden);            // ~40 s hidden at 2 s polls
  states.push({ ...base, userCount: 1, replyCount: 1, lastUserText: P, lastReplyText: 'DONE' });
  const transport = { async call(op) { if (op === 'send') return { ok: true }; return states.length > 1 ? states.shift() : states[0]; } };
  const side = createSide({ name: 'gemini', transport, timeoutMs: 20000, sleep: async ms => { t += ms; }, now: () => t });
  assert.equal((await side.ask(P)).text, 'DONE');
});

// F7: a page that never answers must not hang the debate.
test('F7: transport call times out on an unresponsive page', async () => {
  const api = { tabs: { sendMessage: () => new Promise(() => {}) }, scripting: {} };
  const tr = createTransport('gemini', async () => 1, api, { callTimeoutMs: 20 });
  await assert.rejects(tr.call('state'), e => e.code === 'TIMEOUT' && e.side === 'gemini');
});
