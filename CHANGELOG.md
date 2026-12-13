# Changelog

## 1.0.3 — 2026-12-13
- **Open new chats works right after the "question too long" pause.** The check before opening saw the refused chat's alert and stopped, so the chat windows had to be closed by hand first. It now ignores that alert, since that chat is being replaced. (A usage limit or captcha still stops it.) Found by the owner's live test of 1.0.2.

## 1.0.2 — 2026-12-13
Very long questions with ChatGPT's Think off (a 125,000-character question: ChatGPT refused it, and AI Fight paused with a confusing "someone else sent a message").
- **Clear pause.** ChatGPT's "message too long" notice is now recognised: the debate pauses with "ChatGPT: question too long" and says what to do (turn Think on, Open new chats, Start again). Resume is hidden for this pause, because the refused message stays in the chat.
- **Warning before Start.** If the question is over 50,000 characters and ChatGPT's Think is off, a yellow hint says so. It doesn't block Start. Only a definite "off" warns, never an unreadable setting.
- **Files.** The Chats panel shows `file attached` (or `2 files attached`) for a file waiting in a chat's message box, and flags a chat without one when the other has one. The README has the steps for sending a big question as a file.
- Clearer wording (and advice: Abort) when a message AI Fight didn't send appears in the debate chat. Gemini waits 10 s for Send (a big attached file may still be uploading). Only files, not other removable chips, count as "file attached" in ChatGPT.
- Checked live (temporary chats): the refusal gives the new pause; a file attached by hand goes out with our message on both sites, and the panel count drops to 0 after.

## 1.0.1 — 2026-12-13
Long questions to ChatGPT (found with a 63,000-character, 3,516-line question: only Gemini answered).
- **ChatGPT gets the message in one step.** Typing it made ChatGPT's editor slow down sharply with the number of lines (measured: 800 lines 76 s, 3,516 lines about 10 minutes), so the send gave up while the page was still typing. The box is now filled at once: a 111,000-character message goes out in under 2 seconds, checked live, and still only if the box holds exactly our message. Short messages fall back to typing if the page ever ignores the one-step fill.
- **The timeout covers sending too.** It used to start only once the message was in the chat, so the panel could show "3m55s (timeout 3m00s)" and then pause at 5 minutes with "the page stopped responding". Now it pauses at the timeout with "no complete reply within N min".
- **No late sends.** Once the timeout has run out, the ChatGPT page never clicks Send (before, it sent the question about 10 minutes after Go, while the debate was paused).
- From the independent review: the page's last moment to click Send is the moment the extension really gives up (also with the default 10-minute timeout, where sending still gives up at 5 minutes); no send starts with no time left; the typing fallback also runs when ChatGPT shows the text but keeps Send disabled; a timed-out send that wakes up late leaves a newer one (after Resume) alone. Checked live again: refused late send leaves the box empty; a 3,518-line message is sent in under 2 seconds.

## 1.0.0 — 2026-12-11
First release. Same extension as 0.6.1, which the owner tested live ("all seems fine"), after the release checklist (see 0.6.0).
- README brought up to date (Stop & get the answer, question rounds, costs per debate, live-test notes).
- Docs and tools no longer contain personal names, Windows user paths or plan details: `tools/sync.sh` and `brave-debug.sh` use your WSL user name, or `AIF_WIN_USER` if the Windows one differs.
- `brave-debug.sh start` no longer passes `--load-extension`: Brave removed the user's own unpacked copy the next time it started without that flag.

## 0.6.1 — 2026-12-11
- Chats panel, Gemini: the model and the thinking level are shown separately ("Mode: Hydrogen · Thinking: Low"). Gemini's button names the level ("Hydrogen Medium") except at Low, where it shows "Gemini Hydrogen" instead, so Low was missing from the panel. Both read from the live page; Low is the only level not named by Gemini, so it is the one word the extension supplies.

## 0.6.0 — 2026-12-11
**Chats panel: see how both chats are set up before anything is sent.**
- Under the question, a **Chats** panel with one line per chat, read from the page: ChatGPT Personalized/Unpersonalized and Think on/off, Gemini's mode, temporary or normal chat. It updates by itself every 2 seconds while the control page is visible. **Show** brings that chat's window forward so you can change a setting there; the extension only reads, it never changes a setting.
- One main button: **Open new chats** (opens both chats and brings the control page back to the front), then **Start debate**. Type the question before or after.
- **Start sends into exactly the chats shown**: it no longer opens new chats itself. The read-out is saved with the debate and shown in its report ("Chats: …").
- Problems show in amber: "not temporary" and "couldn't read, check in the window" (only after 3 failed reads in a row) don't block Start; "not a new chat any more" (closed, navigated away, or written in) does, and the button goes back to Open new chats.
- Opening new chats while a debate is paused or waiting for your answers asks first; that debate stays in Past debates. After opening new chats, Continue is hidden (the old chats are gone from the windows).
- The idle status chip says "no debate running".
- Debates saved before 0.6.0 still open their own chats when resumed.
- From the independent review: the opening is never sent into a normal chat when the chat was temporary at Start (e.g. after logging in again or a window reopened); Start needs a successful read of both chats; a second click on Open new chats or Resume while one is starting does nothing.
- Gemini: normal-chat debates are renamed `[AIF] …` again. In the 900-px work windows Gemini now keeps its chat list in a drawer behind "Main menu"; the rename opens it and closes it again. Gemini's mode is read from the mode picker's inner button.

Release checklist, 2026-12-11, run live in the debug Brave (same profile), short debates (max rounds 1–2):
- Pass: 1 (tests, v0.6.0 shown), 2 (second control tab says "already open"), 4 (temporary chats, question as typed plus the brevity line, formatted replies), 5 (questions card, badge "!", one chat answered and the other told to assume, Skip), 6 (control page closed mid-reply, Resume: no double send), 7 (another chat opened in the ChatGPT window: paused with "Nothing was sent"; back to the chat, Resume carried on), 8 (step mode Next and Stop, Stop gives a final answer, Abort ends at once), 9 (Continue 1 round, report shows the earlier answer), 10 (HTML report self-contained, final answer first; Copy answer and Copy as Markdown), 11 (both chats renamed `[AIF] …` after the Gemini fix), 12 (minimised Gemini window: Open new chats refuses, nothing opened), badge ✓ and ! (13).
- Not run: 3 (logging out would end your real session; the login check runs before anything opens or is sent), the toolbar icon part of 2 (unit-tested), another virtual desktop (12) and the desktop notifications themselves (13): these need your eyes.

## 0.5.5 — 2026-12-11
Shorter debates, after an independent review:
- **Rounds ask only for what changed.** Each chat already holds its own answer, so it is no longer asked to write it again every round: it says where it agrees, where it disagrees and why, and what it changes, then the STATUS line. This was the main cause of 10–13k-character replies and wasted allowance.
- **The question gets one extra line:** answer briefly and concretely, names and numbers, plain words, no background you didn't ask for. The first answers are relayed in full, so they set the size of the whole debate.
- The reply after your answers to questions is a complete but brief updated answer.
- The final answer asks for plain words, no jargon, as short as the question allows (still every name with its numbers).
- Every round message starts with "Round two.", "Round three."…: short rounds can repeat word for word, and Resume must never take an old one as already sent.
- **Question rounds default: 1** (was 3). Settings you saved keep their own value.
- Saved copies of the old default instructions are replaced by the new ones.

## 0.5.4 — 2026-12-11
- **Root cause found (live) for ChatGPT pausing with "the last message in the chat is not ours":** ChatGPT shows only the first 10,240 characters of a long message until "Show more" is clicked, so later debate rounds (relayed answers of 10k+ characters) looked different from what was sent. The message itself was always sent correctly. Now the last message is expanded before it is read. Reproduced and verified in a live temporary chat with an 11.5k-character round message.
- A very long message (30k+ characters) keeps ChatGPT's page busy for over a minute while it is typed in; the extension gave up after 60 s and paused with "the page stopped responding", although the message did go out (Resume then picked up the reply correctly, no double send). Sending now has a 5-minute limit; status reads keep 60 s.

## 0.5.3 — 2026-12-10
- ChatGPT got a message that wasn't exactly ours ("the last message in the chat is not ours"): most likely text left in the message box by an earlier failed send went out together with the new message. Now the box is cleared and **checked empty** before typing, and ChatGPT's Send is pressed only if the box holds **exactly** our message; otherwise the debate pauses and nothing is sent. Gemini also checks the box is empty first and never sends more than our message.
- The "not ours" pause now says how long the shown and the sent message are.

## 0.5.2 — 2026-12-10
From a bug review of 0.4.1–0.5.1:
- ChatGPT sending: text is typed only (a synthetic paste could become a "pasted text" attachment and the text then went in twice, leaving Send disabled); the message box is found by its id and re-checked after typing; the send button is looked for only inside the message box's own form (0.5.1 could have clicked another form's Submit); never types while the previous reply is still being written. If sending still fails, the pause message lists the buttons and sizes seen.
- Answer messages quote the questions they answer, so two question rounds can't be mistaken for the same message on Resume.
- Stop during the question rounds: no new questions are shown, and the final answer uses each AI's updated answer.
- A 0.4 debate answered but paused before round 1 still sends the answers after the upgrade.
- Reports keep the question rounds when a debate ended during them.

## 0.5.1 — 2026-12-10
- ChatGPT "send button not found": the send button is found by its id/test id as well as its label (any of Send / Submit, prompt / message), with a longer wait; if it still isn't there, Enter in the message box is tried. If that fails too, the pause message lists the buttons next to the message box, so the cause can be fixed, and says nothing was sent.

## 0.5.0 — 2026-12-10
- Clarifying questions, reworked after the first try: **one answer box per AI**; each AI gets only your answer to its own questions, replies with an updated answer, and may ask again. New setting **Question rounds** (default 3, 0 = never) replaces the yes/no switch. An empty box or Skip lets that AI assume. The debate starts from each AI's latest answer.
- Transcript and report show, per question round: each AI's questions, your answer, and its updated answer.
- A 0.4 debate that was waiting for answers loads in the new shape.

## 0.4.1 — 2026-12-10
Fixes from the final independent review (nothing critical found):
- Abort never sends another message (it is checked before every send, also during start-up).
- "Stop & get the answer" works while step-by-step mode waits for "Next round".
- Continue on a past debate no longer overwrites a paused one; a double click can't start two debates.
- A real answer that begins like an error ("…network error…") no longer pauses the debate as a site error.
- A STATUS line written as a list item is read; a late Abort doesn't mark a finished debate as aborted.
- Continue works on debates saved before 0.3.

## 0.4.0 — 2026-12-10
- **Clarifying questions:** after their first answers, each AI may ask up to 3 questions. The debate waits (with a notification); your answers go to both, or Skip lets them assume. On by default; switch off in Settings. Questions and answers appear in the transcript and the report.
- "Something went wrong" pages pause the debate (SITE_ERROR) with what to do, instead of waiting for the timeout.
- Saved debates carry a format version; debates from older versions load with current instructions.
- Only one control page can drive debates.
- `unlimitedStorage`, so long transcripts can't fill the storage.
- Pre-commit hook (syntax check + tests), release checklist, and three tests that could never fail now can.

## 0.3.1 — 2026-12-10
- Replies are read from the page as Markdown instead of plain text, so bold, headings, lists, tables and links show in the final answer, the transcript and the downloaded report (and reach the other AI intact). Debates saved earlier stay plain text.

## 0.3.0 — 2026-12-10
Fixes and features from the six-reviewer 1.0 review.

**Safety**
- A round is never sent into the wrong chat: before every send, the chat must still end with the prompt we sent last (or be empty for the first message). A resumed temporary debate must still be temporary.
- No double sends: the "already sent?" check compares the whole message, and a page that got a message but didn't answer is not retried.
- Abort works while a debate runs. Stop now asks for the final answer instead of throwing the debate away, and works while waiting for "Next round".
- Starting a new question while one is paused keeps the paused one in Past debates.
- A reply that is finished but has no Copy button (page changed) is taken after 60 s with a warning, instead of waiting for the timeout.
- Live-test PowerShell helpers can no longer hang (every wait has a deadline).

**Debate**
- "Continue N rounds" after a debate, in the same chats, with a new final answer.
- Final answer must list every name either AI proposed that wasn't shown wrong, with its numbers.
- STATUS line asked for in English, found in the last 3 lines, tolerant of headings/quotes/punctuation.
- The other AI's remaining disagreement is passed on in plain words.

**Page**
- New layout: the final answer first, formatted; live board (round x of N, who is writing, for how long); pause card with what to do and "Show window".
- Download the report as a formatted HTML page or Markdown; copy the answer alone.
- Desktop notification, toolbar badge and tab title when done or paused.
- Past debates: open, delete, clear all.
- Instructions moved under "Advanced", with a warning when an edit would break the debate.

## 0.2.0 — 2026-12-10
Natural relay: plain question, "agree / change your mind / stand by your answer?" rounds, answer-the-question summary.

## 0.1.0 — 2026-12-10
First version.
