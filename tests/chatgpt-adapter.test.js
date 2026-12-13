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
    items: [{ name: 'Personalized', value: 'Unpersonalized' }, { name: 'Think', value: 'on' }], temporary: true, fresh: true, files: 0 });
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

// 1.0.1: typing (execCommand insertText) slows down sharply with the number of lines in ChatGPT's editor
// (measured live 2026-12-13: 800 lines 76 s, a 3,516-line question about 10 min), so the box is filled in one step.
function composer() {
  const typed = [];
  const box = el({ attrs: { contenteditable: 'true' } });
  const send = el({ attrs: { tag: 'button', 'data-testid': 'send-button', 'aria-label': 'Send prompt' }, onClick: () => { send.clicked = (send.clicked ?? 0) + 1; } });
  const form = el({ attrs: { tag: 'form' }, children: [box, send] });
  const doc = page([profile(), form]);
  doc.execCommand = (...a) => { typed.push(a[0]); return true; };
  return { doc, box, send, typed };
}

test('ChatGPT send fills the box in one step, escaped, without typing, then clicks Send', async () => {
  const c = composer();
  const text = 'Is <b>this</b> & that ok?\n\nexample.com\nexample.org';
  const r = await loadChatGPT(c.doc).send({ text });
  assert.equal(r.ok, true);
  assert.equal(c.send.clicked, 1);
  assert.ok(!c.typed.includes('insertText'), 'no typing');
  assert.equal(c.box.innerHTML, '<p>Is &lt;b&gt;this&lt;/b&gt; &amp; that ok?</p><p><br></p><p>example.com</p><p>example.org</p>');
});

test('ChatGPT send never clicks Send after the deadline: it empties the box and says so', async () => {
  const c = composer();
  await assert.rejects(loadChatGPT(c.doc).send({ text: 'hello', deadline: Date.now() - 1 }),
    e => e.code === 'TIMEOUT' && /nothing was sent/i.test(e.message));
  assert.equal(c.send.clicked, undefined);
  assert.equal(c.box.innerText, '');
});

test('transport: a call can get its own time limit and timeout message', async () => {
  const { createTransport } = await import('../extension/src/transport.js');
  const api = { tabs: { sendMessage: () => new Promise(r => setTimeout(() => r({ ok: true, data: 1 }), 300)) }, scripting: {} };
  const tr = createTransport('chatgpt', async () => 1, api, { callTimeoutMs: 5000, sendTimeoutMs: 5000 });
  await assert.rejects(tr.call('send', { text: 'x' }, { timeoutMs: 20, timeoutMessage: 'ChatGPT: no complete reply within 3 min.' }),
    e => e.code === 'TIMEOUT' && e.message === 'ChatGPT: no complete reply within 3 min.');
});

// A composer whose editor ignores the one-step fill: Send stays disabled until the text is typed.
function stubbornComposer() {
  const c = composer();
  c.send.disabled = true;
  c.box.dispatchEvent = () => true;
  c.doc.execCommand = (cmd, _ui, v) => {
    c.typed.push(cmd);
    if (cmd === 'insertText') { c.box.innerText = v; c.send.disabled = false; }
    if (cmd === 'delete') c.box.innerText = '';
    return true;
  };
  return c;
}

test('ChatGPT send types a short message when the page did not take the one-step fill (Send stays disabled)', async () => {
  const c = stubbornComposer();
  const r = await loadChatGPT(c.doc).send({ text: 'short\nmessage' });
  assert.equal(r.via, 'button');
  assert.ok(c.typed.includes('insertText'));
  assert.equal(c.send.clicked, 1);
});

test('ChatGPT send never types a long message (it would freeze the page): it stops, nothing sent', async () => {
  const c = stubbornComposer();
  const text = Array.from({ length: 300 }, (_, i) => `line ${i}`).join('\n');
  await assert.rejects(loadChatGPT(c.doc).send({ text }), e => e.code === 'NOT_FOUND' && /nothing was sent/.test(e.message));
  assert.ok(!c.typed.includes('insertText'));
  assert.equal(c.send.clicked, undefined);
});

test('ChatGPT: a timed-out send that wakes up late leaves a newer send alone', async () => {
  const c = composer();
  c.send.disabled = true;
  const site = loadChatGPT(c.doc);
  const old = site.send({ text: 'hello there', deadline: Date.now() + 150 });
  await new Promise(r => setTimeout(r, 300));
  const fresh = site.send({ text: 'hello there', deadline: Date.now() + 60000 });
  await new Promise(r => setTimeout(r, 50));
  c.send.disabled = false; // both calls now see the button
  await assert.rejects(old, e => e.code === 'TIMEOUT');
  assert.equal((await fresh).ok, true);
  assert.equal(c.send.clicked, 1);
  assert.equal(c.box.innerText, 'hello there', 'the old call did not empty the box under the new one');
});

test('transport: the page deadline for send is the limit the transport really uses', async () => {
  const { createTransport } = await import('../extension/src/transport.js');
  let got;
  const api = { tabs: { sendMessage: (_id, msg) => { got = msg.args; return Promise.resolve({ ok: true, data: 1 }); } }, scripting: {} };
  const tr = createTransport('chatgpt', async () => 1, api, { callTimeoutMs: 1000, sendTimeoutMs: 3000 });
  const t0 = Date.now();
  await tr.call('send', { text: 'x' }, { timeoutMs: 600000, timeoutMessage: 'm' }); // longer than the transport's own cap
  // 1 s before the transport gives up, so a click just in time is still reported back
  assert.ok(got.deadline >= t0 + 2000 && got.deadline <= Date.now() + 2000, `deadline ${got.deadline - t0} ms`);
  await tr.call('send', { text: 'x' }, { timeoutMs: 1500, timeoutMessage: 'm' });
  assert.ok(got.deadline <= Date.now() + 500);
});

test('chatgpt: the "too long" alert is the TOO_LONG blocker', async () => {
  const alert = () => el({ attrs: { role: 'alert' }, text: 'The message you submitted was too long, please edit it and resubmit.\nRetry' });
  const withAlert = await loadChatGPT(page([profile(), userTurn(), alert()])).state();
  assert.equal(withAlert.blocker, 'TOO_LONG');
  assert.equal(withAlert.blockerText, 'ChatGPT: question too long.');
  const without = await loadChatGPT(page([profile(), userTurn()])).state();
  assert.equal(without.blocker, null);
});

test('chatgpt setup counts files waiting in the composer, not file names elsewhere (live 2026-12-13)', async () => {
  const remove = name => btn(`Remove ${name}`, { 'aria-label': `Remove ${name}` });
  const composer = el({ attrs: { tag: 'form' }, children: [remove('domains.txt'), btn('Send', { 'aria-label': 'Send prompt' })] });
  const sentFile = remove('old.txt');
  assert.equal((await loadChatGPT(page([profile(), composer, sentFile])).setup()).files, 1);
  assert.equal((await loadChatGPT(page([profile(), el({ attrs: { tag: 'form' } }), sentFile])).setup()).files, 0);
});

test('chatgpt setup: other removable chips in the composer are not files', async () => {
  const chip = name => btn(`Remove ${name}`, { 'aria-label': `Remove ${name}` });
  const composer = el({ attrs: { tag: 'form' }, children: [chip('Search'), chip('Think'), chip('report.final.pdf'), chip('notes.txt')] });
  assert.equal((await loadChatGPT(page([profile(), composer])).setup()).files, 2);
});
