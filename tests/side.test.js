import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSide, sameMessage } from '../extension/src/side.js';
import { SITES } from '../extension/src/sites.js';
import { AifError } from '../extension/src/engine.js';

const P = 'PROMPT line one\nline two';
const base = { url: 'https://x/c/1', visible: true, loggedIn: true, inputFound: true, blocker: null, blockerText: '',
  generating: false, userCount: 1, replyCount: 1, lastUserText: 'old question', lastReplyText: 'OLD',
  finishedControls: true, sources: [], temporary: true, title: 't' };
const st = o => ({ ...base, ...o });

function harness(states, { prepare = { temporary: true }, minimised = false, timeoutMs = 60000 } = {}) {
  let t = 0; const queue = [...states];
  const tr = {
    sent: [], navigated: [], prepared: [], tagged: [],
    async call(op, args, opts) {
      if (op === 'state') { t += tr.stateTakes ?? 0; if (tr.failStates > 0) { tr.failStates--; throw new Error('no receiver'); } return queue.length > 1 ? queue.shift() : queue[0]; }
      if (op === 'send') { tr.sent.push(args.text); tr.sendArgs = args; tr.sendOpts = opts; t += tr.sendTakes ?? 0; return { ok: true }; }
      if (op === 'prepareChat') { tr.prepared.push(args); return prepare; }
      if (op === 'tagChat') { tr.tagged.push(args); return tr.tagResult ?? { ok: true, title: '[AIF] t' }; }
      throw new Error('op ' + op);
    },
    async navigate(url) { tr.navigated.push(url); },
    async windowMinimised() { return minimised; },
    failStates: 0,
  };
  const warnings = [];
  const side = createSide({ name: 'gemini', transport: tr, onWarning: w => warnings.push(w), timeoutMs,
    sleep: async ms => { t += ms; }, now: () => t });
  return { side, tr, warnings, clock: () => t };
}

const PREV = { previous: 'old question' };
const sentOk = { userCount: 2, lastUserText: P };

test('sameMessage ignores spacing/markup and compares head and tail', () => {
  assert.ok(sameMessage('a  b\n c', 'a b c'));
  assert.ok(!sameMessage('x'.repeat(200) + 'DIFF', 'x'.repeat(200) + 'other'));
  assert.ok(!sameMessage('y'.repeat(400) + 'END', 'y'.repeat(300) + 'END'));
  assert.ok(!sameMessage('abc', 'abd'));
  assert.ok(!sameMessage('', 'abc'));
});

test('ask() sends once and returns the NEW reply, not the stale one', async () => {
  const { side, tr } = harness([st({}), st({ ...sentOk }), st({ ...sentOk, generating: true, replyCount: 2, lastReplyText: 'NE' }),
    st({ ...sentOk, replyCount: 2, lastReplyText: 'NEW' }), st({ ...sentOk, replyCount: 2, lastReplyText: 'NEW' }),
    st({ ...sentOk, replyCount: 2, lastReplyText: 'NEW' }), st({ ...sentOk, replyCount: 2, lastReplyText: 'NEW' })]);
  const r = await side.ask(P, PREV);
  assert.equal(r.text, 'NEW');
  assert.equal(tr.sent.length, 1);
});

test('ask() never returns the stale reply while the new one is missing', async () => {
  const { side } = harness([st({}), st({ ...sentOk }), st({ ...sentOk }), st({ ...sentOk })], { timeoutMs: 20000 });
  await assert.rejects(side.ask(P, PREV), e => e instanceof AifError && e.code === 'TIMEOUT');
});

test('ask() waits until text is stable for 3 s', async () => {
  const fin = { ...sentOk, replyCount: 2 };
  const { side } = harness([st({}), st(sentOk), st({ ...fin, lastReplyText: 'A' }), st({ ...fin, lastReplyText: 'AB' }),
    st({ ...fin, lastReplyText: 'ABC' }), st({ ...fin, lastReplyText: 'ABC' }), st({ ...fin, lastReplyText: 'ABC' })]);
  assert.equal((await side.ask(P, PREV)).text, 'ABC');
});

test('ask() returns sources of the reply', async () => {
  const fin = st({ ...sentOk, replyCount: 2, lastReplyText: 'N', sources: ['https://a.example'] });
  const { side } = harness([st({}), st(sentOk), fin]);
  assert.deepEqual((await side.ask(P, PREV)).sources, ['https://a.example']);
});

test('ask() throws INPUT_MISMATCH when last user text differs after send', async () => {
  const { side } = harness([st({}), st({ userCount: 2, lastUserText: 'something else' })]);
  await assert.rejects(side.ask(P, PREV), e => e.code === 'INPUT_MISMATCH' && e.side === 'gemini');
});

test('ask() throws INPUT_MISMATCH when someone sends another message while waiting', async () => {
  const { side } = harness([st({}), st(sentOk), st({ userCount: 3, lastUserText: 'typed by the user' })]);
  await assert.rejects(side.ask(P, PREV), e => e.code === 'INPUT_MISMATCH');
});

test('ask() throws NAVIGATED when the chat changes under it', async () => {
  const { side } = harness([st({}), st(sentOk), st({ userCount: 0, replyCount: 0, lastUserText: '' })]);
  await assert.rejects(side.ask(P, PREV), e => e.code === 'NAVIGATED');
});

test('ask() throws INPUT_MISMATCH when the message never appears', async () => {
  const { side } = harness([st({})]);
  await assert.rejects(side.ask(P, PREV), e => e.code === 'INPUT_MISMATCH');
});

test('ask({resume:true}) does not send when the last user message already matches', async () => {
  const { side, tr } = harness([st({ ...sentOk, replyCount: 2, lastReplyText: 'DONE' })]);
  assert.equal((await side.ask(P, { ...PREV, resume: true })).text, 'DONE');
  assert.equal(tr.sent.length, 0);
});

test('ask({resume:true}) sends when the last user message differs', async () => {
  const fin = st({ ...sentOk, replyCount: 2, lastReplyText: 'N' });
  const { side, tr } = harness([st({}), st(sentOk), fin]);
  await side.ask(P, { ...PREV, resume: true });
  assert.equal(tr.sent.length, 1);
});

test('ask() throws TIMEOUT after timeoutMs', async () => {
  const { side, clock } = harness([st({}), st({ ...sentOk, generating: true, replyCount: 2 })], { timeoutMs: 10000 });
  await assert.rejects(side.ask(P, PREV), e => e.code === 'TIMEOUT');
  assert.ok(clock() >= 10000 && clock() < 20000);
});

test('ask() throws the blocker code', async () => {
  const { side } = harness([st({}), st({ ...sentOk, blocker: 'LIMIT', blockerText: 'You reached the limit' })]);
  await assert.rejects(side.ask(P, PREV), e => e.code === 'LIMIT' && e.message.includes('limit'));
});

test('ask() emits HIDDEN warning once and still completes', async () => {
  const h = st({ ...sentOk, generating: true, replyCount: 2, visible: false });
  const fin = st({ ...sentOk, replyCount: 2, lastReplyText: 'N' });
  const { side, warnings } = harness([st({}), st(sentOk), h, h, h, fin]);
  assert.equal((await side.ask(P, PREV)).text, 'N');
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].code, 'HIDDEN');
});

test('preflight() failures and success', async () => {
  await assert.rejects(harness([st({})], { minimised: true }).side.preflight(), e => e.code === 'MINIMISED');
  await assert.rejects(harness([st({ loggedIn: false })]).side.preflight(), e => e.code === 'LOGGED_OUT');
  await assert.rejects(harness([st({ inputFound: false })]).side.preflight(), e => e.code === 'NOT_FOUND');
  await assert.rejects(harness([st({ blocker: 'CAPTCHA' })]).side.preflight(), e => e.code === 'CAPTCHA');
  await harness([st({})]).side.preflight();
});

test('newChat navigates, waits for the page, prepares a temporary chat', async () => {
  const { side, tr } = harness([st({})]);
  tr.failStates = 3;
  await side.newChat({ temporary: true });
  assert.deepEqual(tr.navigated, [SITES.gemini.newChatUrl(true)]);
  assert.deepEqual(tr.prepared, [{ temporary: true }]);
});

test('newChat throws NO_TEMPORARY when temporary mode cannot be enabled', async () => {
  const { side } = harness([st({})], { prepare: { temporary: false } });
  await assert.rejects(side.newChat({ temporary: true }), e => e.code === 'NO_TEMPORARY');
});

test('tagChat passes the tag and throws NOT_FOUND on failure', async () => {
  const { side, tr } = harness([st({})]);
  await side.tagChat('[AIF]');
  assert.deepEqual(tr.tagged, [{ tag: '[AIF]' }]);
  tr.tagResult = { ok: false };
  await assert.rejects(side.tagChat('[AIF]'), e => e.code === 'NOT_FOUND');
});

test('SITES urls', () => {
  assert.equal(SITES.chatgpt.newChatUrl(true), 'https://chatgpt.com/?temporary-chat=true');
  assert.equal(SITES.chatgpt.newChatUrl(false), 'https://chatgpt.com/');
  assert.equal(SITES.gemini.newChatUrl(true), 'https://gemini.google.com/app');
});

test('the opening is never sent into a chat that is not temporary when it should be (0.6.0 review)', async () => {
  const { side, tr } = harness([st({ userCount: 0, replyCount: 0, lastUserText: '', lastReplyText: '', temporary: false })]);
  await assert.rejects(side.ask(P, { previous: null, temporary: true }), e => e.code === 'NAVIGATED' && /Nothing was sent/.test(e.message));
  assert.deepEqual(tr.sent, []);
});

// 1.0.1: the timeout in Settings covers the whole step, sending included (a 3-min timeout used to show
// "3m55s (timeout 3m00s)" while a long message was still being typed, then failed at 5 min).
test('the timeout covers sending: a slow send uses up the time and ask() stops at the timeout', async () => {
  const { side, tr, clock } = harness([st({}), st({ ...sentOk })], { timeoutMs: 60000 });
  tr.sendTakes = 50000;
  await assert.rejects(side.ask(P, PREV), e => e.code === 'TIMEOUT' && /within 1 min/.test(e.message));
  assert.ok(clock() <= 60000 + 5000, `stopped at ${clock()} ms, not a fresh minute after sending`);
});

test('send gets the time left as its limit and the timeout message', async () => {
  const { side, tr } = harness([st({}), st({ ...sentOk, replyCount: 2, lastReplyText: 'NEW' })], { timeoutMs: 180000 });
  await side.ask(P, PREV);
  assert.equal(tr.sendOpts.timeoutMs, 180000);
  assert.match(tr.sendOpts.timeoutMessage, /no complete reply within 3 min/);
});

test('no send is started when the time is already used up', async () => {
  const { side, tr } = harness([st({})], { timeoutMs: 60000 });
  tr.stateTakes = 60001;
  await assert.rejects(side.ask(P, PREV), e => e.code === 'TIMEOUT');
  assert.equal(tr.sent.length, 0);
});

test('ask() pauses with TOO_LONG when ChatGPT refuses the message', async () => {
  let t = 0; const queue = [st({ userCount: 0, lastUserText: '' }),
    st({ userCount: 1, replyCount: 0, lastUserText: P, blocker: 'TOO_LONG', blockerText: 'ChatGPT: question too long.' })];
  const tr = { async call(op) { if (op === 'state') return queue.length > 1 ? queue.shift() : queue[0]; return { ok: true }; },
    async windowMinimised() { return false; } };
  const side = createSide({ name: 'chatgpt', transport: tr, onWarning() {}, timeoutMs: 60000, sleep: async ms => { t += ms; }, now: () => t });
  await assert.rejects(side.ask(P), e => e.code === 'TOO_LONG' && e.side === 'chatgpt');
});

test('ask() TOO_LONG wins over INPUT_MISMATCH even when the page shows a different last message or none', async () => {
  for (const shown of [{ userCount: 1, lastUserText: 'something else' }, { userCount: 0, lastUserText: '' }]) {
    let t = 0; const queue = [st({ userCount: 0, lastUserText: '' }), st({ ...shown, replyCount: 0, blocker: 'TOO_LONG', blockerText: 'ChatGPT: question too long.' })];
    const tr = { async call(op) { if (op === 'state') return queue.length > 1 ? queue.shift() : queue[0]; return { ok: true }; }, async windowMinimised() { return false; } };
    const side = createSide({ name: 'chatgpt', transport: tr, onWarning() {}, timeoutMs: 60000, sleep: async ms => { t += ms; }, now: () => t });
    await assert.rejects(side.ask(P), e => e.code === 'TOO_LONG');
  }
});

test('preflight() ignores the old chat\'s TOO_LONG alert, so Open new chats works after that pause', async () => {
  await harness([st({ blocker: 'TOO_LONG', blockerText: 'ChatGPT: question too long.' })]).side.preflight();
  await assert.rejects(harness([st({ blocker: 'LIMIT' })]).side.preflight(), e => e.code === 'LIMIT');
});
