// Clarifying questions after the first answers; site error pages; saved-debate upgrades.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createDebate, runDebate, answerQuestions, relayText } from '../extension/src/engine.js';
import { splitQuestions } from '../extension/src/status.js';
import { normalizeSettings, buildOpening, DEFAULT_SETTINGS } from '../extension/src/prompts.js';
import { createStore, migrateDebate } from '../extension/src/storage.js';
import { fakeArea } from './storage.test.js';
import { fakeSide, fakeHooks, r } from './fakes.js';

const setup = (gpt, gem, settings = {}) => ({
  state: createDebate('Quali agenzie?', normalizeSettings(settings)),
  sides: { chatgpt: fakeSide('chatgpt', gpt), gemini: fakeSide('gemini', gem) },
  hooks: fakeHooks(),
});
const withQ = (ans, ...qs) => `${ans}\n\n**QUESTIONS:**\n${qs.map((q, i) => `${i + 1}. ${q}`).join('\n')}`;

test('question rounds: 1 by default, 0 = no questions note', () => {
  assert.equal(DEFAULT_SETTINGS.questionRounds, 1);
  assert.equal(normalizeSettings({ questionRounds: 9 }).questionRounds, 5);
  assert.equal(normalizeSettings({ askQuestions: false }).questionRounds, 0); // 0.4 setting
  const p = buildOpening(normalizeSettings({}), 'Quali agenzie?');
  assert.ok(p.startsWith('Quali agenzie?\n\n'));
  assert.match(p, /QUESTIONS:/);
  assert.doesNotMatch(buildOpening(normalizeSettings({ questionRounds: 0 }), 'Quali agenzie?'), /QUESTIONS:/);
});

test('splitQuestions finds the QUESTIONS block, through bold and numbering', () => {
  assert.deepEqual(splitQuestions(withQ('Risposta.', 'Zona?', 'Prezzo?')), { body: 'Risposta.', questions: ['Zona?', 'Prezzo?'] });
  assert.deepEqual(splitQuestions('Just an answer.'), { body: 'Just an answer.', questions: [] });
  assert.deepEqual(splitQuestions('A\nQUESTIONS: none'), { body: 'A', questions: [] });
});

test('each chat gets only its own answers, then the debate starts from its updated answer', async () => {
  const { state, sides, hooks } = setup([withQ('A1', 'Zona?'), 'A2 updated', r('DISPUTED'), 'F'], ['B1', r('DISPUTED'), 'F'], { maxRounds: 1 });
  let out = await runDebate(state, sides, hooks);
  assert.equal(out.status, 'awaiting_user');
  assert.deepEqual(out.clarify.asks[0].questions, { chatgpt: ['Zona?'], gemini: [] });
  assert.ok(hooks.events.some(e => e.type === 'questions'));

  out = await runDebate(out, sides, hooks); // not answered yet: nothing happens
  assert.equal(out.status, 'awaiting_user');
  assert.equal(sides.chatgpt.calls.length, 1);

  answerQuestions(out, { chatgpt: 'Bologna centro.' });
  out = await runDebate(out, sides, hooks);
  assert.equal(out.status, 'done');
  assert.match(sides.chatgpt.calls[1].prompt, /^You asked:\n- Zona\?\n\nMy answers:\nBologna centro\./);
  assert.equal(sides.gemini.calls.length, 2); // first answer and round 1: no answers message
  assert.ok(sides.gemini.calls[1].prompt.includes('A2 updated')); // relays the updated answer
  assert.ok(!sides.gemini.calls[1].prompt.includes('A1'));
  assert.ok(!/My answers|won't answer/.test(sides.chatgpt.calls[2].prompt)); // round 1: no prefix
});

test('they may ask again after your answers, up to the setting', async () => {
  const { state, sides, hooks } = setup([withQ('A1', 'Zona?'), withQ('A2', 'Budget?'), 'A3', r('DISPUTED'), 'F'], ['B1', r('DISPUTED'), 'F'], { maxRounds: 1, questionRounds: 3 });
  let out = await runDebate(state, sides, hooks);
  answerQuestions(out, { chatgpt: 'Centro' });
  out = await runDebate(out, sides, hooks);
  assert.equal(out.status, 'awaiting_user');
  assert.deepEqual(out.clarify.asks[1].questions, { chatgpt: ['Budget?'], gemini: [] });
  answerQuestions(out, { chatgpt: '300k' });
  out = await runDebate(out, sides, hooks);
  assert.equal(out.status, 'done');
  assert.ok(sides.gemini.calls[1].prompt.includes('A3'));
});

test('at the limit they are told not to ask more, and leftover questions become assumptions', async () => {
  const { state, sides, hooks } = setup([withQ('A1', 'Zona?'), withQ('A2', 'Budget?'), r('DISPUTED'), 'F'], ['B1', r('DISPUTED'), 'F'], { maxRounds: 1, questionRounds: 1 });
  let out = await runDebate(state, sides, hooks);
  answerQuestions(out, { chatgpt: 'Centro' });
  out = await runDebate(out, sides, hooks);
  assert.equal(out.status, 'done');
  assert.match(sides.chatgpt.calls[1].prompt, /Don't ask more questions/);
  assert.match(sides.chatgpt.calls[2].prompt, /^I won't answer the questions/);
});

test('an empty box skips that chat only; Skip skips all', async () => {
  let { state, sides, hooks } = setup([withQ('A1', 'Zona?'), r('DISPUTED'), 'F'], [withQ('B1', 'Budget?'), 'B2', r('DISPUTED'), 'F'], { maxRounds: 1 });
  let out = await runDebate(state, sides, hooks);
  answerQuestions(out, { chatgpt: '', gemini: '300k' });
  out = await runDebate(out, sides, hooks);
  assert.match(sides.gemini.calls[1].prompt, /^You asked:\n- Budget\?\n\nMy answers:\n300k/);
  assert.match(sides.chatgpt.calls[1].prompt, /^I won't answer the questions/);
  assert.equal(out.status, 'done');

  ({ state, sides, hooks } = setup([withQ('A1', 'Zona?'), r('DISPUTED'), 'F'], [withQ('B1', 'Budget?'), r('DISPUTED'), 'F'], { maxRounds: 1 }));
  out = await runDebate(state, sides, hooks);
  answerQuestions(out, {});
  out = await runDebate(out, sides, hooks);
  for (const sd of ['chatgpt', 'gemini']) assert.match(sides[sd].calls[1].prompt, /^I won't answer the questions/);
});

test('no questions: no pause', async () => {
  const { state, sides, hooks } = setup(['A1', r('DISPUTED'), 'F'], ['B1', r('DISPUTED'), 'F'], { maxRounds: 1 });
  const out = await runDebate(state, sides, hooks);
  assert.equal(out.status, 'done');
  assert.doesNotMatch(sides.chatgpt.calls[1].prompt, /My answers|won't answer/);
});

test('relayed opening drops the questions block', () => {
  assert.equal(relayText({ text: withQ('Answer.', 'Zona?'), sources: [] }, { opening: true }), 'Answer.');
});

// ---- site error pages ----
test('a site error page pauses as SITE_ERROR, from alerts or a very short reply only', () => {
  const ctx = { console }; ctx.globalThis = ctx;
  vm.runInNewContext(readFileSync(new URL('../extension/adapters/common.js', import.meta.url), 'utf8'), ctx);
  const src = readFileSync(new URL('../extension/adapters/chatgpt.js', import.meta.url), 'utf8');
  const errorRe = new Function(`return ${src.match(/const ERROR_RE = (\/.*\/[a-z]*);/)[1]}`)();
  const c = o => ctx.AIF.classifyBlocker({ limitRe: /zzz/, captchaRe: /zzz/, errorRe, alerts: '', reply: '', ...o })?.[0];
  assert.equal(c({ alerts: 'Something went wrong. Please try again.' }), 'SITE_ERROR');
  assert.equal(c({ reply: 'Network error' }), 'SITE_ERROR');
  assert.equal(c({ reply: 'Se qualcosa va storto: something went wrong with the sale, the agency must refund you. '.repeat(3) }), undefined);
});

// ---- saved debates from older versions ----
test('debates saved by older versions load with current instructions and a format version', async () => {
  const area = fakeArea();
  const old = { id: 'o', question: 'Q', status: 'paused', rounds: [], settings: { maxRounds: 12, chatMode: 'temporary', prompts: {
    opening: 'You are in a structured debate with another AI. Your reader is a machine', critique: "Below is the other AI's latest reply. For EACH of its claims write x", summary: 'mine {{opponent}}' } } };
  await area.set({ current: old, past: [old] });
  const s = createStore(area);
  const cur = await s.loadCurrent();
  assert.equal(cur.v, 3);
  assert.equal(cur.settings.maxRounds, 12); // a continued debate keeps its extra rounds
  assert.equal(cur.settings.prompts.critique, DEFAULT_SETTINGS.prompts.critique);
  assert.equal(cur.settings.prompts.summary, 'mine {{opponent}}');
  assert.equal(cur.settings.questionRounds, 0);
  assert.equal((await s.listPast())[0].v, 3);
});

test('a 0.4 debate waiting for answers (one shared field) loads in the new shape', () => {
  const d = migrateDebate({ v: 2, id: 'w', status: 'awaiting_user', settings: { askQuestions: true, prompts: {} }, rounds: [{}],
    clarify: { questions: { chatgpt: ['Zona?'], gemini: [] }, asked: true, answer: null } });
  assert.deepEqual(d.clarify, { done: false, assume: [], asks: [{ questions: { chatgpt: ['Zona?'], gemini: [] }, answers: null, replies: {} }] });
  assert.equal(d.settings.questionRounds, DEFAULT_SETTINGS.questionRounds);
  const answered = migrateDebate({ v: 2, id: 'w2', settings: { prompts: {} }, rounds: [{}, {}], clarify: { questions: { chatgpt: ['Z'], gemini: [] }, asked: true, answer: 'x' } });
  assert.equal(answered.clarify.done, true);
});
