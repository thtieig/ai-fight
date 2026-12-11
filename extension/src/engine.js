// The debate engine: round control, agreement rule, pause/resume. No page code.
import { parseStatus, splitStatus, splitQuestions } from './status.js';
import { buildOpening, buildCritique, buildSummary, ASSUME_NOTE, answersPrompt } from './prompts.js';

export const SIDES = ['chatgpt', 'gemini'];
const LABEL = { chatgpt: 'ChatGPT', gemini: 'Gemini' };
const other = side => (side === 'chatgpt' ? 'gemini' : 'chatgpt');

export class AifError extends Error {
  constructor(code, message, side) { super(message); this.name = 'AifError'; this.code = code; this.side = side; }
}

const toAif = (err, side) => {
  if (err instanceof AifError) { if (!err.side) err.side = side; return err; }
  return new AifError('NOT_FOUND', err?.message ?? String(err), side);
};

// chatsReady: the chats were already opened (Chats panel, 0.6.0), so the debate starts in them as they are.
// setup: what the Chats panel showed for each chat at Start, kept for the report.
// temporary: per chat, whether it was temporary at Start (null: as Settings say).
export function createDebate(question, settings, { chatsReady = false, setup = null, temporary = null } = {}) {
  return {
    v: 3, clarify: null,
    id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    createdAt: new Date().toISOString(),
    question, settings,
    status: 'running', chatsReady, setup, chatTemporary: temporary,
    rounds: [], pending: { chatgpt: null, gemini: null }, lastSent: { chatgpt: null, gemini: null },
    outcome: null, summary: null, error: null, warnings: [],
  };
}

// Open a new chat on both sides (Chats panel), after checking both are logged in and usable: if either
// preflight fails, nothing is opened. Throws the first AifError, with its side.
export async function openChats(sides, { temporary }) {
  for (const sd of SIDES) {
    try { await sides[sd].preflight(); } catch (e) { throw toAif(e, sd); }
  }
  const res = await Promise.allSettled(SIDES.map(sd => sides[sd].newChat({ temporary })));
  const bad = res.findIndex(x => x.status === 'rejected');
  if (bad >= 0) throw toAif(res[bad].reason, SIDES[bad]);
}

// What the other AI gets to read: the reply without its STATUS marker (that is for the engine),
// the remaining disagreement in plain words, and the sources.
export function relayText(msg, { opening = false } = {}) {
  const text = opening ? splitQuestions(msg.text).body : msg.text; // the other AI's questions are for the user
  const { body, status } = splitStatus(text);
  const still = status.kind === 'DISPUTED' && status.claims ? `\n\n(Still disagrees on: ${status.claims})` : '';
  const src = msg.sources?.length ? `\n\nSOURCES:\n${msg.sources.map(u => '- ' + u).join('\n')}` : '';
  return body + still + src;
}

// Clarifying questions. state.clarify = { done, assume: [sides told to assume], asks: [{ questions: {side: [..]},
// answers: {side: text} | null (waiting for the user), replies: {side: reply} }] }.
// The user's answers, one per chat ('' or missing = skip that chat: it will be told to assume).
export function answerQuestions(state, answers) {
  const cur = state.clarify?.asks?.at(-1);
  if (!cur || cur.answers) return state;
  cur.answers = Object.fromEntries(SIDES.filter(sd => cur.questions[sd]?.length).map(sd => [sd, String(answers?.[sd] ?? '').trim()]));
  for (const sd of SIDES) if (cur.questions[sd]?.length && !cur.answers[sd] && !state.clarify.assume.includes(sd)) state.clarify.assume.push(sd);
  state.status = 'running';
  return state;
}

// A side's latest answer to the question: its last reply during the questions, else its first answer.
function latestAnswer(state, sd) {
  for (const a of [...(state.clarify?.asks ?? [])].reverse()) if (a.replies?.[sd]) return a.replies[sd];
  return state.rounds[0][sd];
}

// "Continue X rounds" after a finished debate: same chats, more critique rounds, then a new final answer.
export function continueDebate(state, extraRounds) {
  const last = state.rounds.length - 1;
  if (state.summary?.text) (state.earlierSummaries ??= []).push({ ...state.summary, outcome: state.outcome });
  state.summary = null;
  state.outcome = null;
  state.continuedAfter = last; // agreement before this round was already used up
  state.settings = { ...state.settings, maxRounds: last + Math.max(1, Math.round(extraRounds)) };
  state.status = 'running';
  state.error = null;
  return state;
}

// The last prompt we sent to a side (debates saved before 0.3 have no lastSent: derive it from the rounds).
function lastSentTo(state, sd) {
  if (state.lastSent && sd in state.lastSent) return state.lastSent[sd];
  for (let i = state.rounds.length - 1; i >= 0; i--) if (state.rounds[i]?.[sd]) return state.rounds[i][sd].prompt;
  return null;
}

export async function runDebate(state, sides, hooks) {
  const s = state.settings;
  const temporary = s.chatMode === 'temporary';
  const tempFor = sd => state.chatTemporary?.[sd] ?? temporary; // panel debates: as each chat was at Start
  const save = () => hooks.save(state);
  const ev = e => hooks.onEvent?.(e);
  const complete = i => !!(state.rounds[i]?.chatgpt && state.rounds[i]?.gemini);

  async function pause(err, side) {
    const e = toAif(err, side);
    state.status = 'paused';
    state.error = { side: e.side ?? null, code: e.code, message: e.message };
    await save();
    ev({ type: 'paused', side: state.error.side, message: `${LABEL[state.error.side] ?? ''} ${e.code}: ${e.message}`.trim() });
    return state;
  }

  // Ask the given sides in parallel; slot is where each reply is stored. Returns false if paused.
  async function askSides(todo, round, promptFor, slot, label) {
    const results = await Promise.allSettled(todo.map(async sd => {
      const resume = state.pending[sd] != null;
      const prompt = state.pending[sd] ?? promptFor(sd);
      state.pending[sd] = prompt;
      await save();
      ev({ type: 'asking', side: sd, round });
      const r = await sides[sd].ask(prompt, { resume, previous: lastSentTo(state, sd), temporary: tempFor(sd) });
      slot[sd] = { prompt, text: r.text, sources: r.sources ?? [], status: parseStatus(r.text) };
      state.lastSent = { ...state.lastSent, [sd]: prompt };
      state.pending[sd] = null;
      await save();
      ev({ type: 'reply', side: sd, round, message: label(slot[sd]) });
    }));
    const bad = results.findIndex(x => x.status === 'rejected');
    if (bad >= 0) { await pause(results[bad].reason, todo[bad]); return false; }
    return true;
  }
  function askRound(i, promptFor) {
    state.rounds[i] ??= { chatgpt: null, gemini: null };
    return askSides(SIDES.filter(sd => !state.rounds[i][sd]), i, promptFor, state.rounds[i], m => (i === 0 ? 'answered' : m.status.kind));
  }

  // Clarifying questions after the first answers. Returns 'wait' (user's turn), 'paused' or 'done'.
  async function clarify() {
    const max = s.questionRounds ?? 0;
    if (!max || state.clarify?.done) return 'done';
    const c = (state.clarify ??= { done: false, assume: [], asks: [] });
    for (;;) {
      const cur = c.asks.at(-1);
      if (cur && !cur.answers) return 'wait';
      if (cur) {
        const todo = SIDES.filter(sd => cur.answers[sd] && !cur.replies[sd]);
        const more = c.asks.length < max;
        if (todo.length && !(await askSides(todo, 'questions', sd => answersPrompt(cur.questions[sd], cur.answers[sd], more), cur.replies, () => 'updated answer'))) return 'paused';
      }
      // new questions: from the first answers, then only from replies to the user's answers
      const from = sd => (cur ? cur.replies[sd] : state.rounds[0][sd]);
      const questions = Object.fromEntries(SIDES.map(sd => [sd, from(sd) ? splitQuestions(from(sd).text).questions : []]));
      const askers = SIDES.filter(sd => questions[sd].length);
      if (askers.length && c.asks.length < max && !hooks.shouldStop()) { c.asks.push({ questions, answers: null, replies: {} }); await save(); ev({ type: 'questions' }); return 'wait'; }
      for (const sd of askers) if (!c.assume.includes(sd)) c.assume.push(sd); // over the limit: they must assume
      c.done = true;
      await save();
      return 'done';
    }
  }

  const critiqueFor = i => sd => (i === 1 && state.clarify?.assume?.includes(sd) ? ASSUME_NOTE : '')
    + buildCritique(s, i === 1 ? relayText(latestAnswer(state, other(sd)), { opening: true }) : relayText(state.rounds[i - 1][other(sd)]), i);
  // Round 0 is the plain answer to the question; only critique rounds can agree (after a Continue: only new ones).
  const bothAgreed = i => i >= 1 && i > (state.continuedAfter ?? 0) && SIDES.every(sd => state.rounds[i][sd].status.kind === 'AGREED');

  if (state.clarify?.asks?.at(-1)?.answers === null) return state; // still waiting for the user's answers
  state.status = 'running';
  state.error = null;
  await save();
  ev({ type: 'running' });

  for (const sd of SIDES) {
    try { await sides[sd].preflight(); } catch (e) { return pause(e, sd); }
  }

  if (!state.chatsReady) {
    const res = await Promise.allSettled(SIDES.map(sd => sides[sd].newChat({ temporary })));
    const bad = res.findIndex(x => x.status === 'rejected');
    if (bad >= 0) return pause(res[bad].reason, SIDES[bad]);
    state.chatsReady = true;
    await save();
  }

  if (!complete(0) && !(await askRound(0, () => buildOpening(s, state.question)))) return state;

  if (state.rounds.length === 1) { // questions only before round 1
    const step = await clarify();
    if (step === 'paused') return state;
    if (step === 'wait') { state.status = 'awaiting_user'; await save(); return state; }
  }

  while (!state.outcome) {
    const last = state.rounds.length - 1;
    if (!complete(last)) { // resuming in the middle of a critique round
      if (!(await askRound(last, critiqueFor(last)))) return state;
      continue;
    }
    if (bothAgreed(last)) { state.outcome = { agreed: true, rounds: last }; break; }
    if (last >= s.maxRounds) { state.outcome = { agreed: false, rounds: last }; break; }
    if (s.stepMode && !hooks.shouldStop()) { ev({ type: 'waiting' }); await hooks.waitForNext(); }
    if (hooks.shouldStop()) { state.outcome = { agreed: false, stopped: true, rounds: last }; ev({ type: 'stopping' }); break; }
    const i = last + 1;
    if (!(await askRound(i, critiqueFor(i)))) return state;
  }
  await save();

  if (!state.summary?.text) {
    const sd = s.summarizer;
    const resume = !!state.summary?.prompt;
    const lastRound = state.rounds[state.rounds.length - 1];
    const otherLast = state.rounds.length === 1 // stopped before round 1: the other's latest answer, questions removed
      ? relayText(latestAnswer(state, other(sd)), { opening: true }) : relayText(lastRound[other(sd)]);
    const prompt = state.summary?.prompt ?? buildSummary(s, otherLast, state.outcome);
    state.summary = { side: sd, prompt, text: null, pending: true };
    await save();
    ev({ type: 'asking', side: sd, round: 'summary' });
    try {
      const r = await sides[sd].ask(prompt, { resume, previous: lastSentTo(state, sd), temporary: tempFor(sd) });
      state.summary.text = r.text;
      state.lastSent = { ...state.lastSent, [sd]: prompt };
      state.summary.pending = false;
    } catch (e) { return pause(e, sd); }
    await save();
  }

  if (s.chatMode === 'normal') {
    for (const sd of SIDES) {
      try { await sides[sd].tagChat(s.tag); }
      catch (e) { state.warnings.push(`${LABEL[sd]}: chat could not be renamed (${e.message})`); }
    }
  }

  state.status = 'done';
  await hooks.archive(state);
  ev({ type: 'done' });
  return state;
}
