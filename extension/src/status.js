// Reads the debate STATUS marker near the end of a reply (last 3 non-empty lines, bottom first).
// Tolerant of markdown decoration (*, _, `, #, >), quotes, trailing . or !, case and spacing.
// Anything else = DISPUTED (missing).
const RE = /^status\s*:\s*(agreed|disputed|open)\s*(?::\s*(.*))?$/i;
const MISSING = Object.freeze({ kind: 'DISPUTED', claims: null, missing: true });

function readLine(line) {
  const l = line.replace(/[*_`"“”#>]/g, '').replace(/\s+/g, ' ').trim().replace(/^([-+•]|\d+[.)])\s+/, '').replace(/[.!]+$/, '');
  const m = l.match(RE);
  if (!m) return null;
  const kind = m[1].toUpperCase();
  const claims = kind === 'DISPUTED' && m[2] && m[2].trim() ? m[2].trim() : null;
  return { kind, claims, missing: false };
}

// Splits a reply into its body (STATUS line removed) and the status.
export function splitStatus(text) {
  const lines = String(text ?? '').replace(/\s+$/, '').split(/\r?\n/);
  let seen = 0;
  for (let i = lines.length - 1; i >= 0 && seen < 3; i--) {
    if (!lines[i].trim()) continue;
    seen++;
    const st = readLine(lines[i]);
    if (st) {
      const rest = [...lines.slice(0, i), ...lines.slice(i + 1)];
      return { body: rest.join('\n').replace(/\n{3,}/g, '\n\n').trim(), status: st };
    }
  }
  return { body: lines.join('\n').trim(), status: { ...MISSING } };
}

export const parseStatus = text => splitStatus(text).status;

// Clarifying questions at the end of a first answer: a line "QUESTIONS:" (any decoration), then up to 3 items.
const Q_RE = /^questions\s*:\s*(.*)$/i;
const clean = l => l.replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();
export function splitQuestions(text) {
  const lines = String(text ?? '').replace(/\s+$/, '').split(/\r?\n/);
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 12); i--) {
    const m = clean(lines[i]).match(Q_RE);
    if (!m) continue;
    const items = [m[1], ...lines.slice(i + 1)].map(l => clean(l).replace(/^([-•]|\d+[.)])\s*/, '').trim())
      .filter(l => l && !/^(none|nessuna|no)\.?$/i.test(l));
    return { body: lines.slice(0, i).join('\n').trim(), questions: items.slice(0, 3) };
  }
  return { body: lines.join('\n').trim(), questions: [] };
}
