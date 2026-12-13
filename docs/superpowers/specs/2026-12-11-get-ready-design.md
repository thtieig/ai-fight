# Chats panel: open and check both chats while writing the question

Approved by the owner on 2026-12-11, after an independent UI design review.

## Why
Before, Start opened both chats and sent the question at once. The owner wants to see how each chat is set up (personalisation, thinking, mode) and fix it in the chat if needed, before anything is sent, in a way that is easy, clear and practical.

## Goals
- Under the question box, a **Chats** panel with one line per chat, read from the page and refreshed by itself:
  - ChatGPT: Personalized or Unpersonalized (temporary chats only: the switch exists only there, checked live 2026-12-11) · Think on or off · Temporary (or "Normal chat").
  - Gemini: Mode: <mode> · Temporary (or "Normal chat").
  - A **Show** button on each line brings that chat's window forward.
- One main button: **Open new chats** until both chats are new and loaded, then **Start debate**.
- You can type the question before or after opening the chats.
- Start sends the question into **exactly the chats shown** (it does not open new ones), after one last read; the read-outs are saved with the debate.
- Panel help, always visible with the chats: "To change a setting, click Show and change it in that chat; this list updates by itself. Don't minimise these windows. Personalized is one setting for your whole ChatGPT account: if you change it in any ChatGPT window, it changes here too."
- Problems show in amber and never block Start: "couldn't read, check in the window" (only after about 3 failed reads in a row; until then the last good value stays), "not temporary" (when Settings say temporary), "not a new chat any more" (this one does block Start: Open new chats again).

## Non-goals
- The extension never changes a chat setting.
- No Get ready card, no Go/Cancel, no new paused state in the engine, no Check again button, no skip option, no saved "usual settings" to compare with.
- Chats are never opened automatically (on page open or while typing): opening replaces what the windows show, which would break Continue and Resume.

## Approaches considered
1. Get ready card after Start (first draft): an extra stop, extra engine state, a second click, and the windows pop up right when you want to read the card. Rejected.
2. Set up first, then type the question (owner's idea): right about timing (chats load while you type, windows pop up once), but a fixed order is wrong because the setting often depends on the question. Kept the timing, dropped the order.
3. **Chats panel next to the question, either order, one button that becomes Start (picked).**

## How it works
- **Opening:** "Open new chats" (also Ctrl+Enter when the chats are not ready) runs: ensure the work windows → preflight both (login, limits) → navigate each to a new chat (temporary per Settings) → bring the control page's window back to the front. If a debate is paused or waiting for answers, first confirm that it will end that debate and keep it in Past debates (as "Start a new debate instead" does today).
- **Reading:** a new read-only adapter op `setup()` per site returns `{ lines: [..], temporary, fresh }` where `fresh` means no message in the chat. The control page polls both every 2 s while it is visible and the chats are open, and once at once when it becomes visible. Polling stops when a debate starts.
- **Start:** enabled when both chats are open and fresh and the question is not empty. It reads once more, stores `setup: { chatgpt: [...], gemini: [...] }` on the debate, marks `chatsReady: true`, and runs the debate; the engine no longer opens chats at the start of a new debate (it still checks each chat is empty before the opening, as today).
- **After a debate:** the panel shows "Not opened yet" and the button says Open new chats. Continue keeps working on the old chats until new ones are opened; after that, the Continue row is hidden.
- Also: the idle status chip says "no debate running" instead of "ready"; the "don't minimise" line moves into the panel.

## Left to the builder
Styling within the control page's existing look (reuse the board's row style). How a debate saved before this change (chatsReady false) resumes: it keeps today's behaviour (the engine opens the chats). Tests: nothing is sent before Start; Start never navigates; opening chats with a paused debate asks first; `setup()` read-outs on fake pages; the panel's states.
