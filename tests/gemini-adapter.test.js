import { test } from 'node:test';
import assert from 'node:assert/strict';
import { el, page, loadAdapter } from './fakedom.js';

const loadGemini = doc => loadAdapter('gemini', doc, { host: 'gemini.google.com', pathname: '/app' });
const account = () => el({ attrs: { tag: 'a', 'aria-label': 'Google Account: someone' } });
const modeBtn = (label, text = '') => el({ attrs: { tag: 'button', 'data-test-id': 'bard-mode-menu-button', ...(label ? { 'aria-label': label } : {}) }, text });

test('gemini setup reads the mode', async () => {
  const s = await loadGemini(page([account(), modeBtn('Open mode picker, currently Pro')])).setup();
  assert.deepEqual(JSON.parse(JSON.stringify(s.items)), [{ name: 'Mode', value: 'Pro' }]);
  assert.equal(s.fresh, true);
  assert.equal(s.temporary, false);
});

test('gemini setup falls back to the button text, then null', async () => {
  assert.equal((await loadGemini(page([modeBtn('', ' Fast ')])).setup()).items[0].value, 'Fast');
  assert.equal((await loadGemini(page([account()])).setup()).items[0].value, null);
});

test('gemini setup: temporary and not fresh after a message', async () => {
  const turn = el({ attrs: { tag: 'user-query' }, text: 'hi' });
  const s = await loadGemini(page([account(), modeBtn('Open mode picker, currently Pro'), el({ attrs: { tag: 'button', 'aria-label': 'Turn off temporary chat' } }), turn])).setup();
  assert.equal(s.temporary, true);
  assert.equal(s.fresh, false);
});

test('gemini setup reads the label from the inner button (live page, 2026-12-11)', async () => {
  const inner = el({ attrs: { tag: 'button', 'aria-label': 'Open mode picker, currently Gemini Hydrogen' }, text: 'GeminiHydrogen' });
  const wrapper = el({ attrs: { tag: 'gem-button', 'data-test-id': 'bard-mode-menu-button' }, text: 'GeminiHydrogen', children: [inner] });
  const s = await loadGemini(page([account(), wrapper])).setup();
  assert.deepEqual(JSON.parse(JSON.stringify(s.items)), [{ name: 'Mode', value: 'Hydrogen' }, { name: 'Thinking', value: 'Low' }]);
});

test('gemini tagChat opens the main menu when the sidebar is closed, and closes it again (narrow window, live 2026-12-11)', async () => {
  let menuClicks = 0, moreClicked = false;
  const row = el({ attrs: { tag: 'gem-nav-list-item', 'data-test-id': 'conversation' } });
  const link = el({ attrs: { tag: 'a', 'aria-current': 'page' }, text: 'Laptop guide' });
  const more = el({ attrs: { tag: 'button', 'aria-label': 'More options for Laptop guide' }, onClick: () => { moreClicked = true; } });
  const actions = el({ attrs: { 'data-test-id': 'actions-menu-button' }, children: [more] });
  const menu = el({ attrs: { tag: 'button', 'aria-label': 'Main menu' }, onClick: () => {
    menuClicks++;
    if (row.children.length) row.children.length = 0; else row.add(link, actions); // the drawer renders the rows only while open
  } });
  const res = await loadGemini(page([account(), menu, el({ children: [row] })])).tagChat({ tag: '[AIF]' });
  assert.equal(moreClicked, true);
  assert.equal(res.title, 'Laptop guide');
  assert.equal(menuClicks, 2);
  assert.equal(row.children.length, 0, 'the drawer is closed again');
});

// Live 2026-12-11: Gemini names the thinking level in the button ("Hydrogen Medium") except for Low,
// where it shows its own name instead ("Gemini Hydrogen").
test('gemini setup splits the model and the thinking level', async () => {
  const s = await loadGemini(page([account(), modeBtn('Open mode picker, currently Hydrogen Medium')])).setup();
  assert.deepEqual(JSON.parse(JSON.stringify(s.items)), [{ name: 'Mode', value: 'Hydrogen' }, { name: 'Thinking', value: 'Medium' }]);
  const low = await loadGemini(page([account(), modeBtn('Open mode picker, currently Gemini Hydrogen')])).setup();
  assert.deepEqual(JSON.parse(JSON.stringify(low.items)), [{ name: 'Mode', value: 'Hydrogen' }, { name: 'Thinking', value: 'Low' }]);
});

test('gemini setup counts files waiting in the message box (live 2026-12-13)', async () => {
  const chip = () => el({ attrs: { tag: 'uploader-file-preview' }, text: 'TXT domains' });
  assert.equal((await loadGemini(page([account(), modeBtn('Open mode picker, currently Pro')])).setup()).files, 0);
  assert.equal((await loadGemini(page([account(), chip(), chip()])).setup()).files, 2);
});
