# Chats Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Open and check both chats (settings read from the pages) under the question box before anything is sent; Start sends into exactly those chats.

**Architecture:** Each adapter gets a read-only `setup()` op. A new pure module `src/chats.js` turns reads into what the panel shows (rows, problems, main button), so the logic is unit-tested without a DOM. `engine.js` gets `openChats()` (preflight + new chats, outside `runDebate`); `ui.js` wires the panel, polling and the one main button. The engine keeps opening chats itself only for debates saved before this change (`chatsReady` false).

**Tech Stack:** Chrome MV3 extension, plain ES modules, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-11-get-ready-design.md`

## Global Constraints

- Nothing is ever sent to either AI before Start; Start never navigates a chat.
- The extension never changes a chat setting; it only reads.
- Chats are opened only by the "Open new chats" click, never automatically.
- Copy (exact):
  - Main button: `Open new chats` / `Start debate`.
  - Panel help: `To change a setting, click Show and change it in that chat; this list updates by itself. Don't minimise these windows. Personalized is one setting for your whole ChatGPT account: if you change it in any ChatGPT window, it changes here too.`
  - Not opened: `Not opened yet.` Opening: `Opening…`
  - Problems: `couldn't read, check in the window` (after 3 failed reads in a row), `not temporary`, `not a new chat any more`.
  - Idle status chip: `no debate running`.
  - Confirm when a debate is paused/waiting: `Open new chats? This ends the paused debate; it stays in Past debates.`
- Polling: every 2000 ms while the page is visible, chats are open and no debate runs; plus one read when the page becomes visible.
- Version 0.6.0.

## Review Focus

1. A chat window closed or navigated by the user after opening → the row shows `not a new chat any more`, Start is blocked until Open new chats, and nothing goes to the warnings box (Task 2 test `a closed tab blocks start`).
2. The user sends a message by hand in a work chat after opening → `fresh: false` → Start blocked with `not a new chat any more` (Task 2 test).
3. Clicking Start twice fast, or Open new chats while opening → only one action runs (Task 4: `starting`/`opening` guards).
4. A paused debate exists and the user clicks Open new chats → confirm first; Cancel leaves the paused debate untouched (Task 4).
5. A debate saved before 0.6.0 (`chatsReady: false`) still opens its chats on Resume as before (Task 3 test).

---

### Task 1: Adapter `setup()` read-outs

**Files:**
- Modify: `extension/adapters/chatgpt.js` (selectors block + new op, register it)
- Modify: `extension/adapters/gemini.js` (selectors block + new op, register it)
- Test: `tests/chatgpt-adapter.test.js` (extend), `tests/gemini-adapter.test.js` (new, reuse the fake `el()`/loader approach; move the helpers to `tests/fakedom.js` and import them in both)

**Interfaces:**
- Produces: adapter op `setup()` → `{ items: Array<{ name: string, value: string|null }>, temporary: boolean, fresh: boolean }`. `value: null` = couldn't read. `fresh` = no user message in the chat.
  - ChatGPT items: `{ name: 'Personalized', value: 'Personalized'|'Unpersonalized'|null }` (only when temporary), `{ name: 'Think', value: 'on'|'off'|null }` (from the button whose text is `Think`, `aria-pressed`).
  - Gemini items: `{ name: 'Mode', value: <mode>|null }` from `[data-test-id="bard-mode-menu-button"]`: `aria-label` `/currently (.+)$/i`, else its trimmed text.

- [ ] **Step 1: Write failing tests**
  - `chatgpt setup reads Personalized and Think`: fake page with a button text `Unpersonalized` and a button text `Think` with `aria-pressed="true"`, location `?temporary-chat=true`, no user turns → `{ items: [{name:'Personalized',value:'Unpersonalized'},{name:'Think',value:'on'}], temporary: true, fresh: true }`.
  - `chatgpt setup says null when a control is missing`: no Think button → Think `value: null`.
  - `chatgpt setup is not fresh after a message`: one user turn → `fresh: false`.
  - `gemini setup reads the mode`: button `data-test-id="bard-mode-menu-button"` with `aria-label="Open mode picker, currently Pro"` → `{ name: 'Mode', value: 'Pro' }`.
- [ ] **Step 2:** `node --test tests/chatgpt-adapter.test.js tests/gemini-adapter.test.js` → FAIL (`setup` is not a function).
- [ ] **Step 3:** Implement `setup()` in both adapters; selectors go in each file's `S` block (`personal: /^(un)?personali[sz]ed$/i`, `think: /^think$/i`, `modeBtn: '[data-test-id="bard-mode-menu-button"]'`).
- [ ] **Step 4:** run the two files → PASS; `npm test` → all pass.
- [ ] **Step 5:** commit `feat: adapters read each chat's setup (Personalized, Think, Gemini mode)`.

### Task 2: `src/chats.js` — what the panel shows

**Files:**
- Create: `extension/src/chats.js`
- Test: `tests/chats.test.js`

**Interfaces:**
- Consumes: Task 1's `setup()` result shape.
- Produces:
  - `mergeRead(prev, result)` → `{ items, temporary, fresh, fails, ok }`. `result` is a `setup()` result or an `Error`/`{ error }`. On error: keep `prev`'s items/temporary/fresh, `fails = (prev?.fails ?? 0) + 1`; `ok = fails < 3`. On success: `fails = 0`, `ok = true`. An error whose `code` is `NO_TAB` or `NAVIGATED` sets `fresh: false` at once.
  - `setupText(items)` → `'Unpersonalized · Think off'` style: Personalized shows its value; Think shows `Think on|off`; Mode shows `Mode: <v>`; a `null` value shows `<name>: ?`.
  - `panelView({ open, opening, reads, question, running, wantTemporary })` → `{ button: 'open'|'start', enabled: boolean, hint: string, rows: { chatgpt: { text, problem }, gemini: { text, problem } } }`.
    - not `open` → rows text `Not opened yet.` (or `Opening…` when `opening`), button `open`, enabled `!running && !opening`.
    - `open`: row text = `setupText(items)` + (` · Temporary` | ` · Normal chat`); `problem` = first of: `not a new chat any more` (`!fresh`), `couldn't read, check in the window` (`!ok`), `not temporary` (`wantTemporary && !temporary`), else `''`.
    - button `start` when both reads exist and both `fresh`, else `open`. `start` enabled when `question.trim()` and `!running`; hint `Type your question, then Start` when the question is empty; when a chat isn't fresh: hint `<Site> isn't a new chat any more: Open new chats`.
  - `setupSummary(reads)` → `{ chatgpt: string, gemini: string }` (the row texts), stored on the debate at Start.

- [ ] **Step 1: Write failing tests** for each rule above, with these names: `three failed reads before "couldn't read"`, `a closed tab blocks start`, `a used chat blocks start with a hint`, `not temporary is shown but does not block`, `empty question: start disabled with hint`, `not opened: open button, enabled unless running`, `setupText formats items`.
- [ ] **Step 2:** `node --test tests/chats.test.js` → FAIL (module missing).
- [ ] **Step 3:** implement `extension/src/chats.js` (pure, no chrome/DOM).
- [ ] **Step 4:** `node --test tests/chats.test.js` → PASS; `npm test` → all pass.
- [ ] **Step 5:** commit `feat: chats panel logic (read merging, rows, main button)`.

### Task 3: Engine — open chats outside the debate

**Files:**
- Modify: `extension/src/engine.js` (`createDebate`, new `openChats`)
- Test: `tests/engine.test.js` (extend)

**Interfaces:**
- Produces:
  - `export async function openChats(sides, { temporary })` → resolves when both are preflighted and on a new chat; throws the first `AifError` (with `.side`). Order: preflight both, then `newChat` both in parallel.
  - `createDebate(question, settings, { chatsReady = false, setup = null } = {})` → state with `chatsReady` and `setup` set.
- Consumes: existing `sides[sd].preflight()`, `sides[sd].newChat({ temporary })`.

- [ ] **Step 1: Write failing tests**
  - `openChats preflights then opens both`: two `fakeSide`s → each `preflights === 1`, `newChats` = `[{ temporary: true }]`.
  - `openChats stops at a preflight error and opens nothing`: chatgpt `preflightError = new AifError('LOGGED_OUT','x','chatgpt')` → rejects with code `LOGGED_OUT`; both `newChats` empty.
  - `a debate created with chatsReady never opens chats`: `createDebate('Q', s, { chatsReady: true, setup: {chatgpt:'a',gemini:'b'} })`, `runDebate` to done → both `newChats` empty; `state.setup.chatgpt === 'a'`.
  - `a debate saved before 0.6 still opens its chats`: `createDebate('Q', s)` (chatsReady false) → both `newChats.length === 1`.
- [ ] **Step 2:** `node --test tests/engine.test.js` → the new tests FAIL.
- [ ] **Step 3:** implement both in `engine.js`.
- [ ] **Step 4:** `npm test` → all pass.
- [ ] **Step 5:** commit `feat: open chats before the debate; a debate can start on chats already opened`.

### Task 4: Control page — Chats panel, one main button, polling

**Files:**
- Modify: `extension/control.html` (panel inside the Ask card, between the textarea and the button row: `#chats` with two `.side` rows `#c-chatgpt` / `#c-gemini`, each with a `.what` span and a `Show` button `data-side`; `#chats-help` with the panel help copy; `#chats-hint`)
- Modify: `extension/control.css` (reuse `.side`; `.side.problem .what { color: var(--warn) }`)
- Modify: `extension/src/ui.js`
- Modify: `extension/src/transcript.js` (show `state.setup` in reports)
- Test: `tests/report.test.js` (extend)

**Interfaces:**
- Consumes: `openChats`, `createDebate(q, settings, { chatsReady, setup })` (Task 3); `mergeRead`, `panelView`, `setupSummary` (Task 2); transport op `setup` (Task 1).
- Produces (ui.js internals): `makeSides(timeoutMin)` (factored out of `drive`, used by `drive` and opening); module state `chats = { open: false, opening: false, reads: { chatgpt: null, gemini: null } }`; `renderChats()` (applies `panelView` to the DOM and to `#btn-start`'s label/enabled); `readChats()` (calls `setup` on both via transport, `mergeRead`, `renderChats`).

- [ ] **Step 1: Write failing test** `report shows the chats setup`: a done state with `setup: { chatgpt: 'Unpersonalized · Think off · Temporary', gemini: 'Mode: Pro · Temporary' }` → `toMarkdown` contains `**Chats:** ChatGPT: Unpersonalized · Think off · Temporary; Gemini: Mode: Pro · Temporary` and `toHtmlReport` contains the same text (escaped). A state without `setup` shows no Chats line.
- [ ] **Step 2:** `node --test tests/report.test.js` → FAIL.
- [ ] **Step 3:** `transcript.js`: `setupLine(state)` → that string or `''`; add it under **Result** in both reports.
- [ ] **Step 4:** `ui.js`:
  - `#btn-start` click: if `panelView(...).button === 'open'` → open flow, else start flow. Ctrl+Enter clicks it when enabled.
  - Open flow (guard `chats.opening || running || starting`): if `live` is paused/awaiting_user → `confirm(<copy>)`, cancel = do nothing, else `archiveIfPaused()`; `chats.opening = true`; `tabs = await ensureWorkWindows(...)`; `await openChats(makeSides(settings.timeoutMin), { temporary: settings.chatMode === 'temporary' })`; on error `warn(friendly(e), true)` and `chats.open = false`; on success `chats.open = true`, reads reset, `readChats()`; finally `chats.opening = false`; bring the control page forward (`chrome.windows.getCurrent` → `chrome.windows.update(id, { focused: true })`).
  - Start flow (guard `starting`): `await readChats()`; if `panelView` no longer says enabled `start` → stop (row shows why); else `state = createDebate(q, settings, { chatsReady: true, setup: setupSummary(chats.reads) })`, `chats.open = false`, `drive(state)`.
  - `drive`: use `makeSides`; unchanged otherwise (it still calls `ensureWorkWindows`, which does not navigate).
  - Polling: `setInterval(() => { if (chats.open && !running && document.visibilityState === 'visible') readChats(); }, 2000)`; `visibilitychange` → `readChats()` when visible and open. Reads go through `createTransport(sd, ...)` op `'setup'`; errors are passed to `mergeRead`, never to `warn`.
  - Show buttons: focus that tab's window (`state: 'normal'`, `focused: true`), as `#btn-show-window` does.
  - `renderContinue`: also hidden when `chats.open`.
  - `setStatus`: `idle` → `no debate running`; `control.html` initial chip text too.
  - The panel is hidden while `running` (the board shows instead).
- [ ] **Step 5:** `npm test` → all pass; `node --check` passes on every changed file (pre-commit hook).
- [ ] **Step 6:** commit `feat: 0.6.0 — Chats panel: open and check both chats before starting`, with `manifest.json` 0.6.0, CHANGELOG entry, README "How to use" updated to the new flow (Open new chats → check → Start debate).

### Task 5: Live verification (debug Brave, short)

Not code; the owner asked that runs stay short.

- [ ] **Step 1:** `tools/sync.sh`; reload the extension in the debug Brave; open the control page.
- [ ] **Step 2 (sends nothing):** Open new chats → both rows show real values; the control page comes back to the front; switch Think on in ChatGPT and change Gemini's mode by hand via CDP clicks → rows update within ~2 s; send nothing.
- [ ] **Step 3 (sends nothing):** navigate one work tab to an existing chat (not new) → that row shows `not a new chat any more` and the button reads Open new chats; Open new chats again → both rows fine.
- [ ] **Step 4 (short debate):** Settings max rounds 1, question rounds 0; a one-line question; Start → the opening goes into the same chat URLs that were shown (check tab URLs before/after: no new navigation before the send), debate completes; report shows the Chats line.
- [ ] **Step 5:** restore the owner's Think/mode choices to what they were before Step 2.
