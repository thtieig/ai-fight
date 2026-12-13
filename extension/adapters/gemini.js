// Gemini adapter. Everything page-specific for gemini.google.com lives here.
(() => {
  // ---- SELECTORS (checked live 2026-12-10; update here when Gemini changes) ----
  const S = {
    input: 'rich-textarea .ql-editor',
    turn: '.conversation-container[id]',
    userMsg: 'user-query', userText: '.query-text', srOnly: '.cdk-visually-hidden',
    reply: 'model-response', replyText: 'message-content',
    send: /^send message$/i, stop: /^stop response$/i,
    tempOn: /^turn on temporary chat$/i, tempOff: /^turn off temporary chat$/i, tempBadge: /^temporary chat$/i,
    finished: /^copy$/i,
    account: /^google account/i,
    banners: 'chat-app-banners',
    chip: 'source-inline-chip, sources-carousel-inline',
    sidebarCurrent: 'conversations-list [aria-current="page"], conversations-list .selected, conversations-list [aria-selected="true"], [data-test-id="conversation"] a[aria-current="page"]',
    attached: 'uploader-file-preview', // a waiting file's chip in the message box (live 2026-12-13)
    mainMenu: /^main menu$/i, // narrow windows (900 px work windows): the chat list is in a drawer behind this (live 2026-12-11)
    moreOptions: /^more options for /i, renameItem: /^rename$/i,
    convRow: '[data-test-id="conversation"]', rowMenuBtn: '[data-test-id="actions-menu-button"] button',
    menuItem: '[role="menuitem"], .mat-mdc-menu-item', renameBtn: '[data-test-id="rename-button"]',
    modeBtn: '[data-test-id="bard-mode-menu-button"]', modeLabel: /currently (.+)$/i, // checked live 2026-12-11
    // The button says "<model> <thinking level>" ("Hydrogen Medium"), except at the lowest level, where Gemini
    // shows its own name in front instead ("Gemini Hydrogen"). Checked live 2026-12-11.
    brand: /^gemini$/i, lowestLevel: 'Low',
    dialogInput: 'mat-dialog-container input, [role="dialog"] input', dialogButtons: 'mat-dialog-container button, [role="dialog"] button',
  };
  const LIMIT_RE = /(reached|hit) (your|the) .{0,40}limit|limit (reached|resets)/i;
  const CAPTCHA_RE = /unusual traffic|not a robot|captcha/i;
  const ERROR_RE = /something went wrong|an error occurred|network error|couldn't (complete|generate)/i;
  // ------------------------------------------------------------------------------

  const { textOf, sourcesOf, insertText, findButton, sleep, waitFor, err, norm } = AIF;
  const all = sel => [...document.querySelectorAll(sel)];
  const loggedIn = () => !![...document.querySelectorAll('a,button')].find(e => S.account.test(e.getAttribute('aria-label') || ''));
  // all blocks of the message (paragraphs AND rendered lists), minus the screen-reader "You said" label
  const userText = q => {
    const qt = q.querySelector(S.userText);
    if (!qt) return textOf(q);
    return [...qt.children].filter(c => !c.matches(S.srOnly)).map(c => c.innerText).join('\n').trim();
  };
  // Read as Markdown (keeps bold, headings, lists, tables), leaving out source chips ("Reddit"), which would
  // otherwise show up as stray lines and push STATUS off the end. Plain text is the fallback.
  const replyText = lr => {
    const mc = lr.querySelector(S.replyText) || lr;
    const md = AIF.markdownOf(mc, { skip: S.chip });
    if (md) return md;
    const chips = new Set([...mc.querySelectorAll(S.chip)].map(e => e.innerText.trim()).filter(Boolean));
    return textOf(mc).split('\n').filter(l => !chips.has(l.trim())).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  };
  const seenUsers = AIF.tracker(), seenReplies = AIF.tracker();
  const isTemporary = () => !!findButton(S.tempOff) ||
    [...document.querySelectorAll('chat-window *')].some(e => e.childElementCount === 0 && S.tempBadge.test(e.textContent.trim()));

  function blocker(lastReply) {
    const alerts = document.querySelector(S.banners)?.innerText || '';
    const hit = AIF.classifyBlocker({ alerts, reply: lastReply ? replyText(lastReply) : '', limitRe: LIMIT_RE, captchaRe: CAPTCHA_RE, errorRe: ERROR_RE, generating: !!findButton(S.stop) });
    if (hit?.[0] === 'CAPTCHA') return ['CAPTCHA', 'Gemini is asking for a captcha. Solve it in the Gemini window.'];
    if (hit?.[0] === 'SITE_ERROR') return ['SITE_ERROR', 'Gemini shows an error: ' + hit[1]];
    if (hit?.[0] === 'LIMIT') return ['LIMIT', 'Gemini usage limit: ' + hit[1]];
    if (!loggedIn()) return ['LOGGED_OUT', 'Gemini: not logged in.'];
    return null;
  }

  function state() {
    const users = all(S.userMsg), replies = all(S.reply);
    const lr = replies[replies.length - 1] ?? null;
    const b = blocker(lr);
    const turns = all(S.turn);
    const userCount = seenUsers.see(turns.filter(t => t.querySelector(S.userMsg)).map(t => t.id));
    const replyCount = seenReplies.see(turns.filter(t => t.querySelector(S.reply)).map(t => t.id));
    return {
      url: location.href, visible: document.visibilityState === 'visible',
      loggedIn: loggedIn(), inputFound: !!document.querySelector(S.input),
      blocker: b ? b[0] : null, blockerText: b ? b[1] : '',
      generating: !!findButton(S.stop),
      userCount, replyCount, // counted by turn id, in case old turns leave the DOM
      lastUserText: users.length ? userText(users[users.length - 1]) : '',
      lastReplyText: lr ? replyText(lr) : '',
      finishedControls: !!(lr && findButton(S.finished, lr)),
      sources: lr ? sourcesOf(lr, /(^|\.)(google|gstatic|googleusercontent)\.[a-z.]+$/) : [],
      temporary: isTemporary(), title: document.title,
    };
  }

  async function send({ text }) {
    const ed = document.querySelector(S.input);
    if (!ed) throw err('NOT_FOUND', 'Gemini: message box not found.');
    if (!(await AIF.clearBox(ed))) throw err('INPUT_MISMATCH', 'Gemini: the message box still holds other text and could not be cleared. Empty it by hand, then Resume. Nothing was sent.');
    // no typing fallback here: typed newlines make Gemini submit at the first line break
    if ((await insertText(ed, text, { typeFallback: false })) === 'none') throw err('INPUT_MISMATCH', 'Gemini rejected the pasted text.');
    const landed = await waitFor(() => norm(ed.innerText).length >= norm(text).length * 0.9, 3000);
    if (!landed) throw err('INPUT_MISMATCH', 'Gemini: text did not fit in the message box.');
    if (!AIF.boxHolds(ed.innerText, text) && norm(ed.innerText).length > norm(text).length * 1.05 + 10) { // more than our message
      await AIF.clearBox(ed);
      throw err('INPUT_MISMATCH', 'Gemini: the message box held more than our message, so it was not sent. Resume to try again.');
    }
    const btn = await waitFor(() => { const b = findButton(S.send); return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' ? b : null; }, 10000); // 10 s: a big hand-attached file may still be uploading
    if (!btn) throw err('NOT_FOUND', 'Gemini: send button not found.');
    btn.click();
    return { ok: true };
  }

  async function prepareChat({ temporary }) {
    if (temporary && !isTemporary()) {
      const b = await waitFor(() => findButton(S.tempOn), 5000);
      if (b) { b.click(); await waitFor(isTemporary, 3000); }
    }
    return { temporary: isTemporary() };
  }

  // In a narrow window the chat list is rendered only while the main-menu drawer is open: open it, rename, close it.
  async function tagChat({ tag }) {
    let cur = document.querySelector(S.sidebarCurrent);
    const menu = cur ? null : findButton(S.mainMenu);
    if (!menu) return renameIn(cur, tag);
    menu.click();
    try {
      cur = await waitFor(() => document.querySelector(S.sidebarCurrent), 3000);
      return await renameIn(cur, tag);
    } finally { findButton(S.mainMenu)?.click(); }
  }

  async function renameIn(cur, tag) {
    if (!cur) return { ok: false, title: '' };
    const title = norm(cur.innerText);
    if (title.startsWith(tag)) return { ok: true, title };
    const row = cur.closest(S.convRow) || cur.parentElement;
    const more = row?.querySelector(S.rowMenuBtn) || findButton(S.moreOptions, row || document);
    if (!more) return { ok: false, title };
    more.click();
    const item = await waitFor(() => all(S.menuItem).find(e => e.matches(S.renameBtn) || S.renameItem.test(norm(e.innerText))), 3000);
    if (!item) return { ok: false, title };
    item.click();
    const input = await waitFor(() => document.querySelector(S.dialogInput), 3000);
    if (!input) return { ok: false, title };
    const newTitle = `${tag} ${title}`;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, newTitle);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(200);
    const ok = all(S.dialogButtons).find(b => S.renameItem.test(norm(b.innerText)));
    if (!ok) return { ok: false, title };
    ok.click();
    await sleep(800);
    return { ok: true, title: newTitle };
  }

  // Read-only: how this chat is set up (shown on the control page before the debate). Never changes anything.
  function setup() {
    const b = document.querySelector(S.modeBtn); // a wrapper: the label is on the button inside it
    const label = b?.getAttribute('aria-label') || b?.querySelector('[aria-label]')?.getAttribute('aria-label') || '';
    const m = label.match(S.modeLabel);
    const value = b ? (m ? norm(m[1]) : norm(b.innerText)) || null : null;
    const words = (value ?? '').split(' ');
    let items = [{ name: 'Mode', value }];
    if (m && words.length === 2) items = S.brand.test(words[0])
      ? [{ name: 'Mode', value: words[1] }, { name: 'Thinking', value: S.lowestLevel }]
      : [{ name: 'Mode', value: words[0] }, { name: 'Thinking', value: words[1] }];
    return { items, temporary: isTemporary(), fresh: !document.querySelector(S.userMsg), files: document.querySelectorAll(S.attached).length };
  }

  AIF.register({ state, send, prepareChat, tagChat, setup });
})();
