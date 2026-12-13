import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AifError, createDebate, runDebate, relayText, openChats } from '../extension/src/engine.js';
import { normalizeSettings } from '../extension/src/prompts.js';
import { fakeSide, fakeHooks, r } from './fakes.js';

const setup = (gpt, gem, settings = {}, hookOpts) => ({
  state: createDebate('Q?', normalizeSettings(settings)),
  sides: { chatgpt: fakeSide('chatgpt', gpt), gemini: fakeSide('gemini', gem) },
  hooks: fakeHooks(hookOpts),
});

test('stops as soon as both say AGREED in the same round', async () => {
  const sc = [r('OPEN'), r('DISPUTED: 1'), r('AGREED'), 'SUMMARY'];
  const { state, sides, hooks } = setup(sc, sc, { maxRounds: 5 });
  const out = await runDebate(state, sides, hooks);
  assert.deepEqual(out.outcome, { agreed: true, rounds: 2 });
  assert.equal(out.status, 'done');
  assert.equal(out.summary.side, 'chatgpt');
  assert.equal(out.summary.text, 'SUMMARY');
  assert.equal(out.rounds.length, 3);
  assert.equal(hooks.archives.length, 1);
});

test('only one side AGREED does not stop', async () => {
  const { state, sides, hooks } = setup([r('OPEN'), r('AGREED'), r('AGREED'), 'S'], [r('OPEN'), r('DISPUTED: x'), r('AGREED'), 'S'], { maxRounds: 5 });
  const out = await runDebate(state, sides, hooks);
  assert.deepEqual(out.outcome, { agreed: true, rounds: 2 });
});

test('max rounds reached without agreement', async () => {
  const sc = [r('OPEN'), r('DISPUTED'), r('DISPUTED'), 'S'];
  const { state, sides, hooks } = setup(sc, sc, { maxRounds: 2 });
  const out = await runDebate(state, sides, hooks);
  assert.deepEqual(out.outcome, { agreed: false, rounds: 2 });
  assert.ok(sides.chatgpt.calls.at(-1).prompt.includes('no agreement after 2 rounds'));
});

test('the opening reply never counts as agreement', async () => {
  const sc = [r('AGREED'), r('DISPUTED'), 'S'];
  const { state, sides, hooks } = setup(sc, sc, { maxRounds: 1 });
  const out = await runDebate(state, sides, hooks);
  assert.deepEqual(out.outcome, { agreed: false, rounds: 1 });
});

test('summary goes to the chosen side', async () => {
  const sc = [r('OPEN'), r('DISPUTED'), 'S'];
  const { state, sides, hooks } = setup(sc, sc, { maxRounds: 1, summarizer: 'gemini' });
  await runDebate(state, sides, hooks);
  assert.ok(sides.gemini.calls.at(-1).prompt.includes('The discussion with the other AI is over'));
  assert.ok(!sides.chatgpt.calls.some(c => c.prompt.includes('The discussion with the other AI is over')));
});

test("critique relays the opponent's previous reply", async () => {
  const { state, sides, hooks } = setup(['GPT-OPEN\nSTATUS: OPEN', r('DISPUTED'), 'S'], ['GEM-OPEN\nSTATUS: OPEN', r('DISPUTED'), 'S'], { maxRounds: 1 });
  await runDebate(state, sides, hooks);
  assert.ok(sides.chatgpt.calls[1].prompt.includes('GEM-OPEN'));
  assert.ok(sides.gemini.calls[1].prompt.includes('GPT-OPEN'));
  assert.ok(!sides.chatgpt.calls[1].prompt.includes('GPT-OPEN'));
});

test('relayed text drops the STATUS line and appends SOURCES', async () => {
  const gem = [{ text: 'Answer A.\n\n**STATUS: DISPUTED: fees**', sources: ['https://a.example'] }, r('DISPUTED'), 'S'];
  const { state, sides, hooks } = setup([r('OPEN'), r('DISPUTED'), 'S'], gem, { maxRounds: 1 });
  const out = await runDebate(state, sides, hooks);
  assert.equal(relayText(out.rounds[0].gemini), 'Answer A.\n\n(Still disagrees on: fees)\n\nSOURCES:\n- https://a.example');
  assert.ok(sides.chatgpt.calls[1].prompt.includes('---\nAnswer A.\n\n(Still disagrees on: fees)\n\nSOURCES:\n- https://a.example\n---'));
  assert.equal(relayText({ text: 'No status here', sources: [] }), 'No status here');
});

test("error pauses and keeps the other side's reply; resume re-asks only the failed side", async () => {
  const { state, sides, hooks } = setup([r('OPEN'), r('DISPUTED'), 'S'], [r('OPEN'), new AifError('LIMIT', 'limit')], { maxRounds: 1 });
  let out = await runDebate(state, sides, hooks);
  assert.equal(out.status, 'paused');
  assert.equal(out.error.side, 'gemini');
  assert.equal(out.error.code, 'LIMIT');
  assert.ok(out.rounds[1].chatgpt);
  assert.ok(out.pending.gemini);
  const failedPrompt = sides.gemini.calls[1].prompt;
  const gptCallsBefore = sides.chatgpt.calls.length;

  sides.gemini.script.push(r('DISPUTED'));
  out = await runDebate(out, sides, hooks);
  assert.equal(out.status, 'done');
  assert.equal(sides.chatgpt.calls.length, gptCallsBefore + 1); // only the summary
  assert.ok(sides.chatgpt.calls.at(-1).prompt.includes('The discussion with the other AI is over'));
  assert.equal(sides.gemini.calls.at(-1).prompt, failedPrompt);
  assert.equal(sides.gemini.calls.at(-1).opts.resume, true);
  assert.equal(sides.chatgpt.newChats.length, 1);
  assert.equal(sides.gemini.newChats.length, 1);
});

test('stop after a round', async () => {
  const sc = [r('OPEN'), r('DISPUTED'), 'S'];
  const { state, sides, hooks } = setup(sc, sc, {}, { stopAfterRound: 1 });
  const out = await runDebate(state, sides, hooks);
  assert.equal(out.status, 'done');
  assert.equal(out.outcome.stopped, true);
  assert.equal(out.summary.text, 'S');
  assert.equal(out.rounds.length, 2);
  assert.equal(hooks.archives.length, 1);
});

test('step mode waits before each critique round', async () => {
  const sc = [r('OPEN'), r('DISPUTED'), r('DISPUTED'), 'S'];
  const { state, sides, hooks } = setup(sc, sc, { maxRounds: 2, stepMode: true });
  await runDebate(state, sides, hooks);
  assert.equal(hooks.waits, 2);
});

test('normal mode tags both chats; tag failure is a warning', async () => {
  const sc = [r('OPEN'), r('DISPUTED'), 'S'];
  const { state, sides, hooks } = setup(sc, sc, { maxRounds: 1, chatMode: 'normal' });
  sides.chatgpt.tagError = new AifError('NOT_FOUND', 'no menu');
  const out = await runDebate(state, sides, hooks);
  assert.equal(out.status, 'done');
  assert.equal(out.warnings.length, 1);
  assert.deepEqual(sides.gemini.tags, ['[AIF]']);
  assert.deepEqual(sides.chatgpt.newChats, [{ temporary: false }]);
});

test('temporary mode never tags and opens temporary chats', async () => {
  const sc = [r('OPEN'), r('DISPUTED'), 'S'];
  const { state, sides, hooks } = setup(sc, sc, { maxRounds: 1 });
  await runDebate(state, sides, hooks);
  assert.equal(sides.chatgpt.tags.length + sides.gemini.tags.length, 0);
  assert.deepEqual(sides.gemini.newChats, [{ temporary: true }]);
});

test('preflight failure stops before any ask', async () => {
  const { state, sides, hooks } = setup([r('OPEN')], [r('OPEN')]);
  sides.gemini.preflightError = new AifError('LOGGED_OUT', 'log in');
  const out = await runDebate(state, sides, hooks);
  assert.equal(out.status, 'paused');
  assert.equal(out.error.code, 'LOGGED_OUT');
  assert.equal(out.error.side, 'gemini');
  assert.equal(sides.chatgpt.calls.length + sides.gemini.calls.length, 0);
});

test('non-AifError is wrapped with the side', async () => {
  const { state, sides, hooks } = setup([r('OPEN')], []); // gemini script exhausted → plain Error
  const out = await runDebate(state, sides, hooks);
  assert.equal(out.status, 'paused');
  assert.equal(out.error.side, 'gemini');
  assert.equal(out.error.code, 'NOT_FOUND');
});

test('summary failure pauses and resumes with resume flag', async () => {
  const { state, sides, hooks } = setup([r('OPEN'), r('DISPUTED'), new AifError('TIMEOUT', 't')], [r('OPEN'), r('DISPUTED')], { maxRounds: 1 });
  let out = await runDebate(state, sides, hooks);
  assert.equal(out.status, 'paused');
  sides.chatgpt.script.push('S');
  out = await runDebate(out, sides, hooks);
  assert.equal(out.summary.text, 'S');
  assert.equal(sides.chatgpt.calls.at(-1).opts.resume, true);
});

test('save is called after every stored reply', async () => {
  const sc = [r('OPEN'), r('DISPUTED'), 'S'];
  const { state, sides, hooks } = setup(sc, sc, { maxRounds: 1 });
  await runDebate(state, sides, hooks);
  assert.ok(hooks.saves.length >= 5);
  // one save per reply: some saved state holds exactly one of the two round-1 replies
  assert.ok(hooks.saves.some(s => !!s.rounds[1]?.chatgpt !== !!s.rounds[1]?.gemini));
});

test('opening replies are reported as answers, not as a status', async () => {
  const { state, sides, hooks } = setup(['Plain answer', r('DISPUTED: x'), 'S'], ['Plain answer', r('DISPUTED: x'), 'S'], { maxRounds: 1 });
  await runDebate(state, sides, hooks);
  const replies = hooks.events.filter(e => e.type === 'reply');
  assert.deepEqual(replies.filter(e => e.round === 0).map(e => e.message), ['answered', 'answered']);
  assert.deepEqual(replies.filter(e => e.round === 1).map(e => e.message), ['DISPUTED', 'DISPUTED']);
});

// 0.6.0: chats are opened from the Chats panel, before the debate exists.
test('openChats preflights then opens both', async () => {
  const sides = { chatgpt: fakeSide('chatgpt', []), gemini: fakeSide('gemini', []) };
  await openChats(sides, { temporary: true });
  for (const sd of ['chatgpt', 'gemini']) {
    assert.equal(sides[sd].preflights, 1);
    assert.deepEqual(sides[sd].newChats, [{ temporary: true }]);
  }
});

test('openChats stops at a preflight error and opens nothing', async () => {
  const sides = { chatgpt: fakeSide('chatgpt', []), gemini: fakeSide('gemini', []) };
  sides.chatgpt.preflightError = new AifError('LOGGED_OUT', 'x', 'chatgpt');
  await assert.rejects(openChats(sides, { temporary: true }), e => e.code === 'LOGGED_OUT' && e.side === 'chatgpt');
  assert.deepEqual(sides.chatgpt.newChats, []);
  assert.deepEqual(sides.gemini.newChats, []);
});

test('a debate created with chatsReady never opens chats', async () => {
  const sc = [r('OPEN'), r('AGREED'), 'S'];
  const sides = { chatgpt: fakeSide('chatgpt', sc), gemini: fakeSide('gemini', sc) };
  const state = createDebate('Q', normalizeSettings({ questionRounds: 0 }), { chatsReady: true, setup: { chatgpt: 'a', gemini: 'b' } });
  const out = await runDebate(state, sides, fakeHooks());
  assert.equal(out.status, 'done');
  assert.deepEqual(sides.chatgpt.newChats, []);
  assert.deepEqual(sides.gemini.newChats, []);
  assert.equal(out.setup.chatgpt, 'a');
});

test('a debate saved before 0.6 still opens its chats', async () => {
  const sc = [r('OPEN'), r('AGREED'), 'S'];
  const sides = { chatgpt: fakeSide('chatgpt', sc), gemini: fakeSide('gemini', sc) };
  const state = createDebate('Q', normalizeSettings({ questionRounds: 0 }));
  assert.equal(state.setup, null);
  await runDebate(state, sides, fakeHooks());
  assert.equal(sides.chatgpt.newChats.length, 1);
  assert.equal(sides.gemini.newChats.length, 1);
});

test('a panel debate expects each chat to be as temporary as it was at Start', async () => {
  const sc = [r('OPEN'), r('AGREED'), 'S'];
  const sides = { chatgpt: fakeSide('chatgpt', sc), gemini: fakeSide('gemini', sc) };
  const state = createDebate('Q', normalizeSettings({ questionRounds: 0, chatMode: 'temporary' }),
    { chatsReady: true, setup: { chatgpt: 'a', gemini: 'b' }, temporary: { chatgpt: false, gemini: true } });
  await runDebate(state, sides, fakeHooks());
  assert.equal(sides.chatgpt.calls[0].opts.temporary, false);
  assert.equal(sides.gemini.calls[0].opts.temporary, true);
});
