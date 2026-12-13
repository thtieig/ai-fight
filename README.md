# AI Fight

Ask one question. **ChatGPT and Gemini debate it**, each reading the other's answer and pointing out mistakes, until they agree. Then one of them writes you **one final, plain answer**.

It's like asking both AIs yourself and pasting each answer into the other chat, but automatic. It uses **your own ChatGPT and Gemini accounts** in the browser: no API keys, nothing to pay for beyond what you already have.

> AI Fight is a personal tool, not affiliated with OpenAI or Google.

---

## What you need

- **Windows** with the **Brave** browser. That is what it was built and tested on. Chrome on other systems may work but is untested.
- An account on **chatgpt.com** and on **gemini.google.com**. Paid plans give you more messages; free accounts are untested and run out quickly.
- About 10 minutes for the setup below, once.

**Good to know:** every debate sends real messages from your accounts: one to each AI for the first answers, one to each AI per round, one more to each if you answer their questions, and one for the final answer. That's about 5 to 11 messages in total, split between the two accounts, and they count against your plan's limits just like messages you type yourself.

---

## Quick start

### 1. Download AI Fight

On this GitHub page click the green **Code** button → **Download ZIP**. Unzip it somewhere you'll keep, for example `Documents\ai-fight`.

Inside, the folder that matters is called **`extension`**. Brave loads it from there, so don't delete or move it later.

### 2. Make a "debate Brave" shortcut

This opens a separate Brave just for debates, so they keep running while you do other things. ([Why?](#why-a-separate-debate-brave))

1. On the desktop: right-click → **New** → **Shortcut**.
2. Paste this as the location, as one line:
   ```
   "C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe" --user-data-dir="%USERPROFILE%\BraveAIFight" --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling
   ```
3. Name it **Brave AI Fight** and click **Finish**.

If Windows can't find `brave.exe`, Brave is installed elsewhere. Right-click your normal Brave shortcut → **Properties**, copy the path shown in **Target**, and use it instead of the first part in quotes. A common one is `%LOCALAPPDATA%\BraveSoftware\Brave-Browser\Application\brave.exe`.

### 3. Log in

Open **Brave AI Fight**. It starts empty, like a new browser. Log in to **chatgpt.com** and to **gemini.google.com** in it. You only do this once.

### 4. Add the extension

1. In Brave AI Fight, go to `brave://extensions`.
2. Turn on **Developer mode** (switch at the top right).
3. Click **Load unpacked** and pick the **`extension`** folder from step 1. It's the one that contains `manifest.json`.
4. Click the puzzle-piece icon in the toolbar and **pin AI Fight**, so its icon is always visible.

### 5. Run your first debate

1. Click the **AI Fight** icon. The control page opens in its own window.
2. Click **Open new chats**. Two windows open, one with ChatGPT and one with Gemini, each on a new chat. Nothing is sent yet.
3. Check the **Chats** panel under the question box. It shows how each chat is set up (for example `Think off · Temporary`). To change something, click **Show**, change it in that chat, and the panel updates by itself.
4. Type your question and click **Start debate** (or press Ctrl+Enter).
5. Wait. The page shows who is writing. You get a desktop notification when the answer is ready.

### Three rules while a debate runs

- **Never minimise the two chat windows.** Gemini stops working when its window is minimised. Cover them with other windows, or move them to another virtual desktop instead. Careful: Win+D minimises everything.
- **Don't type in the debate chats** until it's finished.
- **Keep the control page open.** If you close it by mistake, open it again and click **Resume**: nothing gets sent twice.

---

## Using it

### What happens in a debate

1. **First answers.** Both AIs get your question exactly as you typed it, plus a line asking them to be brief and concrete. They answer without seeing each other.
2. **Questions for you (optional).** If a missing detail would change their answer, they can ask you first. Answer in the boxes (each AI only sees the answers to its own questions), or click **Skip** to let them assume.
3. **Rounds.** Each AI reads the other's latest reply and says what it agrees with, what it disagrees with and why, and what it changes. Each reply ends with `STATUS: AGREED` or `STATUS: DISPUTED: <what>`.
4. **The end.** It stops as soon as **both** say AGREED in the same round, or at the round limit.
5. **Final answer.** One AI (ChatGPT unless you change it) answers your question directly, in your language, using everything from the debate, plus a few lines on anything still disputed.

**Tip:** put the facts about yourself and the format you want in the question (where you live, your budget, "give me a table"). Otherwise the AIs guess, and ChatGPT may use what it remembers about you while Gemini doesn't, so they end up arguing about you instead of your question.

### Very long questions

1. **Turn Think on in ChatGPT.** It accepts much longer messages. With Think off, ChatGPT refused a question of 125,000 characters in our tests (90,000 was accepted; the Chats panel warns you above 50,000).
2. If it is still too long: click **Open new chats**, attach the same file in both chat windows (don't press Enter), type your instructions here naming "the attached file", then **Start debate**.
3. Each site decides how much of a big file it reads. Pasted text with Think on is the surest.

### The buttons

| Button | What it does |
|---|---|
| **Open new chats** | Opens (or reuses) the two chat windows on new chats. Do this before each debate. |
| **Show** | Brings that chat's window to the front, to check or change its settings. |
| **Start debate** | Sends your question into exactly the chats shown in the panel. |
| **Stop & get the answer** | Ends early, after the current replies, and still gives you a final answer. |
| **Abort** | Ends at once, without a final answer. What was said so far is kept. |
| **Resume** | Carries on after a pause (see below). Messages already sent are never sent twice. |
| **Continue N more rounds** | After a debate: more rounds in the same chats, then a new final answer. |
| **Copy answer / Copy as Markdown / Download report** | Take the result with you. The report is one HTML page, final answer first. |

**Past debates** keeps your last 20 debates. Click one to read it again.

### The Chats panel

It reads each chat's settings straight from the page every 2 seconds:

- **ChatGPT:** Personalized or Unpersonalized (temporary chats only), Think on or off, temporary or normal chat.
- **Gemini:** the model and the thinking level, temporary or normal chat.
- **Both:** `file attached` when a file is waiting in the message box (not yet sent).

AI Fight never changes these settings; it only shows them. **Personalized** is one setting for your whole ChatGPT account: changing it in any ChatGPT window changes it everywhere.

Warnings show in amber:
- **not temporary**: the chat will be saved in your history. You can still start.
- **couldn't read, check in the window**: the page didn't answer. Look at that window. You can still start.
- **no file: attach the same file here too**: one chat has a file waiting and the other has none. You can still start.
- **not a new chat any more**: you closed that window, opened another chat in it, or typed in it. Click **Open new chats** again.

### Settings

| Setting | Default | What it means |
|---|---|---|
| Max rounds | 3 | How many rounds of back-and-forth at most, after the first answers (1–10). |
| Question rounds | 1 | How many times they may ask you questions first (0 = never). |
| Chats | Temporary | **Temporary**: nothing goes into your ChatGPT or Gemini history. **Normal**: chats are saved and renamed `[AIF] …` so you can find them. |
| Tag for normal chats | `[AIF]` | The name prefix used in normal mode. |
| Final answer written by | ChatGPT | Which AI writes the final answer. |
| Step by step | off | Waits for you to click **Next round** before each round. |
| Reply timeout | 10 min | How long one chat gets to take the message and finish its reply before the debate pauses. ChatGPT with Think on can need several minutes for a long question. |
| Instructions sent to the AIs | built in | Advanced: the exact wording of each message. **Reset to defaults** undoes your changes. |

### When a debate pauses

A debate pauses instead of guessing when something isn't right: you got logged out, hit a usage limit, a captcha appeared, a window was minimised or closed, or a site changed. The page says what happened and what to do. Usually: **fix it in that window, then click Resume.**

Common cases:

| Message | What to do |
|---|---|
| … window is minimised | Restore the window (cover it instead), then **Resume**. |
| Log in … | Log in again in that window, then **Resume**. |
| … usage limit | Wait until your plan's limit resets, then **Resume**. |
| ChatGPT: question too long | ChatGPT refuses messages this long when Think is off. **Abort**, turn Think on in the ChatGPT window, then **Open new chats** and **Start** again. |
| … a message AI Fight didn't send appeared in the debate chat | You typed in the debate chat. **Abort**, then **Open new chats** and start again. |
| … the window no longer shows the debate chat. Nothing was sent. | You opened another chat in that window. Go back to the debate chat and **Resume**, or **Abort**. |
| … no complete reply within … min / the page stopped responding | If the reply is still being written, wait and **Resume**. If the page shows an error, click its Retry, then **Resume**. |
| … message box not found / send button not found | Look at the window for a popup covering the message box, close it, then **Resume**. If it keeps happening, the site has probably changed (see [When a site changes](#when-a-site-changes)). |

### Updating to a new version

Download the new ZIP (or `git pull`) into the **same folder**, then click the reload icon on AI Fight in `brave://extensions`. Your settings and past debates are kept.

If AI Fight ever disappears from `brave://extensions`, just do **Load unpacked** again with the same folder.

---

## Why a separate "debate Brave"?

It's **recommended, not strictly required**. AI Fight also works in your normal Brave, as long as you keep both chat windows visible on screen. The separate shortcut is what lets you **cover them and keep working**:

- **Its own profile** (`--user-data-dir=…BraveAIFight`): the debate windows, logins and extension stay apart from your everyday browsing.
- **No background slowdown** (the three `--disable-…` options): normally a browser slows down pages you can't see. These options turn that off, so a covered Gemini window keeps working.

What was tested:

| Situation | ChatGPT | Gemini |
|---|---|---|
| Debate Brave, window covered by other windows | works | works |
| Debate Brave, on another virtual desktop | not tested | works |
| Any Brave, window **minimised** | works | **stops** until you restore it |

A covered window **without** these options was not tested, so they're a safeguard rather than something proven to be needed.

---

## Limits and caveats

- AI Fight drives the normal ChatGPT and Gemini websites, which change without notice. When they do, it may pause with "not found" until it's updated.
- Automating these websites is a grey area under both services' terms. Use it at a human pace, one debate at a time.
- Gemini's source links aren't readable on the page, so Gemini's sources reach ChatGPT only as the addresses Gemini writes in its text, or as names.
- Two AIs agreeing is not proof. Read the "still disputed" lines in the final answer and check the sources that matter to you.

---

## For developers

### When a site changes

Everything that depends on the page layout is in **`extension/adapters/chatgpt.js`** and **`extension/adapters/gemini.js`**, in a `SELECTORS` block at the top of each file. Typical symptoms: "message box not found", replies that never finish (TIMEOUT), "the message did not appear". The live-test kit below checks each adapter against the real page.

### Layout

```
extension/
  manifest.json, control.html, control.css, icon128.png
  src/        engine.js (debate rules), side.js (polling, stale-reply guard, resume), chats.js (Chats panel),
              prompts.js, status.js (STATUS + QUESTIONS), storage.js, transcript.js (reports), markdown.js,
              transport.js, windows.js, sites.js, ui.js, background.js
  adapters/   common.js + chatgpt.js + gemini.js (content scripts, injected on demand)
tests/        node --test (no dependencies)
tools/sync.sh               copy extension/ from WSL to the Windows folder Brave loads
tools/hooks/pre-commit      syntax check + tests before each commit
tools/live-test/            DevTools helpers for checking adapters against the live sites
docs/design.md              design and decisions; docs/superpowers/ = specs and build plans
```

### Working on it

- **Tests:** `npm test` (Node 20, built-in runner, no packages, under a second). `git config core.hooksPath tools/hooks` turns on the pre-commit check.
- **From WSL:** `tools/sync.sh` copies `extension/` to `%USERPROFILE%\ai-fight\extension`; load that folder in Brave, and reload it after each sync. If your Windows user name differs from the WSL one, set `AIF_WIN_USER`.
- **Live tests:** `tools/live-test/brave-debug.sh start` starts the debate Brave with remote debugging on port 9333 (the extension comes from the profile; it's deliberately not passed with `--load-extension`, which removes the installed copy afterwards). `adapter.sh <chatgpt|gemini> <state|setup|send|prepareChat|tagChat> '{...}'` runs one adapter operation in the live page. `brave-debug.sh stop` closes it. **The debugging port is for testing only**: while it's open, any program on the PC can control the logged-in browser. Never add it to the everyday shortcut. If WSL can't start Windows programs directly, `tools/live-test/ps.sh` goes through `/init`.
- **Releases:** follow [docs/release-checklist.md](docs/release-checklist.md); changes are listed in [CHANGELOG.md](CHANGELOG.md).

## Licence

MIT, see [LICENSE](LICENSE).
