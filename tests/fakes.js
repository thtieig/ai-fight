// Test doubles for the debate engine.
import { AifError } from '../extension/src/engine.js';

export const r = status => `ANSWER: x\nCLAIMS:\n1. c\nSTATUS: ${status}`;

export function fakeSide(name, script) {
  const side = {
    name, script: [...script], calls: [], newChats: [], tags: [], preflights: 0,
    preflightError: null, tagError: null, chatGone: false, checks: [],
    async preflight() { side.preflights++; if (side.preflightError) throw side.preflightError; },
    async newChat(opts) { side.newChats.push(opts); },
    async ask(prompt, opts = {}) {
      side.calls.push({ prompt, opts });
      if (!side.script.length) throw new Error(`${name}: script exhausted`);
      const item = side.script.shift();
      if (item instanceof AifError) throw item;
      return typeof item === 'string' ? { text: item, sources: [] } : item;
    },
    async tagChat(tag) { side.tags.push(tag); if (side.tagError) throw side.tagError; },
  };
  return side;
}

export function fakeHooks({ stopAfterRound = null } = {}) {
  const h = {
    saves: [], archives: [], events: [], waits: 0,
    async save(state) { h.saves.push(structuredClone(state)); },
    async archive(state) { h.archives.push(structuredClone(state)); },
    onEvent(e) { h.events.push(e); },
    shouldStop() {
      const last = h.saves[h.saves.length - 1];
      return stopAfterRound != null && !!last && last.rounds.length - 1 >= stopAfterRound;
    },
    async waitForNext() { h.waits++; },
  };
  return h;
}
