// Talks to a site's content adapter in its tab; injects the adapter on demand.
import { AifError } from './engine.js';
import { SITES } from './sites.js';

// Only "nobody listening" means the adapter is missing. "Message port closed" means the page got the message
// but never answered: retrying could send a prompt twice.
const MISSING = /receiving end does not exist|could not establish connection/i;

// sendTimeoutMs: a page busy taking a long message must not fail "send" as early as a status read. The driver
// passes its own limit per call (the time left before the debate's timeout), with the message to show.
export function createTransport(site, getTabId, api = globalThis.chrome, { callTimeoutMs = 60000, sendTimeoutMs = 300000 } = {}) {
  const label = SITES[site].label;
  const withTimeout = (p, ms = callTimeoutMs, message = `${label}: the page stopped responding.`) => {
    let timer;
    const t = new Promise((_, rej) => { timer = setTimeout(() => rej(new AifError('TIMEOUT', message, site)), ms); });
    return Promise.race([p, t]).finally(() => clearTimeout(timer));
  };
  const tabId = async () => {
    const id = await getTabId();
    if (id == null) throw new AifError('NO_TAB', `${label} window is closed.`, site);
    return id;
  };
  return {
    // timeoutMs / timeoutMessage: a shorter limit for this call, and what to say when it runs out.
    async call(op, args = {}, { timeoutMs = Infinity, timeoutMessage } = {}) {
      const id = await tabId();
      const own = Math.max(0, timeoutMs) < (op === 'send' ? sendTimeoutMs : callTimeoutMs);
      const ms = own ? Math.max(0, timeoutMs) : op === 'send' ? sendTimeoutMs : callTimeoutMs;
      const said = own ? timeoutMessage : undefined;
      const until = Date.now() + ms;
      // send: the page gets the moment we give up (less 1 s for the reply to reach us) and never clicks Send
      // after it, so a page that was busy for minutes can't send into a debate that has already paused.
      const msg = { aif: true, op, args: op === 'send' ? { ...args, deadline: until - 1000 } : args };
      let res;
      try { res = await withTimeout(api.tabs.sendMessage(id, msg), ms, said); }
      catch (e) {
        if (e instanceof AifError) throw e;
        if (!MISSING.test(e.message)) throw new AifError('NO_TAB', `${label}: ${e.message}`, site);
        await api.scripting.executeScript({ target: { tabId: id }, files: SITES[site].files });
        res = await withTimeout(api.tabs.sendMessage(id, msg), Math.max(0, until - Date.now()), said);
      }
      if (!res) throw new AifError('NOT_FOUND', `${label}: no answer from the page script.`, site);
      if (!res.ok) throw new AifError(res.code || 'NOT_FOUND', res.message, site);
      return res.data;
    },
    async navigate(url) {
      const id = await tabId();
      await api.tabs.update(id, { url });
      const t0 = Date.now();
      await new Promise(r => setTimeout(r, 500));
      while (Date.now() - t0 < 30000) {
        const t = await api.tabs.get(id);
        if (t.status === 'complete') return;
        await new Promise(r => setTimeout(r, 500));
      }
    },
    async windowMinimised() {
      const t = await api.tabs.get(await tabId());
      return (await api.windows.get(t.windowId)).state === 'minimized';
    },
  };
}
