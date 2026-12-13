// Persistence on chrome.storage.local (or any area with the same promise API).
import { normalizeSettings, DEFAULT_PROMPTS } from './prompts.js';

const PAST_MAX = 20;

// 0.4 kept one shared answer: { questions, asked, answer }. Now one ask per question round, answers per chat.
function clarifyV3(c, rounds) {
  if (!c || !('asked' in c)) return c ?? null;
  if (!c.asked) return { done: true, assume: [], asks: [] };
  const waiting = c.answer == null && (rounds?.length ?? 0) <= 1;
  if (waiting) return { done: false, assume: [], asks: [{ questions: c.questions, answers: null, replies: {} }] };
  // answered in 0.4: done only if round 1 (which carried the answer) already exists; otherwise send it now
  const askers = Object.keys(c.questions).filter(k => c.questions[k]?.length);
  return { done: (rounds?.length ?? 0) > 1, assume: c.answer ? [] : askers,
    asks: [{ questions: c.questions, answers: Object.fromEntries(askers.map(k => [k, c.answer ?? ''])), replies: {} }] };
}

// Debates saved by older versions: current instructions instead of replaced defaults, a format version,
// and no clarifying step (they are past their first answers). Extra rounds from Continue are kept.
export function migrateDebate(d) {
  if (!d || d.v >= 3) return d;
  if (d.v === 2) return { ...d, v: 3, clarify: clarifyV3(d.clarify, d.rounds), settings: { ...d.settings, questionRounds: normalizeSettings(d.settings).questionRounds } };
  const prompts = normalizeSettings({ prompts: d.settings?.prompts }).prompts;
  // The last prompt each chat got (needed by the chat check before Continue): the summarizer's is its summary prompt.
  const lastSent = d.lastSent ?? Object.fromEntries(['chatgpt', 'gemini'].map(sd => {
    if (d.summary?.side === sd && d.summary.prompt) return [sd, d.summary.prompt];
    const r = [...(d.rounds ?? [])].reverse().find(x => x?.[sd]);
    return [sd, r ? r[sd].prompt : null];
  }));
  return { ...d, v: 3, clarify: null, lastSent, settings: { ...d.settings, prompts, questionRounds: 0 } };
}

export function createStore(area) {
  const get1 = async k => (await area.get(k))[k];
  return {
    async loadSettings() { return normalizeSettings(await get1('settings') ?? {}); },
    // Only instructions the user changed are stored, so improved defaults reach everyone else.
    async saveSettings(s) {
      const n = normalizeSettings(s);
      const prompts = Object.fromEntries(Object.entries(n.prompts).filter(([k, v]) => v !== DEFAULT_PROMPTS[k]));
      await area.set({ settings: { ...n, prompts } });
      return n;
    },
    async loadCurrent() { return migrateDebate((await get1('current')) ?? null); },
    async saveCurrent(state) { await area.set({ current: state }); },
    async clearCurrent() { await area.remove('current'); },
    async archive(state) {
      const past = ((await get1('past')) ?? []).filter(d => d.id !== state.id);
      past.unshift(state);
      await area.set({ past: past.slice(0, PAST_MAX) });
      await area.remove('current');
    },
    async listPast() { return ((await get1('past')) ?? []).map(migrateDebate); },
    async deletePast(id) { await area.set({ past: ((await get1('past')) ?? []).filter(d => d.id !== id) }); },
    async clearPast() { await area.remove('past'); },
  };
}
