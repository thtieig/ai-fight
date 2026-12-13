import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTransport } from '../extension/src/transport.js';
import { ensureWorkWindows } from '../extension/src/windows.js';
import { createSide } from '../extension/src/side.js';
import { fakeArea } from './storage.test.js';

function fakeChrome({ tabs = [], windows = [] } = {}) {
  let nextId = 100;
  const api = {
    injected: [], sent: [], receiverMissing: false, created: [], updated: [],
    tabs: {
      async sendMessage(tabId, msg) {
        api.sent.push([tabId, msg]);
        if (api.receiverMissing) { api.receiverMissing = false; throw new Error('Could not establish connection. Receiving end does not exist.'); }
        return api.reply ?? { ok: true, data: 'pong' };
      },
      async get(id) { const t = tabs.find(t => t.id === id); if (!t) throw new Error('No tab with id: ' + id); return t; },
      async query({ url }) { const base = url.replace('*', ''); return tabs.filter(t => t.url.startsWith(base)); },
      async update(id, props) { api.updated.push([id, props]); const t = tabs.find(t => t.id === id); if (props.url && t) { t.url = props.url; t.status = 'complete'; } return t; },
    },
    windows: {
      async get(id, opts) { const w = windows.find(w => w.id === id); return { ...w, tabs: opts?.populate ? tabs.filter(t => t.windowId === id) : undefined }; },
      async create(o) {
        const wid = nextId++;
        windows.push({ id: wid, state: 'normal' });
        let tab;
        if (o.tabId != null) { tab = tabs.find(t => t.id === o.tabId); tab.windowId = wid; }
        else { tab = { id: nextId++, windowId: wid, url: o.url, status: 'complete' }; tabs.push(tab); }
        api.created.push(o);
        return { id: wid, tabs: [tab] };
      },
    },
    scripting: { async executeScript(o) { api.injected.push(o); } },
  };
  return api;
}

test('transport re-injects once when the content script is missing, then retries', async () => {
  const api = fakeChrome(); api.receiverMissing = true;
  const tr = createTransport('gemini', async () => 7, api);
  assert.equal(await tr.call('state'), 'pong');
  assert.equal(api.injected.length, 1);
  assert.deepEqual(api.injected[0].files, ['adapters/common.js', 'adapters/gemini.js']);
  assert.equal(api.sent.length, 2);
});

test('transport turns a page error into AifError with the side', async () => {
  const api = fakeChrome(); api.reply = { ok: false, code: 'LIMIT', message: 'limit' };
  await assert.rejects(createTransport('chatgpt', async () => 7, api).call('send', {}), e => e.code === 'LIMIT' && e.side === 'chatgpt');
});

test('transport: closed tab is NO_TAB', async () => {
  await assert.rejects(createTransport('chatgpt', async () => null, fakeChrome()).call('state'), e => e.code === 'NO_TAB');
});

test('ensureWorkWindows creates one window per site when none exist, tabs not discardable', async () => {
  const api = fakeChrome();
  const tabs = await ensureWorkWindows(api, fakeArea());
  assert.equal(api.created.length, 2);
  assert.notEqual(tabs.chatgpt, tabs.gemini);
  assert.ok(api.updated.some(([id, p]) => id === tabs.gemini && p.autoDiscardable === false));
});

test('ensureWorkWindows reuses saved tabs and moves a shared-window tab into its own window', async () => {
  const tabs = [{ id: 1, windowId: 10, url: 'https://chatgpt.com/c/x', status: 'complete' },
    { id: 2, windowId: 20, url: 'https://gemini.google.com/app', status: 'complete' },
    { id: 3, windowId: 20, url: 'https://example.com/', status: 'complete' }];
  const api = fakeChrome({ tabs, windows: [{ id: 10, state: 'normal' }, { id: 20, state: 'normal' }] });
  const area = fakeArea(); await area.set({ workTabs: { chatgpt: 1, gemini: 2 } });
  const out = await ensureWorkWindows(api, area);
  assert.deepEqual(out, { chatgpt: 1, gemini: 2 });
  assert.equal(api.created.length, 1);
  assert.equal(api.created[0].tabId, 2);
});

test('preflight waits for the page to become ready', async () => {
  let t = 0; const states = [{ loggedIn: false, inputFound: false }, { loggedIn: true, inputFound: false }, { loggedIn: true, inputFound: true }];
  const transport = { async call() { return { blocker: null, ...(states.length > 1 ? states.shift() : states[0]) }; }, async windowMinimised() { return false; } };
  const side = createSide({ name: 'chatgpt', transport, sleep: async ms => { t += ms; }, now: () => t });
  await side.preflight();
  assert.ok(t > 0);
});

test('preflight treats "logged out" as loading until the wait ends', async () => {
  let t = 0; const states = [{ loggedIn: false, inputFound: false, blocker: 'LOGGED_OUT' }, { loggedIn: true, inputFound: true, blocker: null }];
  const transport = { async call() { return states.length > 1 ? states.shift() : states[0]; }, async windowMinimised() { return false; } };
  await createSide({ name: 'gemini', transport, sleep: async ms => { t += ms; }, now: () => t }).preflight();
  assert.ok(t > 0 && t < 20000, 'waited for the page, then went on without failing');
});

test('preflight still fails LOGGED_OUT after the wait, and LIMIT at once', async () => {
  let t = 0; const mk = st => createSide({ name: 'gemini', transport: { async call() { return st; }, async windowMinimised() { return false; } }, sleep: async ms => { t += ms; }, now: () => t });
  await assert.rejects(mk({ loggedIn: false, inputFound: true, blocker: 'LOGGED_OUT' }).preflight(), e => e.code === 'LOGGED_OUT');
  t = 0;
  await assert.rejects(mk({ loggedIn: true, inputFound: true, blocker: 'LIMIT', blockerText: 'limit' }).preflight(), e => e.code === 'LIMIT');
  assert.equal(t, 0);
});
