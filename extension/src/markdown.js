// Small, safe Markdown → HTML for AI replies. Everything is escaped first; only the tags made here
// can appear, and links only go to http(s). Covers what ChatGPT and Gemini write: headings, lists
// (nested), tables, quotes, rules, code, bold, italic, links.

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;

export function inline(src) {
  const keep = [];
  const hold = html => `\u0000${keep.push(html) - 1}\u0000`;
  let s = String(src)
    .replace(/`([^`]+)`/g, (_, c) => hold(`<code>${esc(c)}</code>`))
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => hold(link(esc(u), esc(t))))
    .replace(/https?:\/\/[^\s<>()\]]+[^\s<>()\].,;:!?'"]/g, u => hold(link(esc(u), esc(u))));
  s = esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_([^_\s][^_]*?)_(?!\w)/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[+i]);
}

const LIST = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/;
const isRow = l => /^\s*\|.*\|\s*$/.test(l);
const isSep = l => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => inline(c.trim()));

function list(lines, i) {
  // lines[i] is a list item; returns [html, nextIndex]. Deeper-indented items nest.
  const base = lines[i].match(LIST)[1].length;
  const ordered = /\d/.test(lines[i].match(LIST)[2]);
  let html = ordered ? '<ol>' : '<ul>';
  let open = false;
  while (i < lines.length) {
    const m = lines[i].match(LIST);
    if (!m) {
      if (open && /^\s{2,}\S/.test(lines[i])) { html += '<br>' + inline(lines[i].trim()); i++; continue; } // continuation
      break;
    }
    const ind = m[1].length;
    if (ind < base) break;
    if (ind > base) { const [sub, j] = list(lines, i); html += sub; i = j; continue; }
    if (open) html += '</li>';
    html += '<li>' + inline(m[3]); open = true; i++;
  }
  return [html + (open ? '</li>' : '') + (ordered ? '</ol>' : '</ul>'), i];
}

export function mdToHtml(md) {
  const lines = String(md ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let para = [];
  const flush = () => { if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; };
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (/^\s*```/.test(l)) {
      flush();
      const code = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`); i++; continue;
    }
    if (!l.trim()) { flush(); i++; continue; }
    const h = l.match(/^\s*(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) { flush(); out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); out.push('<hr>'); i++; continue; }
    if (isRow(l) && i + 1 < lines.length && isSep(lines[i + 1])) {
      flush();
      let t = `<table><thead><tr>${cells(l).map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>`;
      for (i += 2; i < lines.length && isRow(lines[i]); i++) t += `<tr>${cells(lines[i]).map(c => `<td>${c}</td>`).join('')}</tr>`;
      out.push(t + '</tbody></table>'); continue;
    }
    if (/^\s*>/.test(l)) {
      flush();
      const q = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) q.push(lines[i].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${mdToHtml(q.join('\n'))}</blockquote>`); continue;
    }
    if (LIST.test(l)) { flush(); const [html, j] = list(lines, i); out.push(html); i = j; continue; }
    para.push(l.trim()); i++;
  }
  flush();
  return out.join('\n');
}
