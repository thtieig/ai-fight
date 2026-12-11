// Toolbar click: focus the existing control page, or open it in its own window (never two engines).
export async function openControl(api = chrome) {
  const url = api.runtime.getURL('control.html');
  const [tab] = await api.tabs.query({ url });
  if (tab) {
    await api.tabs.update(tab.id, { active: true });
    await api.windows.update(tab.windowId, { focused: true });
    return tab.id;
  }
  const w = await api.windows.create({ url, width: 780, height: 1000 });
  return w.tabs?.[0]?.id;
}
if (globalThis.chrome?.action) chrome.action.onClicked.addListener(() => openControl());
