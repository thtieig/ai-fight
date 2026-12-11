import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openControl } from '../extension/src/background.js';

test('toolbar click twice opens one control page, then focuses it', async () => {
  const tabs = []; const focused = [];
  const api = {
    runtime: { getURL: p => 'chrome-extension://x/' + p },
    tabs: {
      async query({ url }) { return tabs.filter(t => t.url === url); },
      async update(id, p) { if (p.active) focused.push(id); },
    },
    windows: {
      async create({ url }) { const t = { id: tabs.length + 1, windowId: 9, url }; tabs.push(t); return { id: 9, tabs: [t] }; },
      async update() {},
    },
  };
  const a = await openControl(api);
  const b = await openControl(api);
  assert.equal(tabs.length, 1);
  assert.equal(a, b);
  assert.deepEqual(focused, [a]);
});
