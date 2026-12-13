// The Chats panel on the control page: what each chat's read-out shows, and what the main button does.
// Pure (no chrome, no DOM), so every rule is unit-tested.
import { SIDES } from './engine.js';
import { SITES } from './sites.js';

export const PROBLEM = { used: 'not a new chat any more', unread: "couldn't read, check in the window", notTemp: 'not temporary', noFile: 'no file: attach the same file here too' };
// ChatGPT with Think off refused ~125k characters; 62k was accepted, but later rounds add ~20k each (checked live 2026-12-13).
export const LONG_QUESTION = 50000;
export const LONG_HINT = "Long question, and ChatGPT's Think is off: ChatGPT will probably refuse it. Click Show next to ChatGPT, turn Think on, then Start.";
const FAILS_SHOWN = 3; // a page busy or reloading misses a read now and then: say so only after 3 in a row
const GONE = new Set(['CLOSED', 'NAVIGATED']); // the work tab is closed or left the chat site

// Merge one setup() read (or its error) into what we knew. On an error the last good values stay.
export function mergeRead(prev, result) {
  const error = result instanceof Error ? result : result?.error;
  if (!error) return { items: result.items ?? [], temporary: !!result.temporary, fresh: !!result.fresh, files: result.files ?? 0, seen: true, fails: 0, ok: true };
  const fails = (prev?.fails ?? 0) + 1;
  return {
    items: prev?.items ?? [], temporary: prev?.temporary ?? false, files: prev?.files ?? 0, seen: prev?.seen ?? false,
    fresh: GONE.has(error.code) ? false : (prev?.fresh ?? true),
    fails, ok: fails < FAILS_SHOWN,
  };
}

const ITEM = {
  Personalized: v => v,
  Think: v => `Think ${v}`,
};
export function setupText(items = []) {
  return items.map(({ name, value }) => value == null ? `${name}: ?` : (ITEM[name] ?? (v => `${name}: ${v}`))(value)).join(' · ');
}

const rowText = r => {
  if (!r?.seen) return 'Reading…';
  const n = r.files ?? 0;
  return [setupText(r.items), r.temporary ? 'Temporary' : 'Normal chat', n === 1 ? 'file attached' : n > 1 ? `${n} files attached` : ''].filter(Boolean).join(' · ');
};

export function panelView({ open, opening, reads = {}, question = '', running, wantTemporary }) {
  if (!open) {
    const text = opening ? 'Opening…' : 'Not opened yet.';
    const rows = Object.fromEntries(SIDES.map(sd => [sd, { text, problem: '' }]));
    return { button: 'open', enabled: !running && !opening, hint: '', rows };
  }
  const rows = {};
  const anyFile = SIDES.some(sd => (reads[sd]?.files ?? 0) > 0);
  for (const sd of SIDES) {
    const r = reads[sd];
    const problem = !r ? '' : !r.fresh ? PROBLEM.used : !r.ok ? PROBLEM.unread : wantTemporary && r.seen && !r.temporary ? PROBLEM.notTemp : anyFile && r.seen && !(r.files ?? 0) ? PROBLEM.noFile : '';
    rows[sd] = { text: rowText(r), problem };
  }
  const used = SIDES.find(sd => reads[sd] && !reads[sd].fresh);
  if (used) return { button: 'open', enabled: !running && !opening, hint: `${SITES[used].label} isn't a new chat any more: Open new chats`, rows };
  const thinkOff = reads.chatgpt?.items?.find(i => i.name === 'Think')?.value === 'off';
  const read = SIDES.every(sd => reads[sd]?.seen); // a failed first read is not a read
  const asked = !!question.trim();
  return { button: 'start', enabled: read && asked && !running, hint: read && !asked ? 'Type your question, then Start' : thinkOff && question.length > LONG_QUESTION ? LONG_HINT : '', rows };
}

// Stored on the debate at Start, and shown in its report.
export function setupSummary(reads) {
  return Object.fromEntries(SIDES.map(sd => [sd, rowText(reads[sd])]));
}
