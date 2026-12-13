# AI Fight Extension Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Brave (Windows) MV3 extension that makes the owner's own logged-in ChatGPT and Gemini tabs debate a question until they agree (confirmed), then shows a plain-English verdict.

**Architecture:** A control page (extension tab) runs a pure-JS debate engine. The engine talks to two "sides". Each side is a driver that polls a per-site content adapter through `chrome.tabs.sendMessage`. The engine, prompts, status parsing, storage and driver logic are plain ES modules, unit-tested in Node with fakes. Only the two adapter files touch the sites' pages; they're verified live through the DevTools kit in `tools/live-test/`.

**Tech Stack:** Plain JavaScript (ES modules, no build step, no npm dependencies), Manifest V3, Node 20 `node --test`, PowerShell + DevTools (CDP) for live checks.

**Spec:** `docs/design.md` (read it in full first, especially "Debate flow", "Adapter rules" and "Notes for the builder").

## Global Constraints

- No paid APIs, no network calls other than the two sites' own pages.
- No npm dependencies. Tests run with `node --test tests/` (Node 20 in WSL).
- Manifest V3. Host permissions only `https://chatgpt.com/*` and `https://gemini.google.com/*`.
- Everything page-specific lives in `extension/adapters/chatgpt.js` or `extension/adapters/gemini.js`, with selectors in a labelled block at the top.
- Replies are rendered with `textContent` only, never `innerHTML`.
- Defaults: max rounds 3 (range 1–10), chat mode `temporary`, tag `[AIF]`, summary writer `chatgpt`, step mode off, reply timeout 10 min, poll every 2 s, "stable" = unchanged for 3 s, resume compares the first 200 normalised characters.
- Agreement = both sides `STATUS: AGREED` in **two consecutive critique rounds**. Missing or garbled STATUS = DISPUTED.
- Last 20 finished debates are archived.
- Windows extension folder: `%USERPROFILE%\ai-fight\extension` (WSL: `/mnt/c/Users/<you>/ai-fight/extension`).
- Debate Brave: `"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe" --user-data-dir=%USERPROFILE%\BraveAIFight --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling`. Add `--remote-debugging-port=9333` **only** for live tests, then close Brave.
- Run Windows programs via `tools/live-test/ps.sh` (WSL interop workaround). Never change the machine's configuration.
- No git repository exists, and the owner hasn't asked for commits. Each task ends with a checkpoint (all tests green) instead of a commit.
- Every live test message spends allowance and (in normal mode) leaves a chat. Use temporary chats and short questions for live checks.

## Review Focus

1. **Huge or multi-line relayed text** (a 20k-character reply with code blocks and newlines). Expected: it arrives in the input box intact and is sent once. If the site refuses it, the result is a named error, not a hang. Test: Task 6 and Task 7 live step "send multi-line 8k text, verify `userCount`+1 and the length matches".
2. **The owner touches a work window mid-debate** (types, opens another chat). Expected: the driver notices that our message isn't the last user message, or that the URL changed, and pauses with `INPUT_MISMATCH` / `NAVIGATED`. It must never read the wrong reply. Test: Task 5 `ask() throws INPUT_MISMATCH when last user text differs after send`.
3. **Two control pages open at once** (clicking the toolbar icon twice). Expected: the second click focuses the existing control tab, so two engines never drive the same tabs. Test: Task 8 manual step.
4. **Window minimised or hidden while waiting.** Expected: a visible "paused: X window hidden" warning once per episode, and the debate continues on its own when visible again. Test: Task 5 `ask() emits HIDDEN warning once and still completes`.
5. **A reply mentioning "STATUS: AGREED" mid-text, or a SOURCES list after STATUS.** Expected: only the reply's own last non-empty line counts. Sources are carried separately and never parsed for STATUS. Test: Task 1 status tests plus Task 4 `relay text appends SOURCES after status`.

---

### Task 1: Project scaffold and STATUS parser

**Files:**
- Create: `package.json`, `extension/src/status.js`, `tests/status.test.js`

**Interfaces:**
- Produces: `parseStatus(text: string) -> { kind: 'AGREED'|'DISPUTED'|'OPEN', claims: string|null, missing: boolean }`

- [ ] **Step 1: Create `package.json`** with `{"name":"ai-fight","private":true,"type":"module","scripts":{"test":"node --test tests/"}}`.
- [ ] **Step 2: Write the failing tests** in `tests/status.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStatus } from '../extension/src/status.js';

test('plain AGREED on last line', () => assert.deepEqual(parseStatus('ANSWER: x\nSTATUS: AGREED'), { kind: 'AGREED', claims: null, missing: false }));
test('DISPUTED with claims', () => assert.deepEqual(parseStatus('…\nSTATUS: DISPUTED: 2, 4'), { kind: 'DISPUTED', claims: '2, 4', missing: false }));
test('OPEN', () => assert.equal(parseStatus('STATUS: OPEN').kind, 'OPEN'));
test('tolerant: markdown, case, spaces, trailing blank lines', () => {
  assert.equal(parseStatus('x\n**status:  agreed**\n\n  \n').kind, 'AGREED');
  assert.equal(parseStatus('x\n`STATUS: AGREED`').kind, 'AGREED');
  assert.equal(parseStatus('x\n_Status_: Disputed: 3').claims, '3');
});
test('only the last non-empty line counts', () => {
  assert.deepEqual(parseStatus('STATUS: AGREED\nmore text'), { kind: 'DISPUTED', claims: null, missing: true });
});
test('missing or empty → DISPUTED missing', () => {
  assert.deepEqual(parseStatus(''), { kind: 'DISPUTED', claims: null, missing: true });
  assert.equal(parseStatus('STATUS: MAYBE').missing, true);
});
```

- [ ] **Step 3: Run** `npm test`. Expected: it FAILS because the module isn't found.
- [ ] **Step 4: Implement `parseStatus`** in `extension/src/status.js`. Take the last non-empty line, strip `*`, `_` and backticks, collapse whitespace, and match `/^status\s*:\s*(agreed|disputed|open)\s*(?::\s*(.*))?$/i`. Claims are only for DISPUTED, and are `null` when empty.
- [ ] **Step 5: Run** `npm test`. Expected: all PASS.

### Task 2: Prompts and settings defaults

**Files:**
- Create: `extension/src/prompts.js`, `tests/prompts.test.js`

**Interfaces:**
- Produces:
  - `DEFAULT_PROMPTS: { opening: string, critique: string, summary: string }`. These are the spec's three texts, with placeholders `{{question}}`, `{{opponent}}`, `{{outcome}}`. The opening text **drops** the leading `[AIF] ` (the tag is added by `buildOpening`).
  - `DEFAULT_SETTINGS: { maxRounds: 3, chatMode: 'temporary', tag: '[AIF]', summarizer: 'chatgpt', stepMode: false, timeoutMin: 10, prompts: DEFAULT_PROMPTS }`
  - `normalizeSettings(partial) -> Settings`: merges with defaults, clamps maxRounds to 1–10 and timeoutMin to 1–60, coerces summarizer to `'chatgpt'|'gemini'` and chatMode to `'temporary'|'normal'`. Missing prompt keys fall back per key.
  - `buildOpening(settings, question) -> string`. In normal mode it prefixes `` `${tag} Do not save anything from this chat to memory.\n\n` ``; in temporary mode there's no prefix.
  - `buildCritique(settings, opponentText) -> string`
  - `buildSummary(settings, opponentText, outcome: Outcome) -> string`
  - `outcomeText(outcome) -> string`, where `Outcome = { agreed: boolean, unconfirmed: boolean, rounds: number }`. Returns `"agreed after N rounds"`, `"agreed in the last round but not confirmed, after N rounds"` or `"no agreement after N rounds"`.

- [ ] **Step 1: Write failing tests** `tests/prompts.test.js`:
  - `normalizeSettings({maxRounds: 99}).maxRounds === 10`, `normalizeSettings({maxRounds: 0}).maxRounds === 1`, `normalizeSettings({summarizer:'x'}).summarizer === 'chatgpt'`, `normalizeSettings({prompts:{opening:'O {{question}}'}}).prompts.critique === DEFAULT_PROMPTS.critique`.
  - `buildOpening(normalizeSettings({}), 'Q?')` contains `'QUESTION: Q?'` and does not contain `'[AIF]'`.
  - `buildOpening(normalizeSettings({chatMode:'normal'}), 'Q?')` starts with `'[AIF] Do not save anything from this chat to memory.'`.
  - `buildCritique(s, 'THEIR REPLY')` ends with `'OTHER AI:\nTHEIR REPLY'`.
  - `buildSummary(s, 'R', {agreed:false, unconfirmed:false, rounds:3})` contains `'no agreement after 3 rounds'`. The `unconfirmed` and `agreed` variants match `outcomeText`.
  - A placeholder in a user-edited prompt that is missing (e.g. a critique without `{{opponent}}`) means the opponent text is **appended** as `\n\nOTHER AI:\n…`, so a bad edit can't silently drop the relay.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** `extension/src/prompts.js`. Use the spec texts verbatim, with only the placeholders substituted.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.

### Task 3: Storage and transcript

**Files:**
- Create: `extension/src/storage.js`, `extension/src/transcript.js`, `tests/storage.test.js`, `tests/transcript.test.js`

**Interfaces:**
- Consumes: `normalizeSettings` (Task 2).
- Produces:
  - `createStore(area)`, where `area` has the `chrome.storage.local` promise API (`get(keys) -> Promise<obj>`, `set(obj) -> Promise`, `remove(keys) -> Promise`). It returns `{ loadSettings(), saveSettings(s), loadCurrent(), saveCurrent(state), clearCurrent(), archive(state), listPast() }`. Keys: `settings`, `current`, `past`. `archive` puts the debate first in `past`, removes any older entry with the same `id`, keeps 20, and clears `current`.
  - `toMarkdown(state: DebateState) -> string`: the question, outcome line, verdict, then `## Round N` sections with `### ChatGPT` / `### Gemini` replies (and a `SOURCES:` list if any). Round 0 is titled "Opening".

- [ ] **Step 1: Write failing tests.** Use a fake area backed by a `Map`.
  - `loadSettings()` with empty storage deep-equals `DEFAULT_SETTINGS`.
  - After archiving 25 debates with ids `d0..d24`, `listPast()` has length 20 and `[0].id === 'd24'`.
  - Archiving the same id twice keeps one entry.
  - `archive` clears `current`.
  - `toMarkdown` of a fixture state with 1 critique round contains `'## Opening'`, `'## Round 1'`, `'### Gemini'`, the verdict text, and `'SOURCES:\n- https://a.example'`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement both modules.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.

### Task 4: Debate engine

**Files:**
- Create: `extension/src/engine.js`, `tests/engine.test.js`, `tests/fakes.js`

**Interfaces:**
- Consumes: `parseStatus` (Task 1), `buildOpening/buildCritique/buildSummary` (Task 2).
- Produces:
  - `SIDES = ['chatgpt', 'gemini']`
  - `class AifError extends Error { constructor(code: string, message: string, side?: string) }`. Codes: `LOGGED_OUT`, `LIMIT`, `CAPTCHA`, `NOT_FOUND`, `TIMEOUT`, `INPUT_MISMATCH`, `NAVIGATED`, `NO_TEMPORARY`, `NO_TAB`, `MINIMISED`.
  - `createDebate(question: string, settings: Settings) -> DebateState`
    ```
    DebateState = { id, createdAt, question, settings,
      status: 'running'|'paused'|'stopped'|'done',
      chatsReady: boolean,
      rounds: Array<{ chatgpt: Msg|null, gemini: Msg|null }>,   // index 0 = opening
      pending: { chatgpt: string|null, gemini: string|null },     // prompt sent, reply not yet stored
      agreedStreak: number,
      outcome: Outcome|null,
      summary: { side, prompt, text, pending: boolean }|null,
      error: { side, code, message }|null,
      warnings: string[] }
    Msg = { prompt, text, sources: string[], status: { kind, claims, missing } }
    ```
  - `relayText(msg: Msg) -> string`: `msg.text`, plus `\n\nSOURCES:\n- url` lines when there are sources.
  - `async runDebate(state, sides, hooks) -> DebateState`
    - `sides`: `{ chatgpt: Side, gemini: Side }`. `Side = { preflight(): Promise<void>, newChat({temporary}): Promise<void>, ask(prompt, {resume}): Promise<{text, sources}>, tagChat(tag): Promise<void> }`. These methods throw `AifError`.
    - `hooks`: `{ save(state): Promise, archive(state): Promise, onEvent(evt: {type, side?, round?, message?}): void, shouldStop(): boolean, waitForNext(): Promise<void> }`

- [ ] **Step 1: Write `tests/fakes.js`.**
  - `fakeSide(name, script)`: `script` is an array of reply texts or `AifError` instances, consumed in order by `ask`. It records every `ask(prompt, opts)` call in `.calls`, and every `newChat` / `tagChat` / `preflight` call.
  - `fakeHooks({stopAfterRound, stepMode})`: records saves, events and archives. `shouldStop` returns true once the given round has completed.
- [ ] **Step 2: Write failing tests** in `tests/engine.test.js`. Replies are built with a helper `r(status)`, which returns `"ANSWER: x\nSTATUS: " + status`.
  - `agrees only after two consecutive AGREED rounds`. Both scripts are `[OPEN, DISPUTED: 1, AGREED, AGREED, (summary text)]`, with maxRounds 5. Result: `outcome = {agreed:true, unconfirmed:false, rounds:3}`, status `'done'`, summary from `chatgpt` (default), and `rounds.length === 4`.
  - `single AGREED round does not stop`: `[OPEN, AGREED, DISPUTED: 2, AGREED, AGREED, S]` gives `rounds === 4`.
  - `max rounds reached, unconfirmed agreement`: with maxRounds 2 and scripts `[OPEN, DISPUTED, AGREED, S]`, the outcome is `{agreed:false, unconfirmed:true, rounds:2}`, and the summary prompt contains `'not confirmed'`.
  - `summary goes to the chosen side`: with `summarizer:'gemini'`, gemini's last `ask` prompt contains `'The debate is over'`, and chatgpt received no summary prompt.
  - `critique relays the opponent's previous reply`: chatgpt's round-1 prompt contains gemini's opening text, and vice versa.
  - `relay text appends SOURCES after status`: a gemini reply with sources `['https://a.example']` appears in chatgpt's next prompt as `…STATUS: OPEN\n\nSOURCES:\n- https://a.example`. Gemini's own parsed status is still OPEN.
  - `error pauses and keeps the other side's reply`: gemini's round-1 entry is `new AifError('LIMIT','limit')`. Result: `status==='paused'`, `error.side==='gemini'`, `rounds[1].chatgpt` stored, `pending.gemini` non-null.
  - `resume re-asks only the failed side, with resume flag`: after the pause above, change gemini's script to succeed and call `runDebate` again on the same state. Chatgpt receives **no** new round-1 ask. Gemini's next ask has `opts.resume === true` and the same prompt as before.
  - `stop after a round`: with `shouldStop` true after round 1, `status==='stopped'`, there's no summary, and `archive` is called once.
  - `step mode waits before each critique round`: `waitForNext` is called exactly `critiqueRoundsRun` times.
  - `normal mode tags both chats; tag failure is a warning`: chatgpt's `tagChat` throws, and `warnings.length === 1`, `status==='done'`. In temporary mode `tagChat` is never called.
  - `newChat called once per side with temporary flag`: `{temporary:true}` by default, and it isn't called again on resume once `chatsReady`.
  - `preflight failure stops before any ask`: `status==='paused'`, `error.code==='LOGGED_OUT'`, and there are no ask calls.
  - `save is called after every stored reply`: number of saves ≥ number of replies.
- [ ] **Step 3: Run** `npm test`. Expected: FAIL.
- [ ] **Step 4: Implement `engine.js`.** The algorithm (the order matters for resume):

```
runDebate(state, sides, hooks):
  state.status = 'running'; state.error = null; save
  try both preflight()                       → on AifError: pause(side) and return
  if !chatsReady: both newChat({temporary: chatMode==='temporary'}); chatsReady = true; save
  round 0 (opening) if rounds[0] incomplete:  askRound(0, side => buildOpening(settings, question))
  r = rounds.length (or the incomplete round index)
  while outcome not set:
    critiqueRounds = rounds.length - 1
    if agreedStreak >= 2 → outcome {agreed:true, unconfirmed:false, rounds:critiqueRounds}; break
    if critiqueRounds >= maxRounds → outcome {agreed:false, unconfirmed: agreedStreak===1, rounds:critiqueRounds}; break
    if shouldStop() → status 'stopped'; archive; return
    if stepMode → await waitForNext()
    askRound(critiqueRounds+1, side => buildCritique(settings, relayText(rounds[prev][other(side)])))
    update agreedStreak: both AGREED → +1 else 0
  summary (skip if summary.text set): ask summarizer buildSummary(settings, relayText(lastRound[other(summarizer)]), outcome)
  normal mode: tagChat(tag) on each side; AifError → push warning
  status 'done'; archive; return

askRound(i, promptFor): for each side whose rounds[i][side] is null, in parallel:
  prompt = pending[side] ?? promptFor(side); resume = pending[side] != null
  pending[side] = prompt; save
  reply = await sides[side].ask(prompt, {resume}); rounds[i][side] = Msg; pending[side] = null; save; onEvent
  Promise.allSettled → if any rejected: status 'paused', error from first AifError (side set); save; return paused
```
Opening-round statuses are recorded but never count towards `agreedStreak`. A non-`AifError` exception is wrapped as `AifError('NOT_FOUND', err.message, side)`.

- [ ] **Step 5: Run** `npm test`. Expected: PASS.

### Task 5: Side driver (polling, stale-reply guard, resume)

**Files:**
- Create: `extension/src/side.js`, `extension/src/sites.js`, `tests/side.test.js`

**Interfaces:**
- Consumes: `AifError` (Task 4).
- Produces:
  - `SITES = { chatgpt: { label: 'ChatGPT', match: 'https://chatgpt.com/*', files: ['adapters/common.js','adapters/chatgpt.js'], newChatUrl: t => t ? 'https://chatgpt.com/?temporary-chat=true' : 'https://chatgpt.com/' }, gemini: { label: 'Gemini', match: 'https://gemini.google.com/*', files: ['adapters/common.js','adapters/gemini.js'], newChatUrl: () => 'https://gemini.google.com/app' } }`
  - `sameMessage(a: string, b: string) -> boolean`: collapses all whitespace, trims, and compares the first 200 characters.
  - `createSide({ name, transport, onWarning, timeoutMs, pollMs = 2000, stableMs = 3000, sleep, now }) -> Side` (the Side interface from Task 4).
  - `transport = { call(op, args) -> Promise<any>, navigate(url) -> Promise<void>, windowMinimised() -> Promise<boolean> }`. `call` rejects with `AifError` as the content script reports it. The real transport (Task 8) re-injects on a missing receiver; the fake doesn't need to.
  - Content op contract (implemented in Tasks 6–7):
    - `state() -> PageState`
      ```
      PageState = { url, visible, loggedIn, inputFound,
        blocker: null|'LIMIT'|'CAPTCHA'|'LOGGED_OUT', blockerText,
        generating, userCount, replyCount, lastUserText, lastReplyText,
        finishedControls, sources: string[], temporary, title }
      ```
    - `send({text}) -> {ok:true}`
    - `prepareChat({temporary}) -> {temporary:boolean}`
    - `tagChat({tag}) -> {ok:boolean, title}`

- [ ] **Step 1: Write failing tests** with a scripted fake transport (a list of `PageState`s returned by successive `state()` calls), a fake clock (`now` advanced by `sleep`) and `pollMs`/`stableMs` from the defaults:
  - `ask() sends once and returns the NEW reply, not the stale one`: the first state has `userCount:1, replyCount:1, lastReplyText:'OLD', generating:false, finishedControls:true`. After send, the states show `userCount:2`, then `replyCount:1` (stale), then `replyCount:2, generating:true`, then `replyCount:2, 'NEW', finished` twice across ≥3 s. Result `{text:'NEW'}`, and `send` was called once.
  - `ask() waits until text is stable for 3 s`: the finished flag is set but the text changes between polls, so the result is the final text.
  - `ask() throws INPUT_MISMATCH when last user text differs after send`.
  - `ask({resume:true}) does not send when the last user message already matches`: zero `send` calls, and it returns the reply.
  - `ask({resume:true}) sends when the last user message differs`.
  - `ask() throws TIMEOUT after timeoutMs`.
  - `ask() throws the blocker code`: a state with `blocker:'LIMIT'` throws `AifError` with code `LIMIT`.
  - `ask() emits HIDDEN warning once and still completes`: three hidden states then visible ones give exactly one `onWarning` call, and the result is returned.
  - `preflight() fails with MINIMISED / LOGGED_OUT / NOT_FOUND (no input)` for the matching states, and passes on a clean state.
  - `newChat({temporary:true})` navigates to `newChatUrl(true)`, polls until `state()` succeeds (≤ 30 s), calls `prepareChat`, and throws `NO_TEMPORARY` when it returns `{temporary:false}`.
  - `tagChat(tag)` calls `tagChat` and throws `NOT_FOUND` when `{ok:false}`.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement `side.js` and `sites.js`.** In `ask`: record `before = state.userCount`. Send, then poll ≤ 15 s for `userCount === before+1`. Check `sameMessage(lastUserText, prompt)`, otherwise throw INPUT_MISMATCH. Then poll until `replyCount >= target && !generating && finishedControls` and the text is unchanged for `stableMs`. A `url` change away from the chat (a different conversation path than right after send) throws `NAVIGATED`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.

### Task 6: Content adapters, part 1: shared code and Gemini (live)

**Files:**
- Create: `extension/adapters/common.js`, `extension/adapters/gemini.js`, `tools/live-test/adapter.sh`, `tools/live-test/brave-debug.sh`

**Interfaces:**
- Consumes: the content op contract (Task 5).
- Produces:
  - `common.js` (classic script, guarded by `if (!globalThis.__aifCommon)`) defines:
    - `globalThis.AIF = { textOf(el) -> string, sourcesOf(el) -> string[], insertText(editable, text) -> void, err(code, message) -> {__aifError, code, message}, register(site) }`
    - `register(site)` sets `globalThis.AIF_SITE = site`. If `chrome?.runtime?.onMessage` exists, it adds a listener for `{aif:true, op, args}` that replies `{ok:true, data}` or `{ok:false, code, message}`.
    - `sourcesOf` collects unique `http(s)` `href`s of `a[href]` inside the reply, excluding the site's own origin.
  - `gemini.js` calls `AIF.register({ state, send, prepareChat, tagChat })`, with a `SELECTORS` block at the top. Starting values come from design.md "Gemini page facts". User messages are `user-query`; replies are `model-response`.
  - `tools/live-test/brave-debug.sh start|stop` starts the debate Brave with `--remote-debugging-port=9333` (plus the throttling flags and `--load-extension=%USERPROFILE%\ai-fight\extension --disable-features=DisableLoadExtensionCommandLineSwitch` once the extension folder exists), or closes it via `Browser.close`.
  - `tools/live-test/adapter.sh <site> <op> [jsonArgs]` concatenates `common.js` + `<site>.js` + `` JSON.stringify(await AIF_SITE[op](args)) ``, evaluates it in the matching tab via `cdp.ps1`, and prints the JSON.

- [ ] **Step 1: Write `brave-debug.sh` and `adapter.sh`.** Verify with `brave-debug.sh start`, then `adapter.sh gemini state`. Expected: the JSON has `loggedIn:true, inputFound:true`.
- [ ] **Step 2: Implement `common.js` and `gemini.js`.** For `state()`: `visible` is `document.visibilityState==='visible'`. `generating` means a button with aria-label matching `/stop/i` is present. `finishedControls` means the last `model-response` contains the `Copy` / `Redo` buttons. `blocker` is detected from known limit / sign-in text. `temporary` comes from the temporary-chat indicator. `prepareChat({temporary})` clicks Gemini's "Temporary chat" control if asked, then verifies it.
- [ ] **Step 3: Live check: state on a fresh chat.** Navigate to `/app`, run `adapter.sh gemini prepareChat '{"temporary":true}'`, then `adapter.sh gemini state`. Expected: `temporary:true, userCount:0, replyCount:0`.
- [ ] **Step 4: Live check: send and finish.** Run `adapter.sh gemini send '{"text":"Reply with exactly: ANSWER: 4\nSTATUS: OPEN"}'`, then poll `state` every ~3 s. Expected: `userCount:1`, then `generating:true`, then `replyCount:1, generating:false, finishedControls:true`, with `lastReplyText` ending in `STATUS: OPEN`, and `lastUserText` matching the sent text.
- [ ] **Step 5: Live check: multi-line long text (Review Focus 1).** Send an ~8,000-character multi-line text that ends with "Reply only: OK". Expected: `userCount` goes up by 1, and `lastUserText` matches the first 200 normalised characters.
- [ ] **Step 6: Live check: sources.** Ask "Search the web: current UK base rate, cite source". Expected: `sources` is non-empty.
- [ ] **Step 7: Run `brave-debug.sh stop`.** Note each change of selectors in the `SELECTORS` block's comment with the date.

### Task 7: Content adapter, part 2: ChatGPT (live)

**Files:**
- Create: `extension/adapters/chatgpt.js`

**Interfaces:**
- Consumes: `common.js` (Task 6), the content op contract (Task 5).
- Produces: `chatgpt.js` calling `AIF.register({ state, send, prepareChat, tagChat })` with its own `SELECTORS` block.

- [ ] **Step 0: Prerequisite.** The owner has logged into ChatGPT in the debate Brave (ask them if `adapter.sh chatgpt state` shows `loggedIn:false`).
- [ ] **Step 1: Discover selectors live.** Use `cdp.ps1` with small inspection scripts: the input (ProseMirror `#prompt-textarea`, to be confirmed), the send button, the stop button, user and assistant message elements (`[data-message-author-role]`, to be confirmed), the temporary-chat indicator after loading `/?temporary-chat=true`, and the limit and logged-out texts.
- [ ] **Step 2: Implement `chatgpt.js`.** `prepareChat({temporary})` only verifies the temporary indicator, because the URL already requested it.
- [ ] **Step 3: Live checks.** Repeat Task 6 Steps 3–6 for `chatgpt`.
- [ ] **Step 4: Live check: background.** Run the send / finish check with the ChatGPT window fully covered by a maximised Notepad (as in the 2026-12-10 test). Expected: the reply finishes while covered. Record the result in design.md's table.
- [ ] **Step 5: Live check: `tagChat`** in normal mode on both sites. Expected: the title starts with `[AIF] `. Then delete those two test chats via the sites' UI, or tell the owner to delete them.
- [ ] **Step 6: Run `brave-debug.sh stop`.**

### Task 8: Extension shell, control page, sync, end-to-end

**Files:**
- Create: `extension/manifest.json`, `extension/src/background.js`, `extension/src/transport.js`, `extension/src/windows.js`, `extension/control.html`, `extension/control.css`, `extension/src/ui.js`, `tools/sync.sh`, `README.md`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `manifest.json`: MV3. Name "AI Fight", version `0.1.0`. Permissions `["storage","tabs","scripting"]`. Host permissions are the two sites. `background.service_worker: "src/background.js"`, `"type":"module"`. An `action` with title "AI Fight". No `content_scripts` key (injection on demand only).
  - `background.js`: `chrome.action.onClicked` focuses the existing `control.html` tab (query by URL), or else opens it in a new window (Review Focus 3).
  - `transport.js`: `createTransport(siteName, getTabId) -> transport`. `call` uses `chrome.tabs.sendMessage`; on "Receiving end does not exist" it runs `chrome.scripting.executeScript({target:{tabId}, files: SITES[site].files})` once and retries. `navigate` uses `chrome.tabs.update`, then waits for `status==='complete'`. `windowMinimised` checks `chrome.windows.get(tab.windowId).state === 'minimized'`.
  - `windows.js`: `ensureWorkWindows(store) -> { chatgpt: tabId, gemini: tabId }`. It reuses the saved tab ids if they still exist and are on the right site; otherwise it does `chrome.windows.create({url, focused:false, width:900, height:1000})`, **one window per site**, saves the ids, and sets `chrome.tabs.update(tabId, {autoDiscardable:false})`.
  - `ui.js` wires the control page:
    - question box (Start disabled when empty or when a debate is running), Start / Stop / Next round / Resume / Abort
    - live progress log (one line per event)
    - warnings area
    - verdict (status line, summary, collapsible transcript, "Copy as Markdown" via `toMarkdown`)
    - "Past debates" list (click shows it)
    - settings in a `<details>` (all settings, plus "Reset instructions to defaults")
    - a help line: "Keep the debate windows open: cover them or move them to another desktop. Don't minimise them (Win+D minimises everything)."
    - On load, if `loadCurrent()` returns a debate that isn't finished, it shows "Resume debate in progress" / "Discard".
    - All text goes in via `textContent`.
  - `tools/sync.sh`: `rsync -a --delete extension/ /mnt/c/Users/<you>/ai-fight/extension/`.
  - `README.md`: one-time setup (shortcut, logins, load unpacked from `%USERPROFILE%\ai-fight\extension` in the debate Brave via brave://extensions → Developer mode → Load unpacked), usage, the "never minimise" rule, and how to update (run `tools/sync.sh`, then click reload on the extension).

- [ ] **Step 1: Implement the files.** Run `npm test` (still green) and `tools/sync.sh`.
- [ ] **Step 2: Load the extension.** Run `brave-debug.sh start` (it uses `--load-extension`). Check the extension appears via `cdp.ps1 -Browser` `Target.getTargets` (a `service_worker` target for the extension). If the switch is ignored, ask the owner to load it unpacked once.
- [ ] **Step 3: End-to-end live debate.** Open the control page target. Through CDP, set the settings to maxRounds 1 and temporary mode, type the question "Is a tomato a fruit or a vegetable? One line." and click Start. Expected: two work windows open, the opening plus 1 critique round run, the summary appears, the status line reads `…after 1 rounds`, and "Past debates" has 1 entry. Screenshot with `shot.ps1` to confirm the layout.
- [ ] **Step 4: Live resume check.** Start a debate, and while round 1 is running, reload the control page. Expected: the "Resume debate in progress" banner appears. Resume completes without a duplicate message in either chat (check `userCount` via `adapter.sh`).
- [ ] **Step 5: Review Focus 3.** Click the toolbar action twice (via `Runtime.evaluate` in the service worker: call the same handler twice). Expected: one control tab.
- [ ] **Step 6: Run `brave-debug.sh stop`.** Tell the owner which test chats exist (none in temporary mode).
- [ ] **Step 7: Hand over.** Give the owner a short how-to: create the shortcut, log into ChatGPT if not done, load unpacked once, then use it.
