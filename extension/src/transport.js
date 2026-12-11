// Talks to a site's content adapter in its tab; injects the adapter on demand.
import { AifError } from './engine.js';
import { SITES } from './sites.js';

// Only "nobody listening" means the adapter is missing. "Message port closed" means the page got the message
// but never answered: retrying could send a prompt twice.
const MISSING = /receiving end does not exist|could not establish connection/i;

// sendTimeoutMs: typing a very long message (30k+ characters) can keep ChatGPT's page busy for over a minute
// (seen live 2026-12-11), and the message still goes out: don't give up on "send" as early as on a status read.
export function createTransport(site, getTabId, api = globalThis.chrome, { callTimeoutMs = 60000, sendTimeoutMs = 300000 } = {}) {
  const label = SITES[site].label;
  const withTimeout = (p, ms = callTimeoutMs) => {
    let timer;
    const t = new Promise((_, rej) => { timer = setTimeout(() => rej(new AifError('TIMEOUT', `${label}: the page stopped responding.`, site)), ms); });
    return Promise.race([p, t]).finally(() => clearTimeout(timer));
  };
  const tabId = async () => {
    const id = await getTabId();
    if (id == null) throw new AifError('NO_TAB', `${label} window is closed.`, site);
    return id;
  };
  return {
    async call(op, args = {}) {
      const id = await tabId();
      const msg = { aif: true, op, args };
      const ms = op === 'send' ? sendTimeoutMs : callTimeoutMs;
      let res;
      try { res = await withTimeout(api.tabs.sendMessage(id, msg), ms); }
      catch (e) {
        if (e instanceof AifError) throw e;
        if (!MISSING.test(e.message)) throw new AifError('NO_TAB', `${label}: ${e.message}`, site);
        await api.scripting.executeScript({ target: { tabId: id }, files: SITES[site].files });
        res = await withTimeout(api.tabs.sendMessage(id, msg), ms);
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
