// Shared helpers for the site adapters (classic content script, injected before the site file).
(() => {
  const g = globalThis;
  const unwrap = u => { // Google redirect links → real target
    if (/(^|\.)google\.[a-z.]+$/.test(u.hostname) && u.pathname === '/url') { const q = u.searchParams.get('q') || u.searchParams.get('url'); if (q) try { return new URL(q); } catch { /* ignore */ } }
    return u;
  };
  g.AIF = {
    textOf(el) { return el ? el.innerText.replace(/ /g, ' ').replace(/\n{3,}/g, '\n\n').trim() : ''; },
    // A rendered reply back to Markdown, so bold, headings, lists, tables and links survive
    // (innerText flattens them). `skip`: selector for elements to leave out (e.g. source chips).
    markdownOf(root, { skip = '' } = {}) {
      if (!root) return '';
      const DROP = 'button,svg,style,script,template,.cdk-visually-hidden,.sr-only';
      const sel = skip ? `${DROP},${skip}` : DROP;
      const block = s => `\n\n${s.trim()}\n\n`;
      const wrap = (m, s) => { const x = s.trim(); return x ? `${m}${x}${m}` : s; };
      const walk = (n, depth) => {
        if (n.nodeType === 3) return n.nodeValue.replace(/\s+/g, ' ');
        if (n.nodeType !== 1 || n.matches(sel) || n.getAttribute('aria-hidden') === 'true') return '';
        const tag = n.tagName.toLowerCase();
        const kids = () => [...n.childNodes].map(c => walk(c, depth)).join('');
        if (/^h[1-6]$/.test(tag)) return block(`${'#'.repeat(+tag[1])} ${kids().trim()}`);
        switch (tag) {
          case 'p': return block(kids());
          case 'br': return '\n';
          case 'hr': return block('---');
          case 'strong': case 'b': return wrap('**', kids());
          case 'em': case 'i': return wrap('*', kids());
          case 'code': return '`' + n.textContent + '`';
          case 'pre': return block('```\n' + (n.querySelector('code') ?? n).textContent.replace(/\n$/, '') + '\n```');
          case 'a': { const href = n.getAttribute('href') || ''; const s = kids().trim(); return /^https?:/.test(href) && s ? `[${s}](${href})` : s; }
          case 'blockquote': return block(kids().trim().split('\n').map(l => '> ' + l).join('\n'));
          case 'ul': case 'ol': {
            let i = 0;
            return '\n\n' + ([...n.children].filter(c => c.tagName === 'LI').map(li => {
              const body = [...li.childNodes].map(c => walk(c, depth + 1)).join('').replace(/\n{2,}/g, '\n').trim();
              return (tag === 'ol' ? `${++i}. ` : '- ') + body;
            }).join('\n').split('\n').map(l => '   '.repeat(depth ? 1 : 0) + l).join('\n')) + '\n\n'; // no trim: keeps the indent
          }
          case 'table': {
            const rows = [];
            const collect = e => { for (const c of e.children) { if (c.tagName === 'TR') rows.push(c); else collect(c); } };
            collect(n);
            if (!rows.length) return '';
            const cells = tr => [...tr.children].map(c => walk(c, 0).replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|'));
            const head = cells(rows[0]);
            return block([`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.slice(1).map(r => `| ${cells(r).join(' | ')} |`)].join('\n'));
          }
          default: return kids();
        }
      };
      return walk(root, 0).split('\n').map(l => l.replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    },
    sourcesOf(el, ownHostRe) {
      const out = [];
      for (const a of el?.querySelectorAll('a[href]') ?? []) {
        try {
          const u = unwrap(new URL(a.href, location.href));
          if (!/^https?:$/.test(u.protocol) || u.hostname === location.hostname || (ownHostRe && ownHostRe.test(u.hostname))) continue;
          if (!out.includes(u.href)) out.push(u.href);
        } catch { /* bad URL */ }
      }
      return out;
    },
    // Paste first: execCommand('insertText') with "\n" makes Gemini submit at the first line break.
    // If the editor ignores synthetic paste (ChatGPT's ProseMirror), fall back to insertText, which it handles as paragraphs.
    // paste: false types only (ChatGPT may turn a long paste into a "pasted text" attachment, and then the
    // typing fallback would add the text a second time).
    async insertText(ed, text, { typeFallback = true, paste = true } = {}) {
      const clear = () => { ed.focus(); getSelection().selectAllChildren(ed); document.execCommand('delete'); };
      clear();
      if (!paste) { document.execCommand('insertText', false, text); return 'insertText'; }
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      await g.AIF.sleep(300);
      if (g.AIF.norm(ed.innerText).length > 0) return 'paste';
      if (!typeFallback) return 'none';
      clear();
      document.execCommand('insertText', false, text);
      return 'insertText';
    },
    norm: s => String(s ?? '').replace(/\s+/g, ' ').trim(),
    // Same letters (and digits) as our message: list markers, bullets and spacing the editor adds don't count.
    boxHolds(shown, text) {
      const k = s => String(s ?? '').toLowerCase().replace(/^\s*([-*+•]|\d+[.)])\s+/gm, '').replace(/[^\p{L}\p{N}]+/gu, '');
      return k(shown) !== '' && k(shown) === k(text);
    },
    // Empty the message box and CHECK it is empty (an earlier unsent message may still be in it).
    async clearBox(ed) {
      for (let i = 0; i < 3; i++) {
        ed.focus();
        if (i < 2) getSelection().selectAllChildren(ed);
        else { const r = document.createRange(); r.selectNodeContents(ed); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
        document.execCommand('delete');
        await g.AIF.sleep(50);
        if (!g.AIF.norm(ed.innerText)) return true;
      }
      return false;
    },
    findButton(re, root = document) {
      return [...root.querySelectorAll('button')].find(b => re.test(b.getAttribute('aria-label') || '') || re.test((b.innerText || '').trim())) ?? null;
    },
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    async waitFor(fn, ms = 3000, step = 100) { const t0 = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await g.AIF.sleep(step); } },
    // Chat pages drop old messages from the DOM (virtualisation): count by stable ids seen during the page's life.
    tracker() {
      const seen = new Set();
      return { see(keys) { for (const k of keys) if (k) seen.add(k); return seen.size; } };
    },
    // Usage-limit / captcha detection. A reply in our debate format (has a STATUS line) is never a blocker,
    // however it talks about limits; long replies are content, not error notices.
    // Site error pages ("Something went wrong"): only from alerts or a very short reply.
    // A reply is only taken as an error page when it is short, finished, and STARTS with the error words
    // (a real answer streaming "npm fails with a network error…" must not pause the debate).
    classifyBlocker({ alerts = '', reply = '', limitRe, captchaRe, errorRe = null, generating = false }) {
      const replyPart = reply.length < 400 && !/STATUS\s*:/i.test(reply) ? reply : '';
      const t = alerts + '\n' + replyPart;
      const snippet = g.AIF.norm(t).slice(0, 160);
      if (captchaRe.test(t)) return ['CAPTCHA', snippet];
      if (limitRe.test(t)) return ['LIMIT', snippet];
      if (errorRe) {
        const r = !generating && reply.length < 160 ? reply.trim() : '';
        if (errorRe.test(alerts) || (r && new RegExp(`^(?:${errorRe.source})`, 'i').test(r)))
          return ['SITE_ERROR', g.AIF.norm(alerts + ' ' + r).slice(0, 160)];
      }
      return null;
    },
    err(code, message) { const e = new Error(message); e.code = code; return e; },
    register(site) {
      g.AIF_SITE = site;
      if (!g.__aifListener && g.chrome?.runtime?.onMessage) {
        g.__aifListener = true;
        chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
          if (!msg?.aif) return false;
          Promise.resolve().then(() => g.AIF_SITE[msg.op](msg.args ?? {}))
            .then(data => reply({ ok: true, data }), e => reply({ ok: false, code: e?.code || 'NOT_FOUND', message: e?.message || String(e) }));
          return true; // async reply
        });
      }
    },
  };
})();
