# AI Fight — design

Date: 2026-12-10 · Status: approved by the owner 2026-12-10 (after independent review)

## Intent

When the owner needs a reliable answer, they ask ChatGPT and Gemini the same
question and then pastes each one's reply into the other's chat until it's
clear who is right. This tool automates that: type the question once, the two
AIs debate in the owner's own logged-in chats, and they read a plain-English
verdict at the end.

The goal is a **better-checked answer**, not just agreement.

## Goals

- One question box. The tool asks both AIs, relays answers back and forth,
  and stops when both agree or when max rounds is reached.
- Uses the owner's existing subscriptions through the real chatgpt.com and
  gemini.google.com pages in Brave on Windows.
- Each chat works normally: the AIs answer the question as they would for
  the owner, and each round asks "the other AI answered this: agree, change your
  mind, or stand by your answer?". *(Changed 2026-12-10: the first version's
  stripped-down "machine debatable" claims format made the AIs lose the
  question.)*
- Agreement is signalled by an exact marker the tool can detect.
- A final answer to the question, in the question's language, is written by
  one AI (chosen in settings).
- **Temporary chats by default** (nothing goes into the owner's memory or history).
  A setting switches to normal chats, which are tagged (e.g. `[AIF] …`) so
  they're easy to find later.
- Max rounds is adjustable, so the owner can let a debate run long.

## Non-goals

- No paid APIs (hard requirement: subscriptions only).
- No Chrome Web Store publishing. It's loaded unpacked in developer mode.
- No Claude, no other AIs, no mobile, no several debates at once.
- No automatic login, and no getting around captchas or limits.

## Anti-goals (failure even if it "works")

- **False consensus:** the AIs agreeing to be polite. The prompts must push
  for evidence, and the final answer must show what's still disputed.
- **Losing the question:** rounds that argue about each other's wording,
  side facts or the AIs' memories of the owner instead of answering what they
  asked.
- **Silent breakage:** if a site changes, a limit is hit or the owner is logged
  out, the tool must stop and say so clearly, not hang or produce garbage.
- **Account risk:** no rapid-fire or parallel spam. One debate at a time,
  one message per side per round, at normal pace.

## Constraints

- Brave (Chromium) on Windows, Manifest V3 extension.
- The site pages change often. Everything that depends on page layout must
  sit in one file per site so it can be fixed quickly.
- Debates run in a dedicated Brave profile with background throttling
  disabled (see "Running in the background").
- Usage allowances: each round costs one message per side, plus one for the
  summary. Default max rounds is 3.
- Development happens in WSL (`the repo in WSL`). Brave loads the
  extension from a Windows folder (`%USERPROFILE%\ai-fight\extension`),
  filled by a sync script.

## Approaches considered

| Approach | Verdict |
|---|---|
| Official APIs + local page | Most reliable, but costs per use. **Rejected:** subscriptions only. |
| **Extension with its own control page, driving the real chat tabs** | **Chosen.** One place to ask and read the verdict. Debate logic is in one spot, and page-specific code is kept apart. |
| Overlay inside one chat site | Verdict scattered across two chats, and a second layer that breaks when the site changes. |
| Relay button only (manual step per round) | Not automatic. Kept as a "step-by-step" mode inside the chosen approach. |
| Userscript / Playwright from outside | Clumsy coordination between tabs; Google and ChatGPT block automated browsers. |

## What the owner decided

- Extension with a control page (option 1).
- Brave on Windows.
- Max rounds is a setting, with room to "really wait and see".
- Structured, jargon-free instructions for the AIs, with an exact agreement
  marker. (Later, after real runs: the relay should feel like their manual
  flow, not a structured format.)
- Chats tagged with a short `[something]` prefix (in normal-chat mode).
- **Temporary chats are the default**, with a setting for normal chats.
  (ChatGPT can save a temporary chat afterwards; Gemini can't, which is fine.)
- At the end, one AI writes a plain-English final answer (option b). Which
  AI writes it is a setting.

## How it works

### Parts

1. **Control page:** an extension page opened from the toolbar icon in its
   own tab. It has the question box, Start / Stop / Step buttons, live
   progress (each round, both sides), the verdict and settings. **It runs
   the debate**, so it has to stay open while a debate runs. *(Builder's
   call: MV3 background workers get stopped after about 30 seconds idle, which
   is too short for long AI replies.)*
2. **Site adapters:** one content script per site (`chatgpt.js`,
   `gemini.js`), all with the same small interface:
   - `newChat()`: start a fresh conversation
   - `send(text)`: put text into the input box and submit it
   - `waitForReply()`: resolve with the last assistant reply's text once
     generation has finished
   - `rename(title)`: best-effort rename of the current chat
   - error detection: logged out, usage limit reached, captcha, element
     not found. Each is reported as a clear, named error.
3. **Debate engine:** plain JavaScript with no page code (round control,
   prompt building, reading the STATUS line). It talks to the adapters only
   through the interface above, so it can be tested with fake adapters.

### Running in the background (tested 2026-12-10)

Findings from live tests in Brave on Windows:

| Situation | ChatGPT | Gemini |
|---|---|---|
| Normal Brave, minimised | keeps updating | **freezes** until shown again |
| Debate Brave (flags below), fully covered by another window | works (reports visible) | **works**: send and full reply |
| Debate Brave, minimised | **works**: send and full reply (tested 2026-12-10) | **freezes** |
| Debate Brave, on another virtual desktop | not tested (expected OK) | **works**: send and full reply |

So debates run in a **separate "debate Brave"**: its own profile, with
background slowdown turned off. It is started from a desktop shortcut:

```
"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe"
  --user-data-dir="%USERPROFILE%\BraveAIFight"
  --disable-backgrounding-occluded-windows
  --disable-renderer-backgrounding
  --disable-background-timer-throttling
```

- The owner logs into ChatGPT and Gemini once in it, and the extension is
  installed there, not in their everyday Brave.
- Rule: **cover it or park it on another virtual desktop, never minimise
  it.** If either chat tab reports
  `hidden`, the control page shows a warning ("debate paused: Gemini
  window is minimised"), and the debate carries on once it's visible.
- When a debate starts, the extension opens (or reuses) **two windows,
  each holding exactly one chat tab** (ChatGPT, Gemini). The control page
  is in a third window. *(Review finding: a tab that isn't the active one in
  its window is always "hidden" to the page, whatever the flags, and Gemini
  freezes when hidden. Never put two chats in one window.)*
- Win+D ("show desktop") minimises everything and so freezes Gemini. The
  control page's help text says so.
- Tabs are marked not discardable so Brave doesn't unload them to save
  memory.

### Debate flow

- **Natural relay (decided 2026-12-10, after the first real debates).**
  The debate copies what the owner does by hand: each chat works normally, and
  each round says "the other AI answered like this: do you agree, change
  your mind, or stand by your answer?". The first version used a "machine
  format" with a claims audit (ACCEPT/REJECT each numbered claim). Real
  runs showed it loses the question: the audit becomes the task, each
  round audits the previous audit, and any small disagreement keeps the
  debate going.
- **Round 1 (opening):** each AI gets the question exactly as typed, plus one
  line asking for a brief, concrete answer (since 0.5.5: the first answers are
  relayed in full, so their length drives the cost of the whole debate; in
  normal mode the tag line goes in front). Neither sees the
  other's answer. Both are sent at the same time.
- **Rounds 2…N+1 (critique):** each AI gets the other's previous reply plus
  the critique instructions. Each AI's own chat already holds the question
  and its earlier replies, so neither the question nor its own replies are
  re-sent. The STATUS line is removed from the relayed reply: it is for the
  engine, not for the other AI.
- **Max rounds** counts critique rounds (default 3, range 1–10).
- **Stop condition:** the debate stops after the first critique round in
  which **both** replies say AGREED. Replies are sent in parallel, so in
  theory the two could agree while swapping positions; the summary step
  settles the final answer either way, so no confirming round is spent.
  *(The first version required two AGREED rounds in a row; in practice the
  extra round invited nitpicking after the question was settled.)*
- **Reading STATUS:** only the last non-empty line of the **assistant's**
  reply is checked. It's read tolerantly: ignore `*`, `_`, backticks,
  quotes, trailing `.`/`!`, case and extra spaces. A missing or garbled STATUS counts as **DISPUTED**,
  with no re-ask, so it costs no extra messages. *(My call.)*
- **Summary:** the chosen AI (default ChatGPT) gets the summary
  instructions plus the opponent's final reply, and gives its final answer
  to the original question, in the question's language, with the concrete
  names and numbers, plus at most 2–3 lines on what is still disputed.
  This runs whether or not they agreed.
- **Chat mode:** *temporary* (default) or *normal*. `newChat()` opens a
  temporary chat in temporary mode (ChatGPT: e.g. `chatgpt.com/?temporary-chat=true`;
  Gemini: its "Temporary chat" control). If temporary mode can't be turned
  on, the pre-flight check fails rather than silently using a normal chat.
- **Tagging (normal mode only):** the first message in each chat starts
  with the tag (default `[AIF]`), plus the line "Do not save anything from
  this chat to memory." After the summary, each chat is renamed to
  `<tag> <current title>`. If renaming fails, show a warning and carry on.
- **The extension keeps its own copy:** temporary chats disappear, so the
  last 20 finished debates (question, verdict, transcript) are kept in
  extension storage, in a simple "Past debates" list on the control page.
  *(My call.)*
- **Clarifying questions (0.5; setting "question rounds", default 3, 0 =
  off):** the first message is the question plus one line inviting up to 3
  questions after a `QUESTIONS:` marker. If either AI asks, the debate waits
  (`awaiting_user`, saved, survives a closed page, notifies the owner). The page
  shows **one answer box per AI that asked**; each AI gets only the answer to
  its own questions (the owner's decision), as its own message, and replies with
  an updated answer, which may ask again, up to the number of question
  rounds. At the last allowed round it is told not to ask more. An empty box
  or "Skip" means "assume": that AI gets "make reasonable assumptions" at the
  top of round 1. Round 1 then relays each AI's latest answer (questions
  stripped). Questions only happen before round 1. *(0.4 sent one shared
  answer to both; replaced after the owner's first try.)*
- **Stop & get the answer:** stops after the current replies arrive, then
  asks for the final answer (outcome "stopped by you after N rounds").
  Agreement reached in that same round still counts. Works while waiting
  for "Next round". **Abort** ends at once with no final answer, while
  running or paused; the transcript goes to Past debates.
- **Continue N rounds (0.3):** after a debate, more rounds in the same chats,
  then a new final answer (the earlier one is kept in the report). Only for
  the latest debate, whose chats may still be open; the identity check below
  pauses safely if they aren't.
- **Step-by-step mode:** a setting. When on, the engine pauses before each
  relay until the owner clicks "Next round".
- **Errors:** any adapter error pauses the debate and shows what happened
  and which side. The owner fixes it (logs in, waits for a limit) and then
  chooses Resume or Abort.
- **Never the wrong chat (0.3):** before every send, the chat's last user
  message must be the last prompt we sent to that side (or the chat must be
  empty, for the first message). Otherwise the debate pauses with "Nothing
  was sent". A resumed temporary debate must still be in a temporary chat.
- **Resume never double-sends:** before re-sending, the adapter checks
  whether the last user message in that chat is already ours. It compares
  the *whole* message by letters only, ignoring spacing and list markers the
  sites re-render (head and tail alone matched different rounds: the round
  instructions are fixed text at both ends). If it is ours, the adapter
  waits for or reads the reply instead of sending again. The transport never
  retries a message the page received but didn't answer.
- **Hangs:** a reply that stopped changing, isn't generating, but has no
  Copy button is taken after 60 s with a warning (page probably changed).
  "Something went wrong" pages pause as SITE_ERROR.
- **Debates survive a closed control page:** after every step, the full
  debate state (settings, round, every message, which step is in progress
  for each side) is saved to extension storage. Reopening the control page
  offers "Resume debate in progress".
- **Pre-flight check before every start** (no messages spent): both work
  windows exist and aren't minimised, both sites are logged in, the input
  box is found, and there's no limit banner. If any check fails, the debate
  doesn't start and the page says what to fix.

### Adapter rules (from review)

- **Never read a stale reply.** Before sending, record how many assistant
  replies are on the page. After sending, wait for a *new* assistant reply
  (count + 1) that has started, then finished. Only ever read assistant
  messages, never user messages (our prompts contain the literal STATUS
  markers).
- **Finished** = the site's "generating" signal is gone **and** the new
  reply's text hasn't changed for ~3 s **and** its finished-state controls
  (e.g. Gemini's `Copy` / `Redo`) are present. Timeout as in settings: it
  covers the whole step, from asking a chat (sending included) to its
  finished reply. Once it has run out the page never clicks Send (1.0.1).
- **Short polling, not one long wait:** the engine asks the adapter "what's
  your state?" every ~2 s rather than holding one 10-minute message open.
  If the content script is missing (page reloaded, extension reloaded, tab
  opened earlier), the engine injects it on demand
  (`chrome.scripting.executeScript`) and carries on.
- **Keep source links:** when reading a reply, add the web addresses of
  links and source chips as a `SOURCES:` list at the end, because Gemini's
  chips don't show their addresses as visible text.
- **Show replies as text only** in the control page (`textContent`, never
  `innerHTML`), because an extension page has more privileges than a
  website.

### Default instructions (editable in settings)

Saved settings store only the instructions the owner actually edited, so
improved defaults reach them automatically. Saved copies of the first
version's defaults are recognised by their first words and replaced.

**Opening:** the question exactly as typed, plus the brevity line (0.5.5).

**Since 0.5.5, rounds ask only for what changed:** each chat keeps its own
context, so it is never asked to write its full answer again. Every round
message starts with "Round <number in words>." so two short rounds can never
look identical to the sent-message check (which compares letters only).

**Critique:**

```
Another AI was asked the same question. Here is its latest reply:
---
<opponent reply, without its STATUS line>
---
Do you agree with it? Has it changed your mind on anything, or do you stand by your answer? Say what it got wrong or missed, and what you got wrong. Don't agree just to be polite.
Then give me your updated answer to my question. Reply in the language of my first message.
The very last line must be STATUS: AGREED if you two now agree on everything that matters for my question, otherwise STATUS: DISPUTED: <what you still disagree on, in a few words>
```

**Summary:**

```
The discussion with the other AI is over (<agreed after N rounds | no agreement after N rounds>). Here is its last reply:
---
<opponent reply, without its STATUS line>
---
Now give me your final answer to my original question, as if I had asked you directly, using everything useful from the discussion. Answer exactly what I asked, point by point, with the concrete names and numbers. Don't describe the discussion itself. Then, in 2-3 lines at most, anything you two still disagree on. Reply in the language of my first message.
```

### Settings (saved in extension storage)

Max rounds · chat mode (temporary/normal) · tag text · which AI writes the summary · step-by-step mode ·
let them ask questions · reply timeout per step, sending included (default 10 minutes, since "thinking"
models are slow) · the three instruction texts (under "Advanced"), with a
"reset to defaults" button and a warning when an edit would break the
STATUS protocol. Only instructions the owner edited are stored.

### Verdict view

(Redesigned in 0.3 after the UI review.) The final answer comes first,
rendered from Markdown (replies are read from the page as Markdown, 0.3.1),
under a line "agreed after N rounds · final answer by X · date". Then: Copy
answer, **Download report** (a standalone formatted HTML page, final answer
first, rounds in collapsible sections, prints cleanly), Download/Copy
Markdown, and "Continue N rounds". The transcript and the activity log are
folded away. While running, a live board shows "Round x of N", which side is
writing and for how long against the timeout. When done, paused or waiting
for answers: desktop notification, toolbar badge and tab title. Past
debates can be opened, deleted one by one, or cleared. Only one control
page can drive debates (a lock); a second one says so.

Saved debates carry a format version (`v: 2`); older ones are upgraded on
load (current instructions, no clarifying step).

### Later (not in the first version)

- A button after a debate: "make a restart prompt". It produces one
  comprehensive prompt summarising the question and the debate so far,
  so the owner can paste it into a fresh chat and pick up from there.

## Testing

- The debate engine and STATUS reading get automated tests with Node's
  built-in test runner (Node 20 is already in WSL, no packages needed),
  using fake adapters: agreement in round 2, max rounds reached, one side
  errors, stop pressed, step-by-step mode.
- **The first build step is the riskiest part: the adapters, against the
  live sites**, using `tools/live-test/`. Check: new chat; send; a new reply
  is detected, not the stale one; reading the reply, sources included;
  rename; limit/logged-out detection. Also check that ChatGPT keeps working
  in a covered window and on another virtual desktop (not yet tested).
  The owner must log into ChatGPT in the debate profile once before this.
- Keep live test messages few, because each one spends allowance and leaves
  a chat in the owner's history.

### Model and tools

The extension never changes model or tool settings on the sites, because
doing so would be fragile. The owner picks the model once in each work window
(e.g. ChatGPT "Thinking", Gemini Pro), and the sites remember the choice.
Web search is requested in the prompt. *(My call.)*

## Notes for the builder (learned 2026-12-10)

- **WSL can't start Windows programs the normal way on this machine** (the
  WSLInterop registration is missing). Workaround: run them through the
  interop loader directly, `/init /mnt/c/.../program.exe args`.
  `tools/live-test/ps.sh` wraps Windows PowerShell this way. Don't "fix" the
  machine; it's managed by Ansible.
- **WSL networking is NAT**, so WSL can't reach Windows `127.0.0.1` ports.
  Remote control of Brave therefore goes through PowerShell on the Windows
  side: `tools/live-test/cdp.ps1` sends one DevTools command to a Brave
  started with `--remote-debugging-port=9333`.
- **Live-test kit** (`tools/live-test/`): `logger.js` records page and
  network activity, `send.js` types and sends a question to Gemini,
  `state.js` checks whether the reply is finished, `read.js` dumps the log,
  `min.ps1` minimises the window, and `shot.ps1` takes a screenshot. Use it to
  check adapters against the live sites without asking the owner to click.
  **The remote-debugging port is for testing only.** While it's open, any
  program on the PC can control the logged-in browser. Never put it in
  the owner's shortcut, and close Brave after testing.
- **Gemini page facts seen (Dec 2026, will change):** the input is
  `rich-textarea .ql-editor` (contenteditable). Typing with
  `execCommand('insertText')` after `focus()` works, even when the window
  isn't focused. The send button has aria-label `Send message`. A finished
  reply has buttons labelled `Good response`, `Redo` and `Copy`, and no
  `Stop` button. The reply text is in the last
  `model-response` / `message-content` element. Gemini's reply does
  **not** come over an XHR called "StreamGenerate" any more. Its traffic is
  `batchexecute` fetches, so the "read from network" idea would need fresh
  study (not needed now).
- **ChatGPT page facts seen (Dec 2026):** the input is `div.ProseMirror` (on 2026-12-13 it no longer had
  the id `prompt-textarea`; the fallback selector finds it). Synthetic paste is ignored or becomes an
  attachment. Typing with `execCommand('insertText')` works but slows down sharply with the number of lines
  (2026-12-13: 800 lines 76 s, a 3,516-line question about 10 min; select-all + delete just as slow). Since
  1.0.1 the box is filled in one step by setting its `<p>` paragraphs (escaped): milliseconds, and a
  90,000-character message arrived exactly. Typing stays as the fallback for short messages. Messages are `[data-user-message-bubble]` and `[data-chatgpt-assistant-response]`.
  It's generating while a `Stop` button exists. It's finished when a `Copy` button follows the reply.
  Rename is the sidebar row's `Chat actions` → `Rename` → an inline input + Enter.
- **Long questions (1.0.2, live 2026-12-13):** ChatGPT with Think off refuses a ~125,000-character message with a
  `[role="alert"]` ("The message you submitted was too long…") about 1.5 s after sending; Think on accepts it. The
  adapter reports it as blocker `TOO_LONG` and the pause hides Resume. Splitting doesn't help: the limit covers
  the whole chat. A file attached in the box before Start goes out with our first message on both sites; the
  adapters count waiting files (ChatGPT: `Remove <name>` buttons in the composer `form`; Gemini:
  `uploader-file-preview`) so the Chats panel can show them.
- The owner's Gemini history gets a chat for every test. Keep live tests few
  and tell them so they can delete them.
- Brave's executable: `C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe`.
  Debate profile: `%USERPROFILE%\BraveAIFight` (already exists, Gemini
  logged in; ChatGPT login there not yet checked).

## Left to the builder

- How text is put into each site's input box and how the reply is read
  (visible text vs. the site's copy button).
- How "reply finished" is detected (stop button gone, text not changing for
  a few seconds, plus the timeout).
- Page selectors, kept in a clearly labelled block at the top of each
  adapter.
- Layout and styling of the control page (plain and readable).
- The sync script that copies WSL files to the Windows folder.
