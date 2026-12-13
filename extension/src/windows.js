// One window per chat site: a tab that is not the active one in its window is "hidden"
// to the page, and Gemini freezes when hidden.
import { SIDES } from './engine.js';
import { SITES } from './sites.js';

const START = { chatgpt: 'https://chatgpt.com/', gemini: 'https://gemini.google.com/app' };
const onSite = (tab, site) => !!tab?.url?.startsWith(SITES[site].match.replace('*', ''));

export async function ensureWorkWindows(api, area) {
  const saved = (await area.get('workTabs')).workTabs ?? {};
  const out = {};
  for (const [i, site] of SIDES.entries()) {
    let tab = null;
    try { const t = await api.tabs.get(saved[site]); if (onSite(t, site)) tab = t; } catch { /* gone */ }
    if (!tab) {
      for (const t of await api.tabs.query({ url: SITES[site].match })) {
        if (!Object.values(out).includes(t.id)) { tab = t; break; }
      }
    }
    if (!tab) {
      const w = await api.windows.create({ url: START[site], focused: false, width: 900, height: 1000, left: i * 920, top: 0 });
      tab = w.tabs[0];
    } else {
      const w = await api.windows.get(tab.windowId, { populate: true });
      if (w.tabs.length > 1) await api.windows.create({ tabId: tab.id, focused: false, width: 900, height: 1000, left: i * 920, top: 0 });
    }
    await api.tabs.update(tab.id, { autoDiscardable: false });
    out[site] = tab.id;
  }
  await area.set({ workTabs: out });
  return out;
}
