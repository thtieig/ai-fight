// Reports of a debate: Markdown and a standalone, formatted HTML page. The final answer comes first.
import { outcomeText } from './prompts.js';
import { mdToHtml } from './markdown.js';
import { splitStatus } from './status.js';

const LABEL = { chatgpt: 'ChatGPT', gemini: 'Gemini' };
const SIDES = ['chatgpt', 'gemini'];
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function statusLine(state) {
  if (state.outcome) return outcomeText(state.outcome);
  return { running: 'running', paused: 'paused', stopped: 'aborted', done: 'done' }[state.status] ?? state.status;
}

const roundTitle = i => (i === 0 ? 'Opening' : `Round ${i}`);
const dateOf = state => (state.createdAt ? new Date(state.createdAt) : new Date());
const day = d => d.toISOString().slice(0, 10);

function statusTag(m, i) {
  if (!m || i === 0) return '';
  const st = m.status ?? splitStatus(m.text).status;
  if (st.missing) return 'no STATUS line';
  return st.kind === 'DISPUTED' && st.claims ? `DISPUTED: ${st.claims}` : st.kind;
}

export function metaLine(state) {
  const parts = [statusLine(state)];
  if (state.summary?.text) parts.push(`final answer by ${LABEL[state.summary.side] ?? state.summary.side}`);
  parts.push(dateOf(state).toLocaleString());
  return parts.join(' · ');
}

// Question rounds as plain data: per round, per chat that asked: questions, the user's answer, the updated answer.
function clarifyParts(state) {
  const asks = state.clarify?.asks ?? [];
  if (!asks.length || !('replies' in asks[0])) return null;
  return asks.map((a, k) => ({
    title: asks.length > 1 ? `Their questions (${k + 1})` : 'Their questions',
    sides: SIDES.filter(sd => a.questions?.[sd]?.length).map(sd => ({
      sd, who: LABEL[sd], qs: a.questions[sd],
      answer: a.answers == null ? '(not answered yet)' : a.answers[sd] || '(skipped: told to assume)',
      reply: a.replies?.[sd] ?? null,
    })),
  }));
}

function mdQuestions(out, cl) {
  for (const k of cl ?? []) {
    out.push(`### ${k.title}`, '');
    for (const x of k.sides) {
      out.push(`#### ${x.who} asked`, '', ...x.qs.map(q => '- ' + q), '', `**Your answer:** ${x.answer}`, '');
      if (x.reply) out.push(`**${x.who}'s updated answer:**`, '', splitStatus(x.reply.text).body, '');
    }
  }
}

// How each chat was set up when the debate started (read from the pages by the Chats panel, 0.6.0).
export function setupLine(state) {
  const st = state.setup;
  return st ? `ChatGPT: ${st.chatgpt}; Gemini: ${st.gemini}` : '';
}

export function toMarkdown(state) {
  const out = ['# AI Fight report', '', '**Question:**', '', ...String(state.question).split('\n').map(l => '> ' + l), '',
    `**Result:** ${metaLine(state)}`, ''];
  if (state.setup) out.push(`**Chats:** ${setupLine(state)}`, '');
  out.push('## Final answer', '', state.summary?.text ?? '_(no final answer yet)_', '');
  out.push('## How they got there', '');
  const cl = clarifyParts(state);
  (state.rounds ?? []).forEach((r, i) => {
    if (i === 1) mdQuestions(out, cl);
    out.push(`### ${roundTitle(i)}`, '');
    for (const sd of SIDES) {
      const m = r?.[sd];
      const tag = statusTag(m, i);
      out.push(`#### ${LABEL[sd]}${tag ? ` — ${tag}` : ''}`, '');
      if (!m) { out.push('(no reply)', ''); continue; }
      out.push(splitStatus(m.text).body, '');
      if (m.sources?.length) out.push('Sources:', ...m.sources.map(u => '- ' + u), '');
    }
  });
  if ((state.rounds ?? []).length === 1) mdQuestions(out, cl); // ended during the question rounds
  for (const e of state.earlierSummaries ?? []) out.push(`### Earlier final answer (${outcomeText(e.outcome ?? {})})`, '', e.text, '');
  return out.join('\n');
}

const CSS = `
:root{--ink:#1d2329;--muted:#5e6873;--line:#dde3ea;--soft:#f5f7fa;--gpt:#0f9d76;--gem:#3b6cf6;--accent:#6d4aff}
*{box-sizing:border-box}body{font:16px/1.6 system-ui,"Segoe UI",Roboto,sans-serif;color:var(--ink);max-width:860px;margin:0 auto;padding:32px 24px 80px;background:#fff}
h1{font-size:26px;margin:0 0 4px}.meta{color:var(--muted);font-size:14px;margin-bottom:20px}
.q{background:var(--soft);border-left:4px solid var(--accent);padding:12px 16px;border-radius:8px;white-space:pre-wrap;margin:0 0 24px}
.answer{border:1px solid var(--line);border-radius:12px;padding:8px 24px;box-shadow:0 1px 3px rgba(0,0,0,.05)}
h2{font-size:20px;margin:32px 0 12px}h3{font-size:17px}table{border-collapse:collapse;width:100%;margin:12px 0;font-size:15px}
th,td{border:1px solid var(--line);padding:6px 10px;text-align:left;vertical-align:top}th{background:var(--soft)}
blockquote{border-left:3px solid var(--line);margin:8px 0;padding:0 12px;color:var(--muted)}code{background:var(--soft);padding:1px 5px;border-radius:4px;font-size:.92em}
pre{background:var(--soft);padding:12px;border-radius:8px;overflow:auto}a{color:#0b63ce}
details{border:1px solid var(--line);border-radius:10px;margin:10px 0;padding:0 16px}summary{cursor:pointer;padding:10px 0;font-weight:600}
.reply{border-left:4px solid var(--line);padding:2px 16px;margin:12px 0}.reply.chatgpt{border-color:var(--gpt)}.reply.gemini{border-color:var(--gem)}
.who{font-weight:700}.tag{font-size:12px;color:var(--muted);margin-left:8px}.src{font-size:13px;color:var(--muted)}
@media print{details{border:none}details>summary{display:none}details:not([open])>*{display:revert}}
`;

export function toHtmlReport(state) {
  const cl = clarifyParts(state);
  const clHtml = (cl ?? []).map(k => `<details open><summary>${esc(k.title)}</summary>${k.sides.map(x =>
    `<div class="reply ${x.sd}"><p class="who">${x.who} asked</p><ol>${x.qs.map(q => `<li>${esc(q)}</li>`).join('')}</ol>`
    + `<p><b>Your answer:</b> ${esc(x.answer)}</p>${x.reply ? `<p class="who">Updated answer</p>${mdToHtml(splitStatus(x.reply.text).body)}` : ''}</div>`).join('')}</details>`).join('');
  const rounds = (state.rounds ?? []).map((r, i) => {
    const replies = SIDES.map(sd => {
      const m = r?.[sd];
      const tag = statusTag(m, i);
      const body = m ? mdToHtml(splitStatus(m.text).body) : '<p>(no reply)</p>';
      const src = m?.sources?.length ? `<p class="src">Sources: ${m.sources.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u)}</a>`).join(' · ')}</p>` : '';
      return `<div class="reply ${sd}"><p class="who">${LABEL[sd]}${tag ? `<span class="tag">${esc(tag)}</span>` : ''}</p>${body}${src}</div>`;
    }).join('');
    return (i === 1 ? clHtml : '') + `<details><summary>${roundTitle(i)}</summary>${replies}</details>`;
  }).join('\n') + ((state.rounds ?? []).length === 1 ? clHtml : '');
  const earlier = (state.earlierSummaries ?? []).map(e =>
    `<details><summary>Earlier final answer (${esc(outcomeText(e.outcome ?? {}))})</summary>${mdToHtml(e.text)}</details>`).join('');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AI Fight — ${esc(String(state.question).slice(0, 80))}</title><style>${CSS}</style></head>
<body>
<h1>AI Fight report</h1>
<p class="meta">${esc(metaLine(state))}</p>
${state.setup ? `<p class="meta">Chats: ${esc(setupLine(state))}</p>\n` : ''}<div class="q" dir="auto">${esc(state.question)}</div>
<h2>Final answer</h2>
<div class="answer" dir="auto">${state.summary?.text ? mdToHtml(state.summary.text) : '<p>(no final answer yet)</p>'}</div>
<h2>How they got there</h2>
${rounds}
${earlier}
</body></html>`;
}

export function reportFileName(state, ext) {
  const slug = String(state.question).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').slice(0, 6).join('-') || 'debate';
  return `ai-fight-${day(dateOf(state))}-${slug}.${ext}`;
}
