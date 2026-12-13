// Drives one site through its content adapter by short polling.
// Guards: never reads a stale reply, never double-sends on resume, notices interference.
import { AifError } from './engine.js';
import { SITES } from './sites.js';

// Compare letters only (the sites re-render our text: list markers, bullets, spacing change), and the WHOLE text:
// consecutive critique prompts share hundreds of letters of fixed instructions at both ends.
const letters = s => String(s ?? '').toLowerCase().replace(/[^\p{L}]+/gu, '');
export const sameMessage = (a, b) => {
  const x = letters(a);
  return x !== '' && x === letters(b);
};
const NO_FINISH_MS = 60000; // reply unchanged this long, not generating, but no "finished" button: accept, warn

export function createSide({ name, transport, onWarning = () => {}, cancelled = () => false, timeoutMs = 600000, pollMs = 2000, stableMs = 3000,
  sleep = ms => new Promise(r => setTimeout(r, ms)), now = () => Date.now() }) {
  const label = SITES[name].label;
  const fail = (code, msg) => new AifError(code, msg, name);
  const checkBlocker = st => {
    if (st.blocker) throw fail(st.blocker, st.blockerText || `${label}: ${st.blocker}`);
  };
  const state = async () => { const st = await transport.call('state'); checkBlocker(st); return st; };

  return {
    name,

    async preflight() {
      if (await transport.windowMinimised()) throw fail('MINIMISED', `${label} window is minimised. Restore it (cover it instead).`);
      // freshly opened windows may still be loading: wait up to 20 s for a usable page
      const t0 = now();
      let st;
      for (;;) {
        try { st = await transport.call('state'); } catch (e) { if (e instanceof AifError && e.code !== 'NO_TAB') throw e; st = null; }
        if (st?.blocker === 'TOO_LONG') st = { ...st, blocker: null }; // the old chat's refusal: Open new chats replaces that chat
        if (st?.blocker && st.blocker !== 'LOGGED_OUT') checkBlocker(st); // LIMIT / CAPTCHA: fail now
        if (st && !st.blocker && st.loggedIn && st.inputFound) return;
        if (now() - t0 > 20000) break;
        await sleep(1000);
      }
      if (!st) throw fail('NOT_FOUND', `${label}: page not reachable.`);
      if (!st.loggedIn) throw fail('LOGGED_OUT', `Log in to ${label} in its window.`);
      if (!st.inputFound) throw fail('NOT_FOUND', `${label}: message box not found (page changed?).`);
    },

    async newChat({ temporary }) {
      await transport.navigate(SITES[name].newChatUrl(temporary));
      const t0 = now();
      for (;;) {
        try { const st = await transport.call('state'); if (st.inputFound) break; } catch { /* page still loading */ }
        if (now() - t0 > 30000) throw fail('NOT_FOUND', `${label}: page did not load a chat.`);
        await sleep(1000);
      }
      const res = await transport.call('prepareChat', { temporary });
      if (temporary && !res.temporary) throw fail('NO_TEMPORARY', `${label}: could not switch to a temporary chat.`);
    },

    // previous: the last prompt WE sent to this chat (null before the opening). Before sending, the chat must
    // still end with it (or be empty), so a round never lands in someone's own chat or a reset one.
    // The timeout covers the whole step: sending, then the reply (the control page's timer shows the same).
    async ask(prompt, { resume = false, previous = null, temporary = false } = {}) {
      if (cancelled()) throw fail('ABORTED', `${label}: aborted.`);
      let start = now();
      const timedOut = `${label}: no complete reply within ${Math.round(timeoutMs / 60000)} min.`;
      let st = await state();
      if (resume && temporary && !st.temporary)
        throw fail('NAVIGATED', `${label}: this is not the temporary debate chat any more (reloaded or closed?). Abort, or start again.`);
      // the opening goes only into a temporary chat when one is expected (a window reopened or logged in again
      // after Start lands on a normal chat)
      if (!resume && previous == null && temporary && !st.temporary)
        throw fail('NAVIGATED', `${label}: this chat is not temporary any more. Nothing was sent. Abort, then Open new chats.`);
      let target;
      if (resume && sameMessage(st.lastUserText, prompt)) {
        target = st.userCount;
      } else {
        const ours = previous == null ? !st.lastUserText : sameMessage(st.lastUserText, previous);
        if (!ours) throw fail('NAVIGATED', `${label}: the window no longer shows the debate chat. Nothing was sent.`);
        const before = st.userCount;
        const left = timeoutMs - (now() - start);
        if (left <= 0) throw fail('TIMEOUT', timedOut);
        await transport.call('send', { text: prompt }, { timeoutMs: left, timeoutMessage: timedOut });
        const t0 = now();
        for (;;) {
          st = await state();
          if (st.userCount >= before + 1) break;
          if (now() - t0 > 15000) throw fail('INPUT_MISMATCH', `${label}: the message did not appear in the chat.`);
          await sleep(1000);
        }
        if (st.userCount !== before + 1 || !sameMessage(st.lastUserText, prompt))
          throw fail('INPUT_MISMATCH', `${label}: the last message in the chat is not ours (it shows ${String(st.lastUserText ?? '').length} chars, we sent ${prompt.length}).`);
        target = before + 1;
      }

      let lastText = null, lastChange = now(), hiddenWarned = false, hiddenSince = null;
      for (;;) {
        if (cancelled()) throw fail('ABORTED', `${label}: aborted.`);
        if (st.userCount < target) throw fail('NAVIGATED', `${label}: the chat changed while waiting.`);
        if (st.userCount > target || !sameMessage(st.lastUserText, prompt))
          throw fail('INPUT_MISMATCH', `${label}: a message AI Fight didn't send appeared in the debate chat (did you type there?).`);
        if (!st.visible) {
          if (!hiddenWarned) { hiddenWarned = true; onWarning({ side: name, code: 'HIDDEN', message: `${label} window is hidden (minimised?) — waiting.` }); }
          hiddenSince ??= now();
        } else {
          hiddenWarned = false;
          if (hiddenSince != null) { start += now() - hiddenSince; hiddenSince = null; } // hidden time doesn't count
        }
        const fresh = st.replyCount >= target;
        if (fresh && st.lastReplyText !== lastText) { lastText = st.lastReplyText; lastChange = now(); }
        else if (fresh && !st.generating && st.finishedControls && now() - lastChange >= stableMs)
          return { text: st.lastReplyText, sources: st.sources ?? [] };
        else if (fresh && !st.generating && st.lastReplyText && now() - lastChange >= NO_FINISH_MS) {
          onWarning({ side: name, code: 'NO_FINISH_SIGNAL', message: `${label}: reply looks finished but its Copy button wasn't found (page changed?). Took it as is.` });
          return { text: st.lastReplyText, sources: st.sources ?? [] };
        }
        if (hiddenSince == null && now() - start > timeoutMs) throw fail('TIMEOUT', timedOut);
        await sleep(pollMs);
        st = await state();
      }
    },

    async tagChat(tag) {
      const res = await transport.call('tagChat', { tag });
      if (!res?.ok) throw fail('NOT_FOUND', `${label}: rename control not found.`);
    },
  };
}
