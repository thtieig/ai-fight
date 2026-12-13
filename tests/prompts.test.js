import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BRIEF_NOTE, roundWords, DEFAULT_PROMPTS, DEFAULT_SETTINGS, normalizeSettings, buildOpening, buildCritique, buildSummary, outcomeText } from '../extension/src/prompts.js';

test('normalizeSettings clamps and coerces', () => {
  assert.equal(normalizeSettings({ maxRounds: 99 }).maxRounds, 10);
  assert.equal(normalizeSettings({ maxRounds: 0 }).maxRounds, 1);
  assert.equal(normalizeSettings({ timeoutMin: 999 }).timeoutMin, 60);
  assert.equal(normalizeSettings({ summarizer: 'x' }).summarizer, 'chatgpt');
  assert.equal(normalizeSettings({ chatMode: 'x' }).chatMode, 'temporary');
  assert.equal(normalizeSettings({ prompts: { opening: 'O {{question}}' } }).prompts.critique, DEFAULT_PROMPTS.critique);
  assert.deepEqual(normalizeSettings({}), DEFAULT_SETTINGS);
});
test('defaults match the spec', () => {
  assert.deepEqual({ ...DEFAULT_SETTINGS, prompts: undefined },
    { maxRounds: 3, chatMode: 'temporary', tag: '[AIF]', summarizer: 'chatgpt', stepMode: false, timeoutMin: 10, questionRounds: 1, prompts: undefined });
  assert.ok(!DEFAULT_PROMPTS.opening.startsWith('[AIF]'));
});
test('opening is the question exactly as typed, then the brevity note (temporary mode)', () => {
  assert.equal(buildOpening(normalizeSettings({ questionRounds: 0 }), 'Quali agenzie?\n1. a\n2. b'), `Quali agenzie?\n1. a\n2. b\n\n${BRIEF_NOTE}`);
  assert.match(BRIEF_NOTE, /briefly/);
  assert.match(BRIEF_NOTE, /names and numbers/);
});
test('buildOpening normal mode prefixes tag and memory line', () => {
  assert.equal(buildOpening(normalizeSettings({ chatMode: 'normal', questionRounds: 0 }), 'Q?'), `[AIF] Do not save anything from this chat to memory.\n\nQ?\n\n${BRIEF_NOTE}`);
});
test('critique relays the other answer and asks agree / change / stand, no claims audit', () => {
  const p = buildCritique(normalizeSettings({}), 'THEIR REPLY');
  assert.ok(p.includes('---\nTHEIR REPLY\n---'));
  assert.match(p, /Do you agree/);
  assert.match(p, /^Round one\.\n\n/);
  assert.match(p, /Don't repeat your answer/);
  assert.match(p, /what you now change/);
  assert.match(p, /web search/);
  assert.doesNotMatch(p, /full updated answer/);
  assert.match(p, /language my question is written in/);
  assert.match(p, /STATUS: AGREED/);
  assert.match(p, /STATUS: DISPUTED: </);
  assert.doesNotMatch(p, /ACCEPT|REJECT|CLAIMS|claim numbers/);
});
test('buildSummary carries the outcome text', () => {
  const s = normalizeSettings({});
  assert.ok(buildSummary(s, 'R', { agreed: false, unconfirmed: false, rounds: 3 }).includes('no agreement after 3 rounds'));
  assert.ok(buildSummary(s, 'R', { agreed: true, unconfirmed: false, rounds: 2 }).includes(outcomeText({ agreed: true, unconfirmed: false, rounds: 2 })));
  assert.equal(outcomeText({ agreed: true, unconfirmed: false, rounds: 2 }), 'agreed after 2 rounds');
  assert.equal(outcomeText({ agreed: false, unconfirmed: true, rounds: 3 }), 'agreed in the last round but not confirmed, after 3 rounds');
  const p = buildSummary(s, 'LAST', { agreed: true, rounds: 1 });
  assert.ok(p.includes('---\nLAST\n---'));
  assert.match(p, /final answer to my original question/);
  assert.match(p, /language my question is written in/);
  assert.match(p, /every name/);
  assert.doesNotMatch(p, /plain English|positions changed/);
  assert.match(p, /plain words, no jargon/);
  assert.match(p, /full answer is earlier in this chat/);
});
test('saved copies of the old default instructions are replaced by the new defaults', () => {
  const old = {
    opening: 'You are in a structured debate with another AI. Your reader is a\nmachine ... QUESTION: {{question}}',
    critique: "Below is the other AI's latest reply. For EACH of its claims write\nACCEPT ... {{opponent}}",
    summary: 'The debate is over ({{outcome}}). Below is the\nother AI ... {{opponent}}',
  };
  assert.deepEqual(normalizeSettings({ prompts: old }).prompts, DEFAULT_PROMPTS);
  assert.equal(normalizeSettings({ prompts: { critique: 'My own {{opponent}}' } }).prompts.critique, 'My own {{opponent}}');
});
test('edited prompt without placeholder still relays the opponent', () => {
  const s = normalizeSettings({ prompts: { critique: 'Critique this.' } });
  assert.equal(buildCritique(s, 'XYZ', 2), 'Round two.\n\nCritique this.\n\nOTHER AI:\nXYZ');
  const o = normalizeSettings({ prompts: { opening: 'Answer.' }, questionRounds: 0 });
  assert.ok(buildOpening(o, 'Q?').includes('\n\nQUESTION: Q?'));
});

test('0.5.4 default wording saved in settings is replaced by the new defaults', () => {
  const crit = 'Another AI was asked the same question. Here is its latest reply:\n---\n{{opponent}}\n---\nCompare it with your answer. Do you agree? Has it changed your mind ...';
  const sum = 'The discussion with the other AI is over ({{outcome}}). Here is its last reply:\n---\n{{opponent}}\n---\nNow give me your final answer ...';
  assert.deepEqual(normalizeSettings({ prompts: { critique: crit, summary: sum } }).prompts, DEFAULT_PROMPTS);
});

test('consecutive round messages never look the same to the sent-message check (letters only)', async () => {
  const { sameMessage } = await import('../extension/src/side.js');
  const s = normalizeSettings({});
  const same = 'I agree, nothing to change.\nSTATUS: AGREED';
  for (const n of [1, 2, 9, 10, 20, 21])
    assert.ok(!sameMessage(buildCritique(s, same, n), buildCritique(s, same, n + 1)), `rounds ${n} and ${n + 1}`);
  assert.equal(roundWords(21), 'two one');
});
