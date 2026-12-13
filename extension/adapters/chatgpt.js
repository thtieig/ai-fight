// ChatGPT adapter. Everything page-specific for chatgpt.com lives here.
(() => {
  // ---- SELECTORS (checked live 2026-12-10; update here when ChatGPT changes) ----
  const S = {
    input: 'div.ProseMirror[contenteditable="true"]',
    turn: '[data-turn-key]', turnKey: 'data-turn-key',
    userMsg: '[data-user-message-bubble="true"]',
    reply: '[data-chatgpt-assistant-response]',
    replyText: '[data-markdown-text-style="assistant-message"]',
    send: /^(send|submit)( prompt| message)?$/i, stop: /^stop( streaming| generating)?$/i,
    tempOff: /^turn off temporary chat$/i,
    finished: /^copy$/i,
    profile: /^open profile menu$/i, loginBtn: /^(log in|sign up)$/i,
    chatActions: /^chat actions$/i, renameItem: /^rename\b/i,
    showMore: /^show more$/i,
    attached: /^remove\s.+\.\w{1,8}$/i, // only names with an extension: other removable chips (e.g. 'Remove Search') are not files, // a waiting file is a button 'Remove <name>' inside the composer form (live 2026-12-13)
    personal: /^(un)?personali[sz]ed$/i, think: /^think$/i, // checked live 2026-12-11 (temporary chat)
  };
  const LIMIT_RE = /(reached|hit) (your|the) .{0,40}limit|limit (reached|resets)/i;
  const TOO_LONG_RE = /message you submitted was too long|message (is )?too long/i; // checked live 2026-12-13 (Think off)
  const CAPTCHA_RE = /unusual activity|verify you are human|not a robot|captcha/i;
  const ERROR_RE = /something went wrong|an error occurred|network error|error in (the )?message stream|there was an error generating/i;
  // ------------------------------------------------------------------------------

  const { textOf, sourcesOf, insertText, findButton, sleep, waitFor, err, norm } = AIF;
  const all = sel => [...document.querySelectorAll(sel)];
  const loggedIn = () => !!findButton(S.profile) && !findButton(S.loginBtn);
  const isTemporary = () => /[?&]temporary-chat=true/.test(location.search) || !!findButton(S.tempOff);
  const seenUsers = AIF.tracker(), seenReplies = AIF.tracker();
  const after = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  function blocker(lastReply) {
    const alerts = all('[role="alert"]').map(e => e.innerText).join('\n');
    if (TOO_LONG_RE.test(alerts)) return ['TOO_LONG', 'ChatGPT: question too long.'];
    const hit = AIF.classifyBlocker({ alerts, reply: lastReply ? textOf(lastReply) : '', limitRe: LIMIT_RE, captchaRe: CAPTCHA_RE, errorRe: ERROR_RE, generating: !!findButton(S.stop) });
    if (hit?.[0] === 'CAPTCHA') return ['CAPTCHA', 'ChatGPT wants a human check. Complete it in the ChatGPT window.'];
    if (hit?.[0] === 'SITE_ERROR') return ['SITE_ERROR', 'ChatGPT shows an error: ' + hit[1]];
    if (hit?.[0] === 'LIMIT') return ['LIMIT', 'ChatGPT usage limit: ' + hit[1]];
    if (!loggedIn()) return ['LOGGED_OUT', 'ChatGPT: not logged in.'];
    return null;
  }

  // ChatGPT shows only the first 10,240 characters of a long message until "Show more" is clicked
  // (checked live 2026-12-11): expand the last one, or our long round messages look "not ours".
  async function expandLastUser() {
    const turn = all(S.turn).filter(t => t.querySelector(S.userMsg)).pop();
    const more = turn && findButton(S.showMore, turn);
    if (!more) return;
    more.click();
    await waitFor(() => !findButton(S.showMore, turn), 2000);
  }

  async function state() {
    await expandLastUser();
    const users = all(S.userMsg), replies = all(S.reply);
    const lr = replies[replies.length - 1] ?? null;
    const b = blocker(lr);
    const turns = all(S.turn);
    const userCount = seenUsers.see(turns.filter(t => t.querySelector(S.userMsg)).map(t => t.getAttribute(S.turnKey)));
    const replyCount = seenReplies.see(turns.filter(t => t.querySelector(S.reply)).map(t => t.getAttribute(S.turnKey)));
    const copyAfter = lr && [...document.querySelectorAll('main button')].some(x => S.finished.test(x.getAttribute('aria-label') || '') && after(lr, x));
    return {
      url: location.href, visible: document.visibilityState === 'visible',
      loggedIn: loggedIn(), inputFound: !!getInput(),
      blocker: b ? b[0] : null, blockerText: b ? b[1] : '',
      generating: !!findButton(S.stop),
      userCount, replyCount, // counted by turn id: old turns leave the DOM
      lastUserText: users.length ? textOf(users[users.length - 1]).replace(/\n?Show (more|less)$/, '') : '',
      lastReplyText: lr ? (AIF.markdownOf(lr.querySelector(S.replyText) || lr) || textOf(lr)) : '', // Markdown keeps formatting
      finishedControls: !!copyAfter,
      sources: lr ? sourcesOf(lr, /(^|\.)(chatgpt\.com|openai\.com|oaiusercontent\.com)$/) : [],
      temporary: isTemporary(), title: document.title,
    };
  }

  // The message box: ChatGPT's composer by id first, then a ProseMirror editor inside a form (not e.g. a canvas).
  const getInput = () => document.querySelector('#prompt-textarea[contenteditable="true"]')
    || document.querySelector('form div.ProseMirror[contenteditable="true"]') || document.querySelector(S.input);

  // Fill the box in one step. Typing (execCommand insertText) makes ChatGPT's editor slow down sharply with
  // the number of lines: measured live 2026-12-13, 800 lines took 76 s and a 3,516-line question about 10 min
  // (clearing by select-all + delete is just as slow). Setting the paragraphs at once takes milliseconds and the
  // editor picks them up: a 90,000-character, 3,517-line message was sent exactly.
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const fillBox = (ed, text) => {
    ed.focus();
    ed.innerHTML = text ? text.split(/\r?\n/).map(l => (l ? `<p>${esc(l)}</p>` : '<p><br></p>')).join('') : '<p><br></p>';
  };
  const emptyBox = async ed => { fillBox(ed, ''); return !!(await waitFor(() => !norm(ed.innerText), 1000)); };
  const TYPE_MAX_LINES = 200; // typing is still fine for short messages: the fallback if the page ignores the one-step fill
  let sendSeq = 0; // a send that wakes up after a newer one started must leave the box to the newer one

  // deadline (ms since 1970): the driver's timeout. After it, never click Send: the driver has given up, and a late
  // send would land in a paused debate (seen 2026-12-13: sent 10 min after Go).
  async function send({ text, deadline = null }) {
    const seq = ++sendSeq;
    // never type while the previous reply is still being written (the send button is a Stop button then)
    if (findButton(S.stop) && !(await waitFor(() => !findButton(S.stop), 10000)))
      throw err('NOT_FOUND', 'ChatGPT: still writing the previous reply; nothing was sent.');
    let ed = getInput();
    if (!ed) throw err('NOT_FOUND', 'ChatGPT: message box not found.');
    // An earlier, unsent message may still be in the box: it must be really empty before filling it.
    if (!(await emptyBox(ed))) throw err('INPUT_MISMATCH', 'ChatGPT: the message box still holds other text and could not be cleared. Empty it by hand, then Resume. Nothing was sent.');
    fillBox(ed, text);
    if (!ed.isConnected || getInput() !== ed) { // the page swapped its editor: fill the live one
      ed = getInput();
      if (!ed) throw err('NOT_FOUND', 'ChatGPT: message box not found.');
      fillBox(ed, text);
    }
    // the send button, looked for only in the message box's own form (never another form's Submit)
    const form = ed.closest('form') || ed.parentElement?.parentElement?.parentElement;
    const findSend = () => {
      const b = form?.querySelector('button[data-testid="send-button"], button#composer-submit-button') || (form && findButton(S.send, form));
      return b && !b.disabled && !S.stop.test(b.getAttribute('aria-label') || '') ? b : null;
    };
    // Send only if the box holds exactly our message (not more, not less).
    const holds = () => AIF.boxHolds(ed.innerText, text);
    const short = text.split('\n').length <= TYPE_MAX_LINES;
    let btn = (await waitFor(holds, 3000)) && (await waitFor(findSend, short ? 3000 : 10000));
    // The page didn't take the one-step fill (box differs, or Send stays disabled): type a short message instead.
    if (!btn && short && (await emptyBox(ed))) {
      await insertText(ed, text, { paste: false }); // typing only: a synthetic paste can become an attachment
      btn = (await waitFor(holds, 3000)) && (await waitFor(findSend, 10000));
    }
    if (!holds()) {
      const shown = norm(ed.innerText).length;
      await emptyBox(ed);
      throw err('INPUT_MISMATCH', `ChatGPT: the message box didn't hold exactly our message (${shown} vs ${norm(text).length} chars), so it was not sent. Resume to try again.`);
    }
    if (deadline != null && Date.now() > deadline) {
      if (seq === sendSeq) await emptyBox(ed);
      throw err('TIMEOUT', 'ChatGPT: the time ran out before the message could be sent; nothing was sent.');
    }
    if (btn) { btn.click(); return { ok: true, via: 'button' }; }
    // Fallback: Enter in the editor submits too. If the box empties, it was sent (the driver checks it arrived).
    ed.focus();
    ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    if (await waitFor(() => !norm(ed.innerText), 5000)) return { ok: true, via: 'enter' };
    // Not sent: say what the page shows, so the cause can be fixed (labels and sizes only, no message text).
    const seen = [...(form ?? document).querySelectorAll('button')].map(b =>
      `${b.getAttribute('aria-label') || b.getAttribute('data-testid') || norm(b.innerText).slice(0, 20) || '?'}${b.disabled ? ' (disabled)' : ''}`).slice(0, 8);
    const facts = [`message ${text.length} chars`, `box ${norm(ed.innerText).length} chars`, `editors ${document.querySelectorAll('[contenteditable="true"]').length}`,
      `box id ${ed.id || 'none'}`, `form ${form ? 'yes' : 'no'}`, findButton(S.stop) ? 'Stop showing' : 'no Stop', document.visibilityState];
    throw err('NOT_FOUND', `ChatGPT: send button not found; nothing was sent. Buttons: ${seen.join(', ') || 'none'}. (${facts.join(', ')})`);
  }


  // The temporary flag comes from the URL the driver navigated to; here we only verify it.
  async function prepareChat() {
    await waitFor(() => getInput(), 5000);
    return { temporary: isTemporary() };
  }

  async function tagChat({ tag }) {
    const id = (location.pathname.match(/\/c\/([\w-]+)/) || [])[1];
    if (!id) return { ok: false, title: '' };
    const link = document.querySelector(`nav a[href$="/c/${id}"]`);
    if (!link) return { ok: false, title: '' };
    const title = norm(link.innerText);
    if (title.startsWith(tag)) return { ok: true, title };
    // nearest ancestor that holds this chat's row only (one row link) and its "Chat actions" button
    let host = link; let actions = null;
    for (let i = 0; i < 8 && host && !actions; i++, host = host.parentElement) {
      if (host.querySelectorAll('a[href*="/c/"]').length > 1) break;
      actions = findButton(S.chatActions, host);
    }
    if (!actions) return { ok: false, title };
    actions.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); actions.click();
    const item = await waitFor(() => all('[role="menuitem"]').find(e => S.renameItem.test(norm(e.innerText))), 3000);
    if (!item) return { ok: false, title };
    item.click();
    const input = await waitFor(() => document.querySelector('nav input[type="text"], nav input:not([type])'), 3000);
    if (!input) return { ok: false, title };
    const newTitle = `${tag} ${title}`;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, newTitle);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
    await sleep(800);
    return { ok: true, title: newTitle };
  }

  // Read-only: how this chat is set up (shown on the control page before the debate). Never changes anything.
  function setup() {
    const temporary = isTemporary();
    const items = [];
    if (temporary) {
      const p = findButton(S.personal);
      items.push({ name: 'Personalized', value: p ? norm(p.innerText || p.getAttribute('aria-label')).replace(/^(un)?personali[sz]ed$/i, m => m[0].toUpperCase() + m.slice(1).toLowerCase()) : null });
    }
    const t = findButton(S.think);
    const pressed = t?.getAttribute('aria-pressed');
    items.push({ name: 'Think', value: pressed === 'true' ? 'on' : pressed === 'false' ? 'off' : null });
    const files = all('form button[aria-label]').filter(b => S.attached.test(b.getAttribute('aria-label'))).length;
    return { items, temporary, fresh: !document.querySelector(S.userMsg), files };
  }

  AIF.register({ state, send, prepareChat, tagChat, setup });
})();
