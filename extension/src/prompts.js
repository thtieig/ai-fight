// Debate instructions and settings. Templates use {{question}}, {{opponent}}, {{outcome}}.

// The debate copies the owner's manual flow: each chat gets the plain question (plus a brevity line), then each
// round is "the other AI answered this: agree, change your mind, or stand by your answer?". Each chat keeps
// its own context, so rounds ask only for what changed, never for the full answer again.
export const DEFAULT_PROMPTS = Object.freeze({
  opening: `{{question}}`,
  critique: `Another AI was asked the same question. Here is its latest reply:
---
{{opponent}}
---
Do you agree? Don't repeat your answer: I already have it above. Say only where you agree, where you disagree and why, and exactly what you now change in your answer. Name the point you mean (not "point 3"). Change your answer only where it gives a better fact, source or reason; where you think you are right, say why. Don't agree just to be polite, and don't argue about wording or side points. If a name or number is disputed, check it with a web search if you can. Be brief, in plain words, in the language my question is written in.
The very last line must be in English, exactly STATUS: AGREED if you two now agree on everything that matters for my question, otherwise STATUS: DISPUTED: <what you still disagree on, in a few words>`,
  summary: `The discussion with the other AI is over ({{outcome}}). Its full answer is earlier in this chat; here is its last reply:
---
{{opponent}}
---
Now give me your final answer to my original question, as if I had asked you directly, using everything useful from the discussion. Answer exactly what I asked, point by point, in plain words, no jargon, as short as the question allows. Include every name either of you proposed that was not shown to be wrong, each with the numbers I asked for (or "not found"). No extra sections and no account of the discussion. Then, in 2-3 lines at most, where your answer and the other AI's last reply still differ. Reply in the language my question is written in.`,
});

// Saved settings from before 2026-12-10 hold copies of the old default instructions
// (the "claims audit" debate). Recognised by their first words and replaced by the new defaults.
const OLD_DEFAULT_START = {
  opening: ['You are in a structured debate with another AI. Your reader is a'],
  critique: ["Below is the other AI's latest reply. For EACH of its claims write",
    'Another AI was asked the same question. Here is its latest reply:\n---\n{{opponent}}\n---\nDo you agree with it? Has it changed your mind on anything, or do you stand by your answer? Say what it got wrong or missed, and what you got wrong.',
    'Another AI was asked the same question. Here is its latest reply:\n---\n{{opponent}}\n---\nCompare it with your answer. Do you agree?'], // 0.2-0.5.4: asked for the full answer every round
  summary: ['The debate is over ({{outcome}}). Below is the',
    'The discussion with the other AI is over ({{outcome}}). Here is its last reply:'], // 0.2-0.5.4
};

export const DEFAULT_SETTINGS = Object.freeze({
  maxRounds: 3, chatMode: 'temporary', tag: '[AIF]', summarizer: 'chatgpt',
  stepMode: false, timeoutMin: 10, questionRounds: 1, prompts: DEFAULT_PROMPTS,
});

const clamp = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

export function normalizeSettings(p = {}) {
  const d = DEFAULT_SETTINGS;
  const prompts = {};
  for (const k of Object.keys(DEFAULT_PROMPTS)) {
    const v = p.prompts?.[k];
    const custom = typeof v === 'string' && v.trim() && !(OLD_DEFAULT_START[k] ?? []).some(old => v.startsWith(old));
    prompts[k] = custom ? v : DEFAULT_PROMPTS[k];
  }
  return {
    maxRounds: clamp(p.maxRounds ?? d.maxRounds, 1, 10, d.maxRounds),
    chatMode: p.chatMode === 'normal' ? 'normal' : 'temporary',
    tag: typeof p.tag === 'string' && p.tag.trim() ? p.tag.trim() : d.tag,
    summarizer: p.summarizer === 'gemini' ? 'gemini' : 'chatgpt',
    stepMode: p.stepMode === true,
    timeoutMin: clamp(p.timeoutMin ?? d.timeoutMin, 1, 60, d.timeoutMin),
    // how many times they may ask the user questions (0 = never); 0.4 had a yes/no askQuestions
    questionRounds: clamp(p.questionRounds ?? (p.askQuestions === false ? 0 : d.questionRounds), 0, 5, d.questionRounds),
    prompts,
  };
}

// Substitute a placeholder; if the (user-edited) template lacks it, append `fallbackLabel + value`.
function fill(tpl, key, value, fallbackLabel) {
  const ph = `{{${key}}}`;
  return tpl.includes(ph) ? tpl.split(ph).join(value) : `${tpl}\n\n${fallbackLabel}${value}`;
}

const rounds = n => `${n} round${n === 1 ? '' : 's'}`;
export function outcomeText(o) {
  if (o.stopped) return `stopped by you after ${rounds(o.rounds)}`;
  if (o.agreed) return `agreed after ${rounds(o.rounds)}`;
  if (o.unconfirmed) return /* debates archived before 2026-12-10 */ `agreed in the last round but not confirmed, after ${o.rounds} rounds`;
  return `no agreement after ${rounds(o.rounds)}`;
}

// Always added to the first message: the first answers are relayed in full, so they must be short.
export const BRIEF_NOTE = `(Answer briefly and concretely: the names and numbers I need, in plain words, no jargon, no background I didn't ask for.)`;

// Appended to the first message when "let the AIs ask me questions" is on.
export const QUESTIONS_NOTE = `(Answer as best you can now. If a missing detail would change your answer, end with a line QUESTIONS: followed by up to 3 short questions for me, in the language of my question. Otherwise don't ask anything.)`;

// Put at the top of round 1 for a chat whose questions were left unanswered (skipped, or over the limit).
export const ASSUME_NOTE = `I won't answer the questions: make reasonable assumptions and say which ones you made.\n\n`;

// The message carrying the user's answers to ONE chat's questions.
export function answersPrompt(questions, answer, mayAskAgain) {
  return `You asked:\n${questions.map(q => '- ' + q).join('\n')}\n\nMy answers:\n${answer}\n\nNow give me your updated answer to my question: complete but brief, in plain words, in the language my question is written in.`
    + (mayAskAgain
      ? ` If a missing detail would still change your answer, end with a line QUESTIONS: followed by up to 3 short questions; otherwise don't ask anything.`
      : ` Don't ask more questions: assume what you must and say so.`);
}

export function buildOpening(s, question) {
  const filled = fill(s.prompts.opening, 'question', question, 'QUESTION: ');
  const body = `${filled}\n\n${BRIEF_NOTE}` + (s.questionRounds > 0 ? `\n\n${QUESTIONS_NOTE}` : '');
  return s.chatMode === 'normal' ? `${s.tag} Do not save anything from this chat to memory.\n\n${body}` : body;
}

// "Round two." on top: short replies can repeat ("I agree, nothing to change"), and two identical round messages
// would let Resume take the old one as already sent. In words: the sent-message check compares letters only.
const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
export const roundWords = n => NUM[n] ?? String(n).split('').map(d => NUM[d]).join(' '); // 21 -> "two one"

export function buildCritique(s, opponentText, round = 1) {
  return `Round ${roundWords(round)}.\n\n` + fill(s.prompts.critique, 'opponent', opponentText, 'OTHER AI:\n');
}

export function buildSummary(s, opponentText, outcome) {
  const withOutcome = s.prompts.summary.split('{{outcome}}').join(outcomeText(outcome));
  return fill(withOutcome, 'opponent', opponentText, 'OTHER AI:\n');
}
