// 0.3 fixes from the 1.0 review: wrong chat, double send, Stop, Continue, STATUS robustness.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDebate, runDebate, relayText, continueDebate, AifError } from '../extension/src/engine.js';
import { createSide, sameMessage } from '../extension/src/side.js';
import { createTransport } from '../extension/src/transport.js';
import { parseStatus, splitStatus } from '../extension/src/status.js';
import { normalizeSettings, outcomeText, DEFAULT_PROMPTS } from '../extension/src/prompts.js';
import { fakeSide, fakeHooks, r } from './fakes.js';

const setup = (gpt, gem, settings = {}, hookOpts) => ({
  state: createDebate('Q?', normalizeSettings(settings)),
  sides: { chatgpt: fakeSide('chatgpt', gpt), gemini: fakeSide('gemini', gem) },
  hooks: fakeHooks(hookOpts),
});

// ---- sameMessage: whole text, not just head and tail ----
test('sameMessage tells apart two critiques whose relayed replies share an opening', () => {
  const crit = body => DEFAULT_PROMPTS.critique.replace('{{opponent}}', body);
  const opener = 'Sono d accordo su quasi tutto ma resto della mia idea sulle agenzie di Bologna centro e periferia ';
  assert.equal(sameMessage(crit(opener + 'prima risposta con Rossi'), crit(opener + 'seconda risposta con Bianchi')), false);
  assert.equal(sameMessage(crit(opener + 'uguale'), crit(opener + 'uguale')), true);
});

// ---- side.ask checks it is still the debate chat before sending ----
function sideWith(states) {
  const q = [...states]; const sent = [];
  const transport = {
    async call(op, args) {
      if (op === 'state') return q.length > 1 ? q.shift() : q[0];
      if (op === 'send') { sent.push(args.text); return { ok: true }; }
      throw new Error(op);
    },
  };
  let t = 0;
  return { side: createSide({ name: 'chatgpt', transport, sleep: async ms => { t += ms; }, now: () => t }), sent };
}
const S = o => ({ visible: true, loggedIn: true, inputFound: true, blocker: null, generating: false, userCount: 1, replyCount: 1,
  lastUserText: 'something personal', lastReplyText: 'x', finishedControls: true, sources: [], temporary: true, ...o });

test('ask refuses to send into a chat whose last message is not our previous prompt', async () => {
  const { side, sent } = sideWith([S({ lastUserText: 'my own private chat' })]);
  await assert.rejects(side.ask('NEW PROMPT', { previous: 'OUR LAST PROMPT' }), e => e.code === 'NAVIGATED');
  assert.equal(sent.length, 0);
});
test('ask refuses to send the opening into a chat that already has messages', async () => {
  const { side, sent } = sideWith([S({ userCount: 3, lastUserText: 'old stuff' })]);
  await assert.rejects(side.ask('OPENING', { previous: null }), e => e.code === 'NAVIGATED');
  assert.equal(sent.length, 0);
});
test('ask sends when the chat ends with our previous prompt', async () => {
  const { side, sent } = sideWith([S({ lastUserText: 'OUR LAST PROMPT', userCount: 1, replyCount: 1 }),
    S({ lastUserText: 'NEW PROMPT', userCount: 2, replyCount: 1 }), S({ lastUserText: 'NEW PROMPT', userCount: 2, replyCount: 2, lastReplyText: 'ans' })]);
  const res = await side.ask('NEW PROMPT', { previous: 'OUR LAST PROMPT' });
  assert.deepEqual(sent, ['NEW PROMPT']);
  assert.equal(res.text, 'ans');
});
test('resume of a temporary debate refuses a chat that is no longer temporary', async () => {
  const { side, sent } = sideWith([S({ userCount: 0, replyCount: 0, lastUserText: '', temporary: false })]);
  await assert.rejects(side.ask('OPENING', { previous: null, resume: true, temporary: true }), e => e.code === 'NAVIGATED');
  assert.equal(sent.length, 0);
});
test('a reply that stopped changing without the finished button is accepted after a minute, with a warning', async () => {
  const q = [S({ lastUserText: 'P0', userCount: 1, replyCount: 1 }), S({ lastUserText: 'P', userCount: 2, replyCount: 1 }),
    S({ lastUserText: 'P', userCount: 2, replyCount: 2, lastReplyText: 'done text', finishedControls: false })];
  const warnings = []; let t = 0;
  const transport = { async call(op) { if (op === 'state') return q.length > 1 ? q.shift() : q[0]; return { ok: true }; } };
  const side = createSide({ name: 'gemini', transport, onWarning: w => warnings.push(w), sleep: async ms => { t += ms; }, now: () => t });
  const res = await side.ask('P', { previous: 'P0' });
  assert.equal(res.text, 'done text');
  assert.ok(t >= 60000 && t < 120000);
  assert.equal(warnings[0].code, 'NO_FINISH_SIGNAL');
});
test('abort while waiting for a reply stops the side at once', async () => {
  let aborted = false;
  const q = [S({ lastUserText: 'P0' }), S({ lastUserText: 'P', userCount: 2 })];
  const transport = { async call(op) { if (op === 'state') return q.length > 1 ? q.shift() : q[0]; return { ok: true }; } };
  let t = 0;
  const side = createSide({ name: 'gemini', transport, cancelled: () => aborted, sleep: async ms => { t += ms; if (t > 10000) aborted = true; }, now: () => t });
  await assert.rejects(side.ask('P', { previous: 'P0' }), e => e.code === 'ABORTED');
});

// ---- engine passes the previous prompt of each side ----
test('engine tells each side which prompt it sent last', async () => {
  const { state, sides, hooks } = setup([r('OPEN'), r('DISPUTED'), 'S'], [r('OPEN'), r('DISPUTED'), 'S'], { maxRounds: 1 });
  await runDebate(state, sides, hooks);
  const g = sides.chatgpt.calls;
  assert.equal(g[0].opts.previous, null);
  assert.equal(g[1].opts.previous, g[0].prompt);
  assert.equal(g[2].opts.previous, g[1].prompt);
  assert.equal(g[0].opts.temporary, true);
});

// ---- Stop ----
test('Stop gives the final answer instead of discarding the debate', async () => {
  const sc = [r('OPEN'), r('DISPUTED'), 'FINAL'];
  const { state, sides, hooks } = setup(sc, sc, { maxRounds: 5 }, { stopAfterRound: 1 });
  const out = await runDebate(state, sides, hooks);
  assert.equal(out.status, 'done');
  assert.deepEqual(out.outcome, { agreed: false, stopped: true, rounds: 1 });
  assert.equal(out.summary.text, 'FINAL');
  assert.equal(outcomeText(out.outcome), 'stopped by you after 1 round');
});
test('agreement reached in the round where Stop was clicked still counts', async () => {
  const sc = [r('OPEN'), r('AGREED'), 'FINAL'];
  const { state, sides, hooks } = setup(sc, sc, { maxRounds: 5 }, { stopAfterRound: 1 });
  const out = await runDebate(state, sides, hooks);
  assert.deepEqual(out.outcome, { agreed: true, rounds: 1 });
});
test('Stop while waiting for Next in step mode sends no further round', async () => {
  const sc = [r('OPEN'), r('DISPUTED'), r('DISPUTED'), 'FINAL'];
  const { state, sides, hooks } = setup(sc, sc, { maxRounds: 5, stepMode: true });
  let stop = false;
  hooks.shouldStop = () => stop;
  hooks.waitForNext = async () => { stop = true; };
  const out = await runDebate(state, sides, hooks);
  assert.equal(out.rounds.length, 1); // step mode waits before every critique round, so Stop came before round 1
  assert.equal(out.outcome.stopped, true);
  assert.equal(sides.chatgpt.calls.at(-1).prompt.includes('discussion with the other AI is over'), true);
});

// ---- Continue X rounds ----
test('continue runs more rounds in the same chats and writes a new final answer', async () => {
  const gpt = [r('OPEN'), r('DISPUTED'), 'FINAL 1', r('DISPUTED'), r('AGREED'), 'FINAL 2'];
  const gem = [r('OPEN'), r('DISPUTED'), r('AGREED'), r('AGREED'), 'unused'];
  const { state, sides, hooks } = setup(gpt, gem, { maxRounds: 1 });
  let out = await runDebate(state, sides, hooks);
  assert.equal(out.summary.text, 'FINAL 1');
  continueDebate(out, 3);
  assert.equal(out.status, 'running');
  assert.equal(out.summary, null);
  assert.equal(out.earlierSummaries[0].text, 'FINAL 1');
  out = await runDebate(out, sides, hooks);
  assert.equal(out.status, 'done');
  assert.deepEqual(out.outcome, { agreed: true, rounds: 3 });
  assert.equal(out.summary.text, 'FINAL 2');
  assert.equal(sides.chatgpt.newChats.length, 1);
  assert.equal(sides.chatgpt.calls[3].opts.previous, sides.chatgpt.calls[2].prompt); // after its own summary prompt
});
test('continue after an agreed debate does not stop again on the old agreement', async () => {
  const gpt = [r('OPEN'), r('AGREED'), 'F1', r('DISPUTED'), 'F2'];
  const gem = [r('OPEN'), r('AGREED'), r('DISPUTED')];
  const { state, sides, hooks } = setup(gpt, gem, { maxRounds: 3 });
  let out = await runDebate(state, sides, hooks);
  continueDebate(out, 1);
  out = await runDebate(out, sides, hooks);
  assert.deepEqual(out.outcome, { agreed: false, rounds: 2 });
  assert.equal(out.summary.text, 'F2');
});

// ---- transport ----
test('transport does not resend when the page got the message but never answered', async () => {
  let sends = 0, injected = 0;
  const api = { tabs: { async sendMessage() { sends++; throw new Error('The message port closed before a response was received.'); } },
    scripting: { async executeScript() { injected++; } } };
  const tr = createTransport('chatgpt', async () => 1, api, { callTimeoutMs: 1000 });
  await assert.rejects(tr.call('send', { text: 'x' }));
  assert.equal(sends, 1);
  assert.equal(injected, 0);
});

// ---- STATUS ----
test('STATUS is found in the last three lines, through headings and quotes', () => {
  assert.equal(parseStatus('answer\n### STATUS: AGREED').kind, 'AGREED');
  assert.equal(parseStatus('answer\n> STATUS: DISPUTED: fees\n\nFonti: x').claims, 'fees');
  assert.equal(parseStatus('STATUS: AGREED\na\nb\nc').missing, true);
  assert.deepEqual(splitStatus('Body\n\nSTATUS: AGREED\nFonti'), { body: 'Body\n\nFonti', status: { kind: 'AGREED', claims: null, missing: false } });
});
test('relayed text keeps the disagreement but not the STATUS marker', () => {
  assert.equal(relayText({ text: 'Answer.\nSTATUS: DISPUTED: commissions', sources: [] }), 'Answer.\n\n(Still disagrees on: commissions)');
  assert.equal(relayText({ text: 'Answer.\nSTATUS: AGREED', sources: [] }), 'Answer.');
});
test('prompts ask for every name, English STATUS, the question language, and web checks', () => {
  assert.match(DEFAULT_PROMPTS.critique, /language my question is written in/);
  assert.match(DEFAULT_PROMPTS.critique, /in English/);
  assert.match(DEFAULT_PROMPTS.critique, /web search/);
  assert.doesNotMatch(DEFAULT_PROMPTS.critique, /what you got wrong/);
  assert.match(DEFAULT_PROMPTS.summary, /every name/);
  assert.match(DEFAULT_PROMPTS.summary, /language my question is written in/);
});
