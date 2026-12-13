import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../extension/src/storage.js';
import { DEFAULT_SETTINGS } from '../extension/src/prompts.js';

export function fakeArea() {
  const m = new Map();
  return {
    m,
    async get(keys) { const o = {}; for (const k of [].concat(keys)) if (m.has(k)) o[k] = structuredClone(m.get(k)); return o; },
    async set(obj) { for (const [k, v] of Object.entries(obj)) m.set(k, structuredClone(v)); },
    async remove(keys) { for (const k of [].concat(keys)) m.delete(k); },
  };
}

test('loadSettings defaults when empty', async () => {
  assert.deepEqual(await createStore(fakeArea()).loadSettings(), DEFAULT_SETTINGS);
});
test('saveSettings normalizes and round-trips', async () => {
  const s = createStore(fakeArea());
  await s.saveSettings({ maxRounds: 50, summarizer: 'gemini' });
  const got = await s.loadSettings();
  assert.equal(got.maxRounds, 10);
  assert.equal(got.summarizer, 'gemini');
});
test('current debate save/load/clear', async () => {
  const s = createStore(fakeArea());
  assert.equal(await s.loadCurrent(), null);
  await s.saveCurrent({ id: 'x' });
  assert.equal((await s.loadCurrent()).id, 'x');
  await s.clearCurrent();
  assert.equal(await s.loadCurrent(), null);
});
test('archive keeps newest 20 first', async () => {
  const s = createStore(fakeArea());
  for (let i = 0; i < 25; i++) await s.archive({ id: 'd' + i });
  const past = await s.listPast();
  assert.equal(past.length, 20);
  assert.equal(past[0].id, 'd24');
});
test('archive dedupes by id and clears current', async () => {
  const s = createStore(fakeArea());
  await s.saveCurrent({ id: 'a' });
  await s.archive({ id: 'a', n: 1 });
  await s.archive({ id: 'a', n: 2 });
  const past = await s.listPast();
  assert.equal(past.length, 1);
  assert.equal(past[0].n, 2);
  assert.equal(await s.loadCurrent(), null);
});
test('saveSettings stores only instructions the user changed', async () => {
  const area = fakeArea();
  const s = createStore(area);
  await s.saveSettings({ prompts: { ...DEFAULT_SETTINGS.prompts, summary: 'Mine {{opponent}}' } });
  assert.deepEqual(area.m.get('settings').prompts, { summary: 'Mine {{opponent}}' });
  const got = await s.loadSettings();
  assert.equal(got.prompts.summary, 'Mine {{opponent}}');
  assert.equal(got.prompts.critique, DEFAULT_SETTINGS.prompts.critique);
});
test('delete one past debate, or all', async () => {
  const s = createStore(fakeArea());
  for (const id of ['a', 'b', 'c']) await s.archive({ id });
  await s.deletePast('b');
  assert.deepEqual((await s.listPast()).map(d => d.id), ['c', 'a']);
  await s.clearPast();
  assert.deepEqual(await s.listPast(), []);
});
