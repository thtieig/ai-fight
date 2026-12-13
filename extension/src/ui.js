// Control page: drives the engine and shows the debate. Text from pages/AIs is shown with textContent,
// or as HTML only through mdToHtml (escapes everything first, makes only its own tags).
import { createStore } from './storage.js';
import { createDebate, runDebate, continueDebate, answerQuestions, openChats, SIDES } from './engine.js';
import { mergeRead, panelView, setupSummary, LONG_HINT } from './chats.js';
import { SITES } from './sites.js';
import { createSide } from './side.js';
import { createTransport } from './transport.js';
import { ensureWorkWindows } from './windows.js';
import { toMarkdown, toHtmlReport, reportFileName, statusLine, metaLine } from './transcript.js';
import { mdToHtml } from './markdown.js';
import { splitStatus } from './status.js';
import { DEFAULT_PROMPTS } from './prompts.js';

const $ = id => document.getElementById(id);
const LABEL = { chatgpt: 'ChatGPT', gemini: 'Gemini' };
const store = createStore(chrome.storage.local);

let settings;
let running = false, stopRequested = false, abortRequested = false;
let starting = false;  // set at once on Start/Continue clicks, so a double click can't start two engines
let nextResolver = null;
let live = null;        // debate driven (or resumable) by this page
let viewed = null;      // debate shown in the result card
let tabs = null;        // work tab ids
let startedAt = 0;
const sideState = { chatgpt: null, gemini: null }; // { what, since, cls }
// Chats panel: chats opened by "Open new chats" and what was last read from them (never sent to before Start).
const chats = { open: false, opening: false, reads: { chatgpt: null, gemini: null } };
const READ_EVERY_MS = 2000;

const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k === 'class') e.className = v; else e[k] = v;
  for (const k of kids) if (k != null) e.append(k);
  return e;
};
const html = (node, markup) => { node.replaceChildren(...new DOMParser().parseFromString(`<body>${markup}</body>`, 'text/html').body.childNodes); return node; };
const fmt = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`; };
const flash = (id, text, ms = 2500) => { $(id).textContent = text; setTimeout(() => { $(id).textContent = ''; }, ms); };

// ---------- signals for when the window is covered ----------
function signal(kind, text) {
  const badge = { running: '…', paused: '!', done: '✓' }[kind] ?? '';
  const color = { running: '#3b6cf6', paused: '#c62828', done: '#1a7f37' }[kind] ?? '#5f6b78';
  try { chrome.action.setBadgeText({ text: badge }); chrome.action.setBadgeBackgroundColor({ color }); } catch { /* no action */ }
  document.title = { running: '… AI Fight — debating', paused: '⏸ AI Fight — needs you', done: '✓ AI Fight — answer ready' }[kind] ?? 'AI Fight';
  if ((kind === 'done' || kind === 'paused') && chrome.notifications) {
    chrome.notifications.create({ type: 'basic', iconUrl: 'icon128.png', priority: 2,
      title: kind === 'done' ? 'AI Fight: answer ready' : 'AI Fight: needs you', message: String(text).slice(0, 180) }, () => void chrome.runtime.lastError);
  }
}

// ---------- activity log & warnings ----------
function log(text) {
  const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  $('log').append(el('li', {}, el('span', { class: 't', textContent: t }), text));
  $('log-count').textContent = `(${$('log').children.length})`;
  $('log').scrollTop = $('log').scrollHeight;
}
function warn(text, isError = false) {
  $('warnings').hidden = false;
  $('warnings').append(el('p', { class: isError ? 'error' : '', textContent: text }));
}
const clearWarnings = () => { $('warnings').replaceChildren(); $('warnings').hidden = true; };
function setStatus(s) {
  $('status').textContent = { idle: 'no debate running', running: 'debating…', paused: 'paused', done: 'done', stopped: 'aborted', awaiting_user: 'questions for you' }[s] ?? s;
  $('status').className = 'chip ' + s;
}

// ---------- buttons ----------
function friendly(err) {
  if (!err) return '';
  const tip = {
    LIMIT: 'Wait until the usage limit resets, then Resume.',
    CAPTCHA: 'Complete the check in that window, then Resume.',
    LOGGED_OUT: 'Log in in that window, then Resume.',
    MINIMISED: 'Restore the window (cover it instead of minimising), then Resume.',
    TIMEOUT: 'If the reply is still coming, wait and Resume. If the page shows an error, click its Retry/Regenerate, then Resume.',
    NAVIGATED: 'If you opened another chat in that window, go back to the debate chat and Resume. If the chat is gone, Abort.',
    INPUT_MISMATCH: 'Look at the window: if our message is there and nothing else was typed, Resume (it won\'t be sent twice). If something else appeared, Abort and Open new chats.',
    NO_TAB: 'The window was closed. A temporary chat is lost with it: Abort and start again.',
    INTERRUPTED: 'Resume carries on where it stopped; nothing is sent twice.',
    SITE_ERROR: 'Click Retry/Regenerate in that window. When the reply is complete, Resume.',
    TOO_LONG: 'ChatGPT refuses messages this long when Think is off. Abort, turn Think on in the ChatGPT window, then Open new chats and Start again.',
    NOT_FOUND: 'Nothing was sent. Look at that window (a popup or banner covering the message box?), then Resume to try again.',
  }[err.code] ?? 'Check the window, then Resume.';
  if (err.code === 'TOO_LONG') return tip;
  return `${String(err.message ?? '').replace(/^(ChatGPT|Gemini):\s*/, '')} ${tip}`.trim();
}

// ---------- chats panel ----------
const chatsView = (busy = running || starting) => panelView({ open: chats.open, opening: chats.opening, reads: chats.reads,
  question: $('question').value, running: busy, wantTemporary: settings.chatMode === 'temporary' });

function renderChats() {
  const v = chatsView();
  $('chats').hidden = running;
  for (const sd of SIDES) {
    const row = $('c-' + sd), r = v.rows[sd];
    row.querySelector('.what').textContent = r.problem ? `${r.text} — ${r.problem}` : r.text;
    row.className = `side ${sd}` + (r.problem ? ' problem' : chats.open && chats.reads[sd]?.seen ? ' ok' : '');
    row.querySelector('button').hidden = !chats.open;
  }
  $('chats-help').hidden = !chats.open;
  $('chats-hint').textContent = v.hint;
  $('chats-hint').classList.toggle('warn', v.hint === LONG_HINT);
  return v;
}

// One read of a chat's setup. Errors are returned (for mergeRead), never shown as warnings.
async function readOne(sd) {
  const id = tabs?.[sd];
  try {
    let t;
    try { t = await chrome.tabs.get(id); } catch { return { error: { code: 'CLOSED' } }; }
    if (!String(t.url ?? '').startsWith(SITES[sd].match.replace('*', ''))) return { error: { code: 'NAVIGATED' } };
    return await createTransport(sd, async () => id, chrome, { callTimeoutMs: 5000 }).call('setup');
  } catch (e) { return e; }
}
let reading = null;
function readChats() {
  reading ??= (async () => {
    if (!chats.open) return;
    const res = await Promise.all(SIDES.map(readOne));
    if (!chats.open) return; // a debate started or new chats are being opened meanwhile
    SIDES.forEach((sd, i) => { chats.reads[sd] = mergeRead(chats.reads[sd], res[i]); });
    updateButtons();
  })().finally(() => { reading = null; });
  return reading;
}

async function openNewChats() {
  if (chats.opening || running || starting) return;
  chats.opening = true; // at once: a second click while the confirm or the archive is pending does nothing
  if (live && (live.status === 'paused' || live.status === 'awaiting_user')) {
    if (!confirm('Open new chats? This ends the paused debate; it stays in Past debates.')) { chats.opening = false; return; }
    await archiveIfPaused();
  }
  chats.open = false; chats.reads = { chatgpt: null, gemini: null };
  clearWarnings(); updateButtons();
  log('Opening new chats…');
  try {
    tabs = await ensureWorkWindows(chrome, chrome.storage.local);
    await openChats(makeSides(settings.timeoutMin), { temporary: settings.chatMode === 'temporary' });
    chats.open = true;
    log('New chats open: check them, then Start debate.');
  } catch (e) {
    warn(`Could not open the chats: ${e.message} Then click Open new chats again.`, true);
    log('Could not open the chats.');
  } finally {
    chats.opening = false;
    try { const w = await chrome.windows.getCurrent(); await chrome.windows.update(w.id, { focused: true }); } catch { /* no window */ }
    updateButtons();
    if (chats.open) readChats();
  }
}

// Start sends into exactly the chats shown: one last read, then the debate starts in them (it opens nothing).
async function startDebate() {
  const q = $('question').value.trim();
  if (!q || running || starting) return;
  starting = true;
  try {
    await readChats();
    const v = chatsView(running);
    if (v.button !== 'start' || !v.enabled) return; // the panel shows why
    await archiveIfPaused();
    $('log').replaceChildren();
    const state = createDebate(q, settings, { chatsReady: true, setup: setupSummary(chats.reads),
      temporary: Object.fromEntries(SIDES.map(sd => [sd, chats.reads[sd].temporary])) });
    chats.open = false; chats.reads = { chatgpt: null, gemini: null };
    drive(state); // sets running before its first await
  } finally { starting = false; updateButtons(); }
}

async function showWindow(side) {
  const ids = tabs ?? (await chrome.storage.local.get('workTabs')).workTabs ?? {};
  try { const t = await chrome.tabs.get(ids[side]); await chrome.windows.update(t.windowId, { focused: true, state: 'normal' }); }
  catch { warn(`The ${LABEL[side]} window is closed.`); }
}

function updateButtons() {
  const st = live?.status;
  const paused = !running && st === 'paused';
  const v = renderChats();
  $('btn-start').disabled = !v.enabled;
  $('btn-start').textContent = v.button === 'open' ? 'Open new chats' : 'Start debate';
  $('btn-stop').hidden = !running;
  $('btn-abort-run').hidden = !running;
  $('btn-next').hidden = !nextResolver;
  $('pause-card').hidden = !paused;
  const asking = !running && st === 'awaiting_user';
  $('questions-card').hidden = !asking;
  const ask = asking ? live.clarify?.asks?.at(-1) : null;
  const key = ask ? `${live.id}:${live.clarify.asks.length}` : '';
  if (ask && $('q-list').dataset.key !== key) { // rebuild only for a new set of questions (keeps what was typed)
    $('q-list').dataset.key = key;
    const n = live.clarify.asks.length, max = live.settings.questionRounds ?? 3;
    $('q-title').textContent = n === 1 ? 'They have questions before going on' : `More questions (${n} of ${max})`;
    $('q-list').replaceChildren(...SIDES.filter(sd => ask.questions[sd]?.length).map(sd =>
      el('div', { class: 'q-side ' + sd }, el('b', { textContent: `${LABEL[sd]} asks:` }),
        el('ol', {}, ...ask.questions[sd].map(q => el('li', { textContent: q, dir: 'auto' }))),
        answerBox(sd))));
    $('q-list').querySelector('textarea')?.focus();
  }
  if (paused) {
    const side = live.error?.side;
    const tooLong = live.error?.code === 'TOO_LONG';
    $('pause-title').textContent = tooLong ? 'Paused — ChatGPT: question too long' : `Paused${side ? ` — ${LABEL[side]}` : ''}`;
    $('btn-resume').hidden = tooLong;
    $('pause-text').textContent = friendly(live.error);
    $('btn-show-window').hidden = !side;
    $('pause-side').textContent = side ? LABEL[side] : '';
  }
  $('mode-note').textContent = `up to ${settings.maxRounds} rounds · ${settings.chatMode} chats · final answer by ${LABEL[settings.summarizer]}`;
  renderContinue();
}

// ---------- live board ----------
function roundLabel(e) {
  if (e.round === 0) return 'First answers';
  if (e.round === 'summary') return 'Final answer';
  if (e.round === 'questions') return 'Your answers → updated answers';
  return `Round ${e.round} of ${live?.settings.maxRounds ?? settings.maxRounds}`;
}
function setSide(sd, what, cls) { sideState[sd] = { what, cls, since: Date.now() }; }
function tickBoard() {
  if (!running) return;
  $('board-time').textContent = `${fmt(Date.now() - startedAt)} so far`;
  const limit = (live?.settings.timeoutMin ?? 10) * 60000;
  for (const sd of SIDES) {
    const s = sideState[sd];
    $('b-' + sd).parentElement.className = `side ${sd} ${s?.cls ?? ''}`;
    $('b-' + sd).textContent = s?.what ?? '—';
    $('t-' + sd).textContent = s?.cls === 'busy' ? `${fmt(Date.now() - s.since)} (timeout ${fmt(limit)})` : '';
  }
}
setInterval(tickBoard, 1000);

function describe(e) {
  const who = e.side ? LABEL[e.side] + ' ' : '';
  const round = e.round === 0 ? 'first answer' : e.round === 'summary' ? 'final answer' : e.round === 'questions' ? 'your answers' : `round ${e.round}`;
  switch (e.type) {
    case 'running': return 'Debate running.';
    case 'asking': return `${who}asked (${round}).`;
    case 'reply': return `${who}replied (${round}): ${e.message}.`;
    case 'waiting': return 'Step by step: click "Next round" to continue.';
    case 'stopping': return 'Stopping: asking for the final answer.';
    case 'questions': return 'They have questions for you.';
    case 'paused': return `Paused: ${e.message}`;
    case 'done': return 'Done.';
    default: return e.type;
  }
}
function onEvent(e) {
  log(describe(e));
  if (e.type === 'asking') {
    $('board-round').textContent = roundLabel(e);
    if (e.round === 'summary') for (const sd of SIDES) setSide(sd, sd === e.side ? 'writing the final answer…' : '—', sd === e.side ? 'busy' : '');
    else setSide(e.side, e.round === 0 ? 'answering…' : e.round === 'questions' ? 'reading your answers…' : 'reading the other answer, replying…', 'busy');
  }
  if (e.type === 'reply') setSide(e.side, e.round === 0 ? 'answered' : `replied: ${e.message}`, 'ok');
  if (e.type === 'waiting') { for (const sd of SIDES) setSide(sd, 'waiting for "Next round"', ''); signal('paused', 'Step by step: click Next round.'); }
  if (e.type === 'paused') warn(describe(e), true);
  tickBoard();
}

// ---------- result ----------
function answerBox(sd) {
  const t = el('textarea', { rows: 3, dir: 'auto', placeholder: `Your answer to ${LABEL[sd]} (empty = let it assume)` });
  t.dataset.side = sd;
  return t;
}

// Question rounds in the transcript: each chat's questions, your answer, its updated answer.
function appendQuestions(tr, state) {
  const asks = state.clarify?.asks ?? [];
  if (!asks.length || !('replies' in asks[0])) return;
  asks.forEach((a, k) => {
    const box = el('div', { class: 'round' }, el('h3', { textContent: asks.length > 1 ? `Their questions (${k + 1})` : 'Their questions' }));
    for (const sd of SIDES.filter(x => a.questions?.[x]?.length)) {
      const reply = a.replies?.[sd];
      const prose = el('div', { class: 'prose', dir: 'auto' });
      if (reply) html(prose, mdToHtml(splitStatus(reply.text).body));
      box.append(el('div', { class: 'q-side ' + sd }, el('b', { textContent: `${LABEL[sd]} asked` }),
        el('ol', {}, ...a.questions[sd].map(q => el('li', { textContent: q, dir: 'auto' }))),
        el('p', { dir: 'auto' }, el('b', { textContent: 'Your answer: ' }), a.answers == null ? '(not answered yet)' : a.answers[sd] || '(skipped: told to assume)'),
        reply ? el('b', { textContent: 'Updated answer' }) : null, reply ? prose : null));
    }
    tr.append(box);
  });
}

function renderDebate(state) {
  viewed = state;
  $('result').hidden = false;
  $('result-meta').textContent = state.status === 'awaiting_user' ? 'Waiting for your answers'
    : state.status === 'paused' ? `Paused · ${metaLine(state)}`
    : state.status === 'running' ? `In progress · ${Math.max(0, state.rounds.length - 1)} rounds so far` : metaLine(state);
  $('result-meta').className = 'meta' + (state.outcome?.agreed ? ' agreed' : '');
  $('result-q').textContent = state.question;
  if (state.summary?.text) html($('answer'), mdToHtml(state.summary.text));
  else $('answer').replaceChildren(el('p', { class: 'muted', textContent: state.status === 'running' ? 'The final answer appears here when the debate ends.' : 'No final answer.' }));
  $('btn-copy-answer').disabled = !state.summary?.text;
  const n = Math.max(0, state.rounds.length - 1);
  $('round-count').textContent = `(first answers + ${n} round${n === 1 ? '' : 's'})`;
  const tr = $('transcript');
  tr.replaceChildren();
  state.rounds.forEach((r, i) => {
    if (i === 1) appendQuestions(tr, state);
    const box = el('div', { class: 'round' }, el('h3', { textContent: i === 0 ? 'First answers' : `Round ${i}` }));
    for (const sd of SIDES) {
      const m = r?.[sd];
      const { body, status } = m ? splitStatus(m.text) : { body: '', status: null };
      const tag = !m ? 'waiting…' : i === 0 ? '' : status.missing ? 'no STATUS line' : status.kind + (status.claims ? `: ${status.claims}` : '');
      const prose = el('div', { class: 'prose', dir: 'auto' });
      if (m) html(prose, mdToHtml(body));
      const src = m?.sources?.length ? el('p', { class: 'src', textContent: 'Sources: ' + m.sources.join(' · ') }) : null;
      box.append(el('div', { class: 'msg ' + sd }, el('span', { class: 'who', textContent: LABEL[sd] }),
        tag ? el('span', { class: 'st ' + (status?.kind ?? ''), textContent: tag }) : null, prose, src));
    }
    tr.append(box);
  });
  if (state.rounds.length === 1) appendQuestions(tr, state);
  for (const b of $('past').querySelectorAll('.open')) b.classList.toggle('viewing', b.dataset.id === state.id);
  renderContinue();
}

async function renderContinue() {
  const v = viewed;
  // after Open new chats the old chats are gone from the windows: nothing to continue in
  if (running || chats.open || chats.opening || !v || v.status !== 'done') { $('continue-row').hidden = true; return; }
  const past = await store.listPast();
  $('continue-row').hidden = !(v === live || past[0]?.id === v.id); // only the latest debate: its chats may still be open
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }));
  const a = el('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
async function copy(text, note) {
  try { await navigator.clipboard.writeText(text); flash('copy-note', note); }
  catch (e) { flash('copy-note', 'Copy failed: ' + e.message); }
}

// ---------- past debates ----------
async function renderPast() {
  const ul = $('past');
  ul.replaceChildren();
  const past = await store.listPast();
  for (const d of past) {
    const open = el('button', { class: 'open', title: d.question },
      el('span', { class: 'q', textContent: d.question.replace(/\s+/g, ' ') }),
      el('span', { class: 'sub', textContent: `${new Date(d.createdAt).toLocaleString()} · ${statusLine(d)}` }));
    open.dataset.id = d.id;
    if (viewed?.id === d.id) open.classList.add('viewing');
    open.addEventListener('click', () => { renderDebate(d); $('result').scrollIntoView({ behavior: 'smooth' }); });
    const del = el('button', { class: 'del', textContent: '×', title: 'Delete this debate' });
    del.setAttribute('aria-label', 'Delete this debate');
    del.addEventListener('click', async () => {
      await store.deletePast(d.id);
      if (viewed?.id === d.id && viewed !== live) { viewed = null; $('result').hidden = true; }
      renderPast();
    });
    ul.append(el('li', {}, open, del));
  }
  if (!past.length) ul.append(el('li', { class: 'muted', textContent: 'None yet.' }));
  $('btn-clear-past').hidden = !past.length;
}

// ---------- driving ----------
function makeSides(timeoutMin) {
  const sides = {};
  for (const sd of SIDES) {
    sides[sd] = createSide({
      name: sd,
      transport: createTransport(sd, async () => tabs?.[sd]),
      onWarning: w => { warn(w.message); log(w.message); },
      cancelled: () => abortRequested,
      timeoutMs: timeoutMin * 60000,
    });
  }
  return sides;
}

async function drive(state) {
  running = true; stopRequested = false; abortRequested = false; live = state; startedAt = Date.now();
  for (const sd of SIDES) setSide(sd, 'starting…', '');
  $('board').hidden = false;
  $('board-round').textContent = state.rounds.length ? 'Resuming' : state.chatsReady ? 'Starting' : 'Opening the chats';
  $('btn-stop').disabled = false;
  clearWarnings(); setStatus('running'); signal('running', ''); updateButtons(); renderDebate(state);
  try {
    tabs = await ensureWorkWindows(chrome, chrome.storage.local); // finds the windows; never navigates them
    const sides = makeSides(state.settings.timeoutMin);
    const hooks = {
      save: async s => { await store.saveCurrent(s); if (viewed?.id === s.id) renderDebate(s); },
      archive: async s => { await store.archive(s); await renderPast(); },
      onEvent,
      shouldStop: () => stopRequested,
      waitForNext: () => new Promise(res => { nextResolver = res; updateButtons(); }),
    };
    await runDebate(state, sides, hooks);
  } catch (e) {
    warn('Unexpected error: ' + e.message, true);
    state.status = 'paused';
    state.error = { side: null, code: 'INTERNAL', message: e.message };
    try { await store.saveCurrent(state); } catch (e2) { warn('Could not save the debate: ' + e2.message, true); }
  } finally {
    running = false; nextResolver = null;
    if (abortRequested && state.status !== 'done') {
      state.status = 'stopped'; state.error = null;
      try { await store.archive(state); } catch (e) { warn('Could not save the debate: ' + e.message, true); }
      await renderPast();
      log('Aborted. The replies so far are in Past debates.');
    }
    $('board').hidden = true;
    setStatus(state.status);
    for (const w of state.warnings ?? []) warn(w);
    if (state.status === 'done') signal('done', `${statusLine(state)}: ${state.question}`);
    else if (state.status === 'awaiting_user') signal('paused', 'They have questions for you before going on.');
    else if (state.status === 'paused') signal('paused', friendly(state.error));
    else signal('stopped', '');
    renderDebate(state);
    updateButtons();
    if (state.status === 'done') $('result').scrollIntoView({ behavior: 'smooth' });
    if (state.status === 'awaiting_user') { $('questions-card').scrollIntoView({ behavior: 'smooth' }); $('q-list').querySelector('textarea')?.focus(); }
  }
}

async function archiveIfPaused() {
  if (live && !running && (live.status === 'paused' || live.status === 'awaiting_user')) {
    live.status = 'stopped'; live.error = null;
    await store.archive(live);
    await renderPast();
  }
}

// ---------- settings ----------
function fillSettingsForm() {
  const f = $('settings');
  for (const k of ['maxRounds', 'chatMode', 'tag', 'summarizer', 'timeoutMin']) f[k].value = settings[k];
  f.stepMode.checked = settings.stepMode;
  f.questionRounds.value = settings.questionRounds;
  for (const k of ['opening', 'critique', 'summary']) f[k].value = settings.prompts[k];
}

// Only one control page may drive debates: a second one would run a second engine on the same chats.
function holdEngineLock() {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise(res => navigator.locks.request('ai-fight-engine', { ifAvailable: true }, lock => {
    res(!!lock);
    return lock ? new Promise(() => {}) : undefined; // keep it while this page is open
  }));
}

async function init() {
  $('version').textContent = 'v' + chrome.runtime.getManifest().version;
  if (!(await holdEngineLock())) {
    document.querySelector('main').replaceWith(el('div', { class: 'lock-banner', textContent: 'AI Fight is already open in another tab or window. Use that one (click the toolbar icon to bring it up), and close this tab.' }));
    return;
  }
  settings = await store.loadSettings();
  fillSettingsForm();
  await renderPast();

  const saved = await store.loadCurrent();
  if (saved && (saved.status === 'running' || saved.status === 'paused')) {
    saved.status = 'paused';
    saved.error ??= { side: null, code: 'INTERRUPTED', message: 'The control page was closed while the debate ran.' };
    live = saved;
    setStatus('paused');
    renderDebate(saved);
  } else if (saved?.status === 'awaiting_user') {
    live = saved;
    setStatus('awaiting_user');
    renderDebate(saved);
  }

  $('question').addEventListener('input', updateButtons);
  $('question').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !$('btn-start').disabled) $('btn-start').click(); });
  $('btn-start').addEventListener('click', () => (chatsView().button === 'open' ? openNewChats() : startDebate()));
  for (const b of $('chats').querySelectorAll('button[data-side]')) b.addEventListener('click', () => showWindow(b.dataset.side));
  // the panel reads the chats every 2 s while this page is visible and no debate runs; at once when it comes back
  setInterval(() => { if (chats.open && !running && document.visibilityState === 'visible') readChats(); }, READ_EVERY_MS);
  document.addEventListener('visibilitychange', () => { if (chats.open && !running && document.visibilityState === 'visible') readChats(); });
  $('btn-stop').addEventListener('click', () => {
    stopRequested = true; $('btn-stop').disabled = true;
    log('Will stop when the current replies arrive, then ask for the final answer.');
    if (nextResolver) { const r = nextResolver; nextResolver = null; updateButtons(); r(); } // step mode: stop now
  });
  $('btn-abort-run').addEventListener('click', () => {
    if (!confirm('Abort now? The replies so far are kept in Past debates, but there will be no final answer.')) return;
    abortRequested = true; log('Aborting…');
    if (nextResolver) { stopRequested = true; const r = nextResolver; nextResolver = null; r(); }
  });
  $('btn-next').addEventListener('click', () => { const r = nextResolver; nextResolver = null; updateButtons(); signal('running', ''); r?.(); });
  $('btn-resume').addEventListener('click', () => { if (live?.status === 'paused' && !running && !starting && !chats.opening) drive(live); });
  // Each chat gets only its own answer; an empty box means "assume".
  const answer = skipAll => {
    if (!live || running || starting || live.status !== 'awaiting_user') return;
    const answers = {};
    if (!skipAll) for (const t of $('q-list').querySelectorAll('textarea')) answers[t.dataset.side] = t.value.trim();
    answerQuestions(live, answers);
    $('q-list').dataset.key = '';
    const sent = Object.entries(answers).filter(([, v]) => v).map(([sd]) => LABEL[sd]);
    log(sent.length ? `Answers sent to ${sent.join(' and ')}.` : 'Skipped the questions: they will assume.');
    drive(live);
  };
  $('btn-answer').addEventListener('click', () => answer(false));
  $('btn-skip').addEventListener('click', () => answer(true));
  $('q-list').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) answer(false); });
  $('btn-abort').addEventListener('click', async () => {
    if (!live || running) return;
    live.status = 'stopped'; live.error = null;
    await store.archive(live); await renderPast();
    setStatus('stopped'); signal('stopped', ''); renderDebate(live); updateButtons();
  });
  $('btn-show-window').addEventListener('click', () => live?.error?.side && showWindow(live.error.side));
  $('btn-continue').addEventListener('click', async () => {
    if (running || starting || chats.open || chats.opening || !viewed) return;
    starting = true;
    try {
      const n = Math.min(10, Math.max(1, Number($('continue-n').value) || 1));
      const state = viewed;
      if (live !== state) await archiveIfPaused(); // a paused debate must not be overwritten
      continueDebate(state, n);
      await store.deletePast(state.id);
      await renderPast();
      log(`Continuing for ${n} more round${n === 1 ? '' : 's'}.`);
      drive(state);
    } finally { starting = false; }
  });
  $('btn-copy-answer').addEventListener('click', () => viewed?.summary?.text && copy(viewed.summary.text, 'Answer copied.'));
  $('btn-copy-md').addEventListener('click', () => viewed && copy(toMarkdown(viewed), 'Copied as Markdown.'));
  $('btn-dl-md').addEventListener('click', () => viewed && download(reportFileName(viewed, 'md'), toMarkdown(viewed), 'text/markdown'));
  $('btn-dl-html').addEventListener('click', () => viewed && download(reportFileName(viewed, 'html'), toHtmlReport(viewed), 'text/html'));
  $('btn-clear-past').addEventListener('click', async () => {
    if (!confirm('Delete all past debates?')) return;
    await store.clearPast();
    if (viewed && viewed !== live) { viewed = null; $('result').hidden = true; }
    renderPast();
  });
  $('settings').addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = ev.target;
    settings = await store.saveSettings({
      maxRounds: f.maxRounds.value, chatMode: f.chatMode.value, tag: f.tag.value, summarizer: f.summarizer.value,
      stepMode: f.stepMode.checked, timeoutMin: f.timeoutMin.value, questionRounds: f.questionRounds.value,
      prompts: { opening: f.opening.value, critique: f.critique.value, summary: f.summary.value },
    });
    fillSettingsForm(); updateButtons();
    const p = settings.prompts, problems = [];
    if (!/STATUS: AGREED/.test(p.critique)) problems.push('"Each round" no longer asks for STATUS: AGREED, so debates can never agree');
    if (!p.critique.includes('{{opponent}}')) problems.push('"Each round" has no {{opponent}}, so the other reply is added at the end');
    flash('settings-note', problems.length ? 'Saved, but: ' + problems.join('; ') + '.' : 'Saved.', problems.length ? 10000 : 2500);
  });
  $('btn-reset-prompts').addEventListener('click', () => {
    const f = $('settings');
    for (const k of ['opening', 'critique', 'summary']) f[k].value = DEFAULT_PROMPTS[k];
    flash('settings-note', 'Defaults restored. Click Save to keep them.');
  });
  window.addEventListener('beforeunload', e => { if (running) { e.preventDefault(); e.returnValue = ''; } });
  updateButtons();
}

init();
