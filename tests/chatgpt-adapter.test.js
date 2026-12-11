import { test } from 'node:test';
import assert from 'node:assert/strict';
import { el, page, loadAdapter } from './fakedom.js';

const loadChatGPT = doc => loadAdapter('chatgpt', doc, { search: '?temporary-chat=true', host: 'chatgpt.com' });
const profile = () => el({ attrs: { tag: 'button', 'aria-label': 'Open profile menu' } });

test('ChatGPT: a long message shown cut at "Show more" is expanded and read whole', async () => {
  const full = 'word '.repeat(3000).trim();
  const bubble = el({ attrs: { 'data-user-message-bubble': 'true' }, text: full.slice(0, 10240) + '\nShow more' });
  const more = el({ attrs: { tag: 'button' }, text: 'Show more', onClick: b => { bubble.innerText = full + '\nShow less'; b.innerText = 'Show less'; } });
  const turn = el({ attrs: { 'data-turn-key': 't1' }, children: [bubble, more] });
  const st = await loadChatGPT(page([profile(), turn])).state();
  assert.equal(st.userCount, 1);
  assert.equal(st.lastUserText, full);
});

test('send gets a longer time limit than status reads (typing a long message can keep the page busy)', async () => {
  const { createTransport } = await import('../extension/src/transport.js');
  const api = { tabs: { sendMessage: (_id, msg) => new Promise(r => setTimeout(() => r({ ok: true, data: msg.op }), 300)) }, scripting: {} };
  const tr = createTransport('chatgpt', async () => 1, api, { callTimeoutMs: 20, sendTimeoutMs: 3000 });
  assert.equal(await tr.call('send', { text: 'x' }), 'send');
  await assert.rejects(tr.call('state'), e => e.code === 'TIMEOUT');
});

const btn = (text, attrs = {}) => el({ attrs: { tag: 'button', ...attrs }, text });
const userTurn = () => el({ attrs: { 'data-turn-key': 't1' }, children: [el({ attrs: { 'data-user-message-bubble': 'true' }, text: 'hi' })] });

test('chatgpt setup reads Personalized and Think', async () => {
  const doc = page([profile(), btn('Unpersonalized', { 'aria-haspopup': 'menu' }), btn('Think', { 'aria-pressed': 'true' })]);
  const s = await loadChatGPT(doc).setup();
  assert.deepEqual(JSON.parse(JSON.stringify(s)), {
    items: [{ name: 'Personalized', value: 'Unpersonalized' }, { name: 'Think', value: 'on' }], temporary: true, fresh: true });
});

test('chatgpt setup says null when a control is missing', async () => {
  const s = await loadChatGPT(page([profile(), btn('Personalized')])).setup();
  assert.deepEqual(JSON.parse(JSON.stringify(s.items)), [{ name: 'Personalized', value: 'Personalized' }, { name: 'Think', value: null }]);
});

test('chatgpt setup: Think off when not pressed', async () => {
  const s = await loadChatGPT(page([profile(), btn('Personalized'), btn('Think', { 'aria-pressed': 'false' })])).setup();
  assert.equal(s.items[1].value, 'off');
});

test('chatgpt setup is not fresh after a message', async () => {
  const s = await loadChatGPT(page([profile(), btn('Think', { 'aria-pressed': 'false' }), userTurn()])).setup();
  assert.equal(s.fresh, false);
});

test('chatgpt setup in a normal chat has no Personalized item', async () => {
  const s = await loadAdapter('chatgpt', page([profile(), btn('Think', { 'aria-pressed': 'false' })]), { host: 'chatgpt.com' }).setup();
  assert.equal(s.temporary, false);
  assert.deepEqual([...s.items.map(i => i.name)], ['Think']);
});
