import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// common.js is a classic content script: run it in a sandbox and use the AIF global it defines.
function loadAIF() {
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.runInNewContext(readFileSync(new URL('../extension/adapters/common.js', import.meta.url), 'utf8'), ctx);
  return ctx.AIF;
}

test('tracker counts every key ever seen, even after it leaves the page', () => {
  const t = loadAIF().tracker();
  assert.equal(t.see(['a', 'b']), 2);
  assert.equal(t.see(['b', 'c']), 3);   // "a" was virtualised away: still counted
  assert.equal(t.see([]), 3);
  assert.equal(t.see(['c', 'd', 'd']), 4);
});

test('tracker ignores empty keys', () => {
  assert.equal(loadAIF().tracker().see(['', null, undefined, 'x']), 1);
});
