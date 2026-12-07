# Ramu redesign: direction (draft for review, 2026-12-07)

The goal is calm, dense and fast. Ramu looks after many threads on many machines, so the UI should make three things obvious at a glance: **what is running, what needs me, and where it runs**. Everything else stays quiet.

## Principles
1. **One row everywhere.** The sidebar, Needs you, Work, PRs and the phone all use the same row: a lead (status glyph, emoji or line icon), a title, a quiet reason, and right-aligned meta. Rows have a fixed height: 30px for nav, 36px for content lists and 60px on the phone. A row never grows. Long text gets an ellipsis, and detail opens beside it or in a sheet.
2. **One status language.** Five glyphs, the same on desktop, phone, toasts and notifications:
   - running: violet open ring;
   - needs you: amber dot with a halo;
   - failed: red dot;
   - done: green check;
   - idle: hollow grey.
   Colour always comes with shape, so the glyphs work for colour-blind people.
3. **Lists over cards.** A card is kept for live things only: the running-thread strip and the approval. Static content is a plain list with hairlines.
4. **The decision comes to you.** Approvals look the same in the thread, in Needs you and on the phone sheet: the command in mono, one sentence on why, then *Allow once · Always in this thread · Deny*, each with a key.
5. **Where it runs is always visible.** The host shows on every live strip, thread header, approval and phone section. No competitor does this well, and it is Ramu's edge.
6. **Navigation recedes** (Linear): the sidebar sits on the window colour, and content sits on a raised pane.

## Tokens
- **Type:** system SF Pro / Segoe; mono SF Mono. Scale 11 / 12 / 13 (chrome) / 14 (reading) / 16 / 20 / 28. Phone: 15.5 for titles and 13.5 for secondary text. Weights are 400, 500 and 600 only. Times use tabular numbers.
- **Spacing:** 4pt grid (4 / 8 / 12 / 16 / 20 / 24 / 32). The reading column is 680–720px.
- **Radii:** 4 (kbd), 6 (chip), 8 (row, button), 12 (pane, strip, approval), 16 (composer), 22 (phone sheet), full (send, badges).
- **Colour roles** (light / dark):

| Role | Light | Dark |
|---|---|---|
| window (sidebar) | #f3f3f5 | #09090b |
| surface (pane) | #ffffff | #111113 |
| raised | #ffffff | #18181b |
| text / 2 / 3 | #111118 / #50505a / #7c7c87 | #ededf0 / #a5a5ae / #75757f |
| line / line-2 | ink 8% / 13% | ink 7% / 12% |
| accent (Ramu violet, from the logo dot #7d6cff) | #5b47e6 | #8b7cff |
| run / need / ok / bad | #5b47e6 / #b26a00 / #1a7f45 / #c8312b | #9d90ff / #f2b149 / #4cc77a / #ff6f66 |

  Violet is reserved for **running** and the **primary action**. Amber appears only on things that need you.
- **Motion:**
  - Hover and press take 120ms. Enter and leave take 180ms with `cubic-bezier(.2,.8,.2,1)`. Sheets use a spring of about 300ms.
  - Only `opacity` and `transform` animate; height and width never do.
  - **Nothing triggered from the keyboard animates** (Raycast).
  - Lists reserve space: a row that changes state swaps its glyph and keeps its place, so nothing shifts.
  - The running ring is the only looping animation. Reduce Motion turns it into a still ring.

## Icons
- **Emoji for things the person names:** topics, clients and folders' children. Line icons (1.6 stroke, 24 grid, lucide-style) for Ramu's own places and actions. The Ramu mark stands for Ramu itself.
- Status glyphs are not icons. They sit in the same lead slot so the columns line up.
- On the phone, a thread's avatar is its topic emoji, with the status glyph as a corner badge.

## Navigation
- **Desktop:** the icon rail and the chat sidebar become **one sidebar**:
  - search (⌘K) and new thread at the top;
  - then places (Ramu, Work, Needs you, Pull requests, Issues, Routines, Docs);
  - then Topics;
  - then *Threads it looks after*, sorted Needs you → Running → Finished (collapsed).
  - Hosts, Usage, Phones and Settings move to a footer, and Customize moves into Settings (see Functional changes).
  Collapsed, the sidebar becomes a 52px rail of the same icons. The thread inspector (Goal, Checks, Changes) toggles with ⌘\\.
- **Phone:** a native **bottom tab bar**: Chat, Work, Needs you (badge), More. The floating pill on top, which clips "Settings" today, goes away. Chat is one list sectioned by host.

## Functional changes (proposals, not built)
The person said adding, changing, moving or removing features and flows is fine. Each row says what the change replaces and where it shows.

| # | Change | Replaces | Why | Shown in |
|---|---|---|---|---|
| 1 | **One sidebar.** Places, Topics and threads in one column; ⌘1–7 still jump to places | The rail plus a per-section list that changes with each section | Two navigation columns, and the list swapping on every section switch causes layout shift | all desktop shots |
| 2 | **Customize moves into Settings.** Connectors, MCP servers, Plugins and Skills become one Settings section | The Customize rail item (⌘8) | These are set up rarely, so they don't need a permanent spot | — |
| 3 | **A hosts footer.** One popover lists hosts with their status, usage per host and phone pairing | The separate Usage, Connect a phone and account rail items | Where things run is Ramu's edge, so it gets one home | sidebar footer |
| 4 | **Answer from the main chat.** A thread's question or approval shows inside its live strip, with the answer buttons | Opening the thread to answer | Most decisions are one tap; you shouldn't have to leave context | desktop 1 |
| 5 | **A fixed live strip.** At most 3 lines: goal, current step, checks | The growing work card with its button row (Change / Reply / Stop / Open) | It stays compact; Reply, Stop and Open sit in the header | desktop 1 |
| 6 | **Thread inspector** (Goal / Checks / Changes, ⌘\\) and a goal row pinned under the header | Goal and checks living only inside the work card | The state of the work stays visible while you read | desktop 2 |
| 7 | **One approval component.** Allow once / Always in this thread / Deny, each with a key. Typing a reply instead declines and redirects (T3 Code) | Different approval UIs in the thread, Needs you and the phone | One thing to learn; it is safe and fast | desktop 2, desktop 3, phone 3 |
| 8 | **Needs you becomes a triage list.** Waiting / Later / Learned tabs; groups Decide → Failed → Ready for review → Gone quiet; a detail pane; J/K/A/D/L keys | Rows with Retry / Mark done / Not urgent repeated on each row | Actions in one place, inbox speed | desktop 3 |
| 9 | **"Later" with a time.** Until tomorrow, until it changes, or until a date | "Not urgent" with no time to come back | Snoozed things come back on their own instead of going stale | desktop 3 tab |
| 10 | **Brief as one row.** A one-line row at the top of Needs you that opens in full | The large Morning brief card, and "Done for you" as a separate section | Less noise; the brief is still one click away | desktop 3 |
| 11 | **Running and Resources move to Work** | The same sections inside Needs you | Needs you only holds things that need the person | — |
| 12 | **Finished auto-settles.** Finished threads collapse to one row and settle when their PR merges (Claude Code, T3 Code) | A long Finished list that grows | The sidebar stays short | sidebar |
| 13 | **⌘K across every host:** threads, topics, PRs, settings and actions | Today's palette, which works per place | Jump anywhere (Orca, T3 Code) | sidebar search |
| 14 | **At most 2 toasts,** each with an "Open" shortcut chip (Warp) | Toasts without a cap | No pile-up during busy runs | — |
| 15 | **Phone bottom tabs:** Chat, Work, Needs you, More. Settings, PRs, Routines and Docs go under More | The floating top pill, which clips "Settings" | Native feel and thumb reach | phone 1, 3 |
| 16 | **Phone chat sectioned by host,** with the host's online dot; tap a header to filter | One mixed list | You can tell where each thread runs | phone 1 |
| 17 | **Phone approval sheet** with Always in this thread, not only Allow / Deny | Small inline buttons | Thumb-sized; shows the exact command first | phone 3 |

## Before → after → why
| Screen | Before | After | Why |
|---|---|---|---|
| Main chat | Two-line sidebar rows; the work card is a big grey block with a row of buttons | One-line rows. The live strip is a fixed 40 + 3×30px, with a progress hairline and a question answered inline | More threads fit on screen. The card never grows. You can answer without leaving chat |
| Thread | Goal and checks live inside the work card; the approval is a separate UI | A goal row pinned under the header, an inspector with Goal / Checks / Changes, and the approval inline above the composer with keys | You can see the state of the work without scrolling; one approval pattern |
| Needs you | Card rows with three text buttons each; the brief is a large card | A triage list grouped Decide / Failed / Ready / Gone quiet, a one-line brief, a detail pane, J/K/A/D/L keys | Inbox speed (Linear, T3 Code). Actions are in one place, not repeated per row |
| Phone chat | Top pill tabs that overflow; mixed list | Bottom tabs and a list sectioned by host, with the emoji avatar and a status badge | Native feel, and where each thread runs is clear |
| Phone thread | — | Compact header (status · host · time), goal pips, tool rows, a composer with model and access | Same grammar as desktop |
| Phone approval | — | A bottom sheet: command, why, a 50px *Allow once*, then Always / Deny | Safe and thumb-sized; never a blind tap |

## Indonesian
- Rows truncate the reason, never the title's first words.
- Buttons size to their content; there are no fixed-width buttons. "Allow once" becomes "Izinkan sekali", and "Always in this thread" becomes "Selalu di thread ini", which is about 20% longer.
- Section labels are sentence case, so they translate cleanly.
