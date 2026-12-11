# Release checklist

Run in the normal debate Brave (no debugging port), **max rounds 1**, before tagging a release. Note the date and result in CHANGELOG.md.

1. `npm test` passes (the pre-commit hook runs it too); `brave://extensions` shows the new version after reload.
2. Clicking the toolbar icon twice opens **one** control page; opening `control.html` in a second tab shows "already open".
3. Logged out of one site → the debate pauses with "Log in…", nothing is sent.
4. Temporary debate: both chats really are temporary; the question arrives exactly as typed (plus the questions line if enabled); replies show formatted (bold, lists, tables) on the page.
5. Clarifying questions: a deliberately vague question → the questions card appears, a notification fires; answering continues and both chats get the answers; Skip works.
6. Close the control page mid-reply, reopen, Resume → no double send; the reply is picked up.
7. Open another chat in one work window, then Resume → pauses with "Nothing was sent".
8. Stop & get the answer → a final answer arrives; step mode: Next and Stop both work; Abort while running ends at once.
9. After a debate: Continue 1 round → a new final answer; the report shows the earlier one too.
10. Download report → the HTML opens offline, formatted, final answer first; Markdown download and Copy answer work.
11. Normal-chat mode renames both chats to `[AIF] …`.
12. Minimised window → MINIMISED pause; a covered window and another virtual desktop keep working.
13. Desktop notification + badge on done and on pause.

Live-test helpers (`tools/live-test/*`) talk to a debug-port Brave from WSL; every wait in them is bounded. If one is ever stuck, `Get-Process powershell` on Windows and stop the one whose command line contains `tools\live-test`.
