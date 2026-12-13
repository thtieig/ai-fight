# Long questions (1.0.2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (chosen: native, in one session) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a question is too long for ChatGPT with Think off, the user is warned before Start and gets one clear pause message if it still happens. A big question can still go out as a file the user attaches in both chats before Start, and the Chats panel shows those files.

**Architecture:** Small changes in three places. (1) The ChatGPT adapter reports a new blocker `TOO_LONG` from its alert; the pause card explains it and hides Resume. (2) `chats.js` `panelView` adds a hint when the question is long and ChatGPT's Think is off. (3) Both adapters' `setup()` count the files waiting in the message box; the Chats panel shows "file attached" and flags a chat without one. Sending is unchanged: a file attached in the box goes out with the extension's own first message (verified live).

**Tech Stack:** Brave MV3 extension, plain ES modules, `node --test` with the fake DOM in `tests/fakedom.js`. Live checks with `tools/live-test/` (debug Brave, see README "For developers").

**Spec:** this file, sections "Why" and "Design (approved 2026-12-13)". Also read `CHANGELOG.md` 1.0.1 and `docs/design.md`.

## Why (facts from 2026-12-13)

The user's real question: about 125,000 characters, 3,535 lines (a prompt plus a list of email domains to classify). From the saved debates (sizes and settings only):
- ChatGPT with **Think on** accepted the full 125k opening and answered it. With **Think off**, it refused the same question.
- The extension didn't recognise the refusal. It paused with "someone else sent a message in the debate chat", then, on Resume, "the window no longer shows the debate chat".
- The user then attached the list as a file in ChatGPT by hand and pasted only the prompt. ChatGPT answered, but the debate couldn't continue.

Live tests (debug Brave, temporary chats, made-up domain lists):
1. ChatGPT gives no warning before sending: with 125k characters in the box, Send stays enabled.
2. After sending, with Think off, within 1.5 s: a `[role="alert"]` with the text *"The message you submitted was too long, please edit it and resubmit."* and a Retry button. The user bubble stays; no reply appears.
3. Splitting doesn't work. With Think off, part 1 (62k, "reply only OK") and part 2 (62k) were both accepted, but then ChatGPT said "Please resend part 1". The limit covers the whole chat, and older text is silently dropped.
4. A file attached in the message box *before* the extension's `send` works on ChatGPT and Gemini with today's code:
   - The file goes out with our text.
   - `lastUserText` holds only our text, so the "last message is ours" check passes.
   - Clearing or filling the box keeps the file.
   - ChatGPT shows the waiting file as a button `aria-label="Remove <name>"` inside the composer `form`. On Gemini, a chip with the text "TXT / domains" appeared; its exact selector is not yet known (see Task 3).
5. ChatGPT's Send button no longer has `data-testid`; the label fallback (`S.send`) finds it.

## Design (approved 2026-12-13)

The user's aim: the extension coordinates the back and forth and keeps its settings and prompts fully respected. It should be simple to understand and to do. A UI reviewer (subagent) approved this cut-down version.

- **Main fix: turn Think on.** This needs no new steps.
- **Warn before Start** (yellow hint under the Start button), when the question is long and ChatGPT's Think is off:
  `Long question, and ChatGPT's Think is off: ChatGPT will probably refuse it. Click Show next to ChatGPT, turn Think on, then Start.`
- **One clear pause** when the alert still appears. Title `Paused — ChatGPT: question too long`, text:
  `ChatGPT refuses messages this long when Think is off. Abort, turn Think on in the ChatGPT window, then Open new chats and Start again.`
  Hide Resume for this error, because the refused message stays in the chat. Don't mention files here.
- **Files as a quiet fallback.** The README gets four steps. The Chats panel shows `file attached` (or `2 files attached`) on a chat's row. If one chat has files and the other has none, the one without gets the row problem `no file: attach the same file here too`. This doesn't block Start.
- **Clearer wording** for INPUT_MISMATCH "someone else sent a message":
  `a message AI Fight didn't send appeared in the debate chat (did you type there?).`
- **Not built:** smart resume, starting chats by hand, "reply OK and wait", the extension attaching files itself, copying between chats, a Load file button, and a character counter.

## Global Constraints

- No APIs, no uploads anywhere: content stays in the user's two chats.
- The extension only reads chat settings and files, never changes them.
- Version `1.0.2` (`extension/manifest.json`, `CHANGELOG.md`).
- UI copy: exactly the strings in "Design" above.
- Live checks: keep them short and few (they use the user's allowance). Use temporary chats only. Show no question content. Never minimise the debate windows.
- Never push, merge, tag or publish without the user's explicit OK, each time.

## Review Focus

1. **A "too long" alert from an earlier, unrelated message.** It is only possible in a chat the user reused, and the extension refuses those anyway. Accept it, but the blocker must not fire when there is no alert (test in Task 1).
2. **The alert appears while `ask` waits for the message to show up.** The pause must be TOO_LONG, not INPUT_MISMATCH or TIMEOUT (test in Task 1).
3. **Think unknown (`value: null`)**, for example when the page changed: no long-question warning; only a definite `off` warns (test in Task 2).
4. **Files read fails for a moment (`mergeRead` error):** the last known file count stays, as the other items do (test in Task 3).
5. **A hand-attached file still uploading when Start is pressed:** Send stays disabled, and the existing `waitFor(findSend, 10000)` covers it. The live check in Task 3 must use a file big enough to see a short upload.

---

### Task 1: ChatGPT "too long" becomes a clear pause

**Files:**
- Modify: `extension/adapters/chatgpt.js` (`blocker()` and the regexes at the top, around lines 18–38)
- Modify: `extension/src/ui.js` (`friendly()` around line 71; the `if (paused)` block around line 204)
- Modify: `extension/src/side.js` (the INPUT_MISMATCH "someone else sent a message" string, around line 97)
- Test: `tests/chatgpt-adapter.test.js`, `tests/side.test.js`

**Interfaces:**
- Produces: `state().blocker === 'TOO_LONG'` and `blockerText` `'ChatGPT: question too long.'` A side's `ask` fails with `AifError` code `'TOO_LONG'`. The error code `TOO_LONG` is known to `friendly()`.

- [ ] **Step 1: Write the failing tests**
  - `tests/chatgpt-adapter.test.js`, `test('chatgpt: the "too long" alert is the TOO_LONG blocker')`: a page with `profile()`, a user turn, and `el({ attrs: { role: 'alert' }, text: 'The message you submitted was too long, please edit it and resubmit.\nRetry' })`. Expect `st.blocker === 'TOO_LONG'`. The same page without the alert gives `st.blocker === null`.
  - `tests/side.test.js`, `test('ask() pauses with TOO_LONG when ChatGPT refuses the message')`: use the harness with `name: 'chatgpt'`. States are: an empty chat (`userCount: 0, lastUserText: ''`), then after the send `st({ userCount: 1, replyCount: 0, lastUserText: P, blocker: 'TOO_LONG', blockerText: 'ChatGPT: question too long.' })`. Expect `ask(P)` to reject with `e.code === 'TOO_LONG'`.
- [ ] **Step 2: Run `npm test` and check that both new tests fail.**
- [ ] **Step 3: Implement.**
  - In `chatgpt.js`, add `TOO_LONG_RE = /message you submitted was too long|message (is )?too long/i` next to `LIMIT_RE`.
  - In `blocker()`, check the `[role="alert"]` text against it *first*, and return `['TOO_LONG', 'ChatGPT: question too long.']`.
  - In `ui.js` `friendly()`, add `TOO_LONG: "ChatGPT refuses messages this long when Think is off. Abort, turn Think on in the ChatGPT window, then Open new chats and Start again."`. For TOO_LONG, show only the tip, so the message and tip don't repeat each other.
  - In the `if (paused)` block, set `pause-title` to `Paused — ChatGPT: question too long` for TOO_LONG, and `$('btn-resume').hidden = live.error?.code === 'TOO_LONG'`. When not paused or another code, Resume must be visible again.
  - In `side.js`, change the INPUT_MISMATCH string to `` `${label}: a message AI Fight didn't send appeared in the debate chat (did you type there?).` ``
- [ ] **Step 4: Run `npm test` and check that all tests pass.** Update any existing test that asserted the old "someone else" string.
- [ ] **Step 5: Live check (one refused send, costs no reply).**
  1. `tools/live-test/brave-debug.sh start 'https://chatgpt.com/?temporary-chat=true'`.
  2. `tools/live-test/adapter.sh chatgpt setup` must show Think off. If it shows on, ask the user to switch it off in that window; never click it yourself.
  3. Fill the box with about 125k characters of a made-up domain list and send. The generator used on 2026-12-13: pseudo-words from syllables plus UK TLDs, one per line, 6,100 lines.
  4. Run `tools/live-test/adapter.sh chatgpt state`. Expect `"blocker":"TOO_LONG"`.
- [ ] **Step 6: Commit:** `fix: ChatGPT "message too long" pauses as TOO_LONG with clear advice`.

### Task 2: Warn before Start when the question is long and Think is off

**Files:**
- Modify: `extension/src/chats.js` (`panelView`)
- Test: `tests/chats.test.js`

**Interfaces:**
- Consumes: `reads.chatgpt.items` (`[{ name: 'Think', value: 'on' | 'off' | null }]`, from `chatgpt.js` `setup()`).
- Produces: `export const LONG_QUESTION = 50000` (characters), and `LONG_HINT` (the exact warning string). `panelView(...).hint` returns `LONG_HINT` when the warning applies. Why 50,000: 62k of real-looking text was accepted with Think off, but later rounds add about 20k each, and ChatGPT drops older text silently.

- [ ] **Step 1: Write the failing tests** in `tests/chats.test.js`, `test('long question with Think off warns but does not block')`:
  - `view({ question: 'x'.repeat(50001) })` has `hint === LONG_HINT`, `enabled === true`, `button === 'start'`.
  - With Think `'on'` there is no hint. With Think `null` there is no hint.
  - At exactly `'x'.repeat(50000)` there is no hint.
  - A used chat ("isn't a new chat any more" hint) takes precedence over `LONG_HINT`.
- [ ] **Step 2: Run `npm test` and check that the new test fails.**
- [ ] **Step 3: Implement it in `panelView`.**
  - Put the check after the `used` return and before the final return.
  - Compare `question.length > LONG_QUESTION`, using the untrimmed length.
  - `ui.js` already shows `hint` in `#chats-hint`. Make it yellow when it is `LONG_HINT`: add a class `warn` to `#chats-hint` in `renderChats()`, with a matching rule in `control.css`, reusing the existing amber colour if there is one.
- [ ] **Step 4: Run `npm test` and check that all tests pass.**
- [ ] **Step 5: Commit:** `feat: warn before Start when the question is long and ChatGPT's Think is off`.

### Task 3: "file attached" in the Chats panel

**Files:**
- Modify: `extension/adapters/chatgpt.js` and `extension/adapters/gemini.js` (`setup()`)
- Modify: `extension/src/chats.js` (`mergeRead`, `rowText`, `panelView`, `PROBLEM`)
- Test: `tests/chatgpt-adapter.test.js`, `tests/gemini-adapter.test.js`, `tests/chats.test.js`

**Interfaces:**
- Produces:
  - `setup()` returns `files: number`: the attachments waiting in the message box, not yet sent.
  - `mergeRead` keeps `files`, and the last good value on an error.
  - `rowText` appends `file attached` (1) or `${n} files attached` (2 or more), after "Temporary" / "Normal chat". The report's setup line gets it too, through `setupSummary`.
  - `PROBLEM.noFile = 'no file: attach the same file here too'`.

- [ ] **Step 1: Live look at Gemini's file chip (no send).**
  1. Open `https://gemini.google.com/app` in the debug Brave.
  2. Run `adapter.sh gemini prepareChat '{"temporary":true}'`.
  3. Attach a tiny .txt by a synthetic `paste` of a `DataTransfer` file on the editor (this worked on 2026-12-13).
  4. Find a stable marker, preferring a button whose `aria-label` starts with "Remove" for the file.
  5. Note the selector at the top of `gemini.js` `S` with the date. Do the same check for ChatGPT's `Remove <name>` button inside the composer `form`.
  6. Remove the test file afterwards, and send nothing.
- [ ] **Step 2: Write the failing tests.**
  - Adapters: `setup().files` is `0` on an empty composer and `1` with one file chip built from the selector found in Step 1. Count only chips inside the composer, not file names in earlier messages.
  - `chats.test.js`:
    - `rowText` shows `Unpersonalized · Think off · Temporary · file attached`, and `2 files attached` for two.
    - If ChatGPT has `files: 1` and Gemini `files: 0`, Gemini's row problem is `PROBLEM.noFile`. Start stays enabled.
    - If both have 0 or both have ≥1, there is no problem.
    - `mergeRead` keeps `files` after an error read.
- [ ] **Step 3: Run `npm test` and check that the new tests fail.**
- [ ] **Step 4: Implement as in Interfaces.**
  - The `noFile` problem ranks after `used` / `unread` / `notTemp`, which matter more.
  - A missing `files` (an older read) counts as 0.
- [ ] **Step 5: Run `npm test` and check that all tests pass.**
- [ ] **Step 6: Live check (one short message per site).**
  1. In fresh temporary chats on both sites, attach a ~20 KB made-up `.txt` (a short upload), the same file in both.
  2. With the extension loaded in the debug Brave: Open new chats, attach the file in each window, then type the question `The attached file lists email domains. Reply with only the first one.`
  3. Check the panel shows `file attached` on both rows. Remove the file from one: that row shows the no-file problem.
  4. Put the file back, set max rounds to 1 and question rounds to 0, and Start.
  5. Expect both first answers and no pause.
  6. Afterwards, restore the user's saved settings exactly as you found them (read them before changing).
  7. If the extension can't be driven in the debug Brave, run the adapter-level check instead: attach, then `adapter.sh <site> setup` shows `files: 1`, then `adapter.sh <site> send`.
- [ ] **Step 7: Commit:** `feat: Chats panel shows files attached in each chat`.

### Task 4: Docs, version, review, release

**Files:**
- Modify: `README.md`, `CHANGELOG.md`, `extension/manifest.json`, `docs/design.md` (one paragraph on TOO_LONG and pre-attached files), `tools/live-test/adapter.sh` (already changed: `AIF_MATCH` picks the tab, uncommitted)

- [ ] **Step 1: README.**
  - Under "When a debate pauses", add the TOO_LONG line.
  - Under "Using it", add a short section `### Very long questions` with:
    1. "Turn Think on in ChatGPT: it takes much longer messages."
    2. If it is still too long: Open new chats → attach the same file in both chat windows (don't press Enter) → type the instructions here, naming "the attached file" → Start debate.
    3. One line on the caveat: each site decides how much of a big file it reads; pasted text with Think on is the surest.
  - Under "The Chats panel", mention `file attached`.
- [ ] **Step 2: Version.** Set the manifest to `1.0.2`. Add a CHANGELOG `## 1.0.2 — <date>` entry: what the user saw and what changes now, in plain words, in the style of 1.0.1.
- [ ] **Step 3: Checks.** Run `npm test` and confirm it passes. Run `git diff main --stat` and confirm only the planned files changed.
- [ ] **Step 4: Independent review.** Dispatch one fresh reviewer subagent with `model: opus` over `git diff main...HEAD`. Tell it about the plan file, the Review Focus list, and the live facts above. Fix the real findings, then rerun `npm test`.
- [ ] **Step 5: Commit** the docs and the review fixes.
- [ ] **Step 6: Stop and report to the user.** Say what was verified live and what was not. Ask for the OK to merge to `main` and tag `v1.0.2`, then to publish. Publishing works as for 1.0.1:
  1. Scan the tree for private details.
  2. `git commit-tree main^{tree}` with no parent and the no-reply author.
  3. Move `public` to that commit.
  4. Force-push `public:main` and the tag `v1.0.2` to the `github` remote. Never push `main` or `--tags`.
  5. Run `tools/sync.sh`, then the user reloads the extension.
