# Handover: Ramu v2.0.0-alpha.7 (2026-12-08)

The person asked to move the rest of the alpha.7 work to the mini M4 host: "push all changes to main and handover to mini m4". Everything below is on `origin/main`. Nothing is bumped or tagged, and no release workflow has run for alpha.7.

## What is in this folder

- `release-notes-v2.0.0-alpha.7.draft.md`: user-facing notes for everything since v2.0.0-alpha.6, grouped by area. They include the four fixes listed below. Add whatever lands next before you release.
- `design/`: the approved redesign:
  - `DIRECTION.md`: tokens, principles and functional changes;
  - `POLISH.md`: the motion and layout audit, with its open **Next** items;
  - `FIDELITY.md`: the mockup-versus-app audit;
  - `RESEARCH.md` and `PERSON-NOTES.md`;
  - `mockups/`: HTML, `ramu.css`, `kit.js`, `side.js` and `phone.js`;
  - `shots/`: the renders, light and dark;
  - `render.mjs`, which renders them.

  The copy was cleaned for this public repository: a real client topic in the mockups is now "Northwind Freight", the renders were redone from the cleaned HTML, and the screenshots of the real app (`shots/phone-alpha7`, `built/`, recordings) were left out. To re-render, from the repo root: `CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node docs/handover/alpha7/design/render.mjs [name-filter]`.
- `briefs/`: the orchestration and autonomy brief and the Ramu chat Files brief, without their screenshots.

This folder is excluded from Prettier, ESLint and knip (`.prettierignore`, `eslint.config.mjs`, `knip.json`), so its copies stay as they were written.

## On main for alpha.7

Everything since v2.0.0-alpha.6 (see the notes draft), ending with:

| Commit | What |
| --- | --- |
| 4e777f2ef, 83cab57d4, 718ae728f, 3be992f8c, 4e471c6a4, 4cc673478, 10bbad864 | The redesign: tokens and glyphs, one sidebar, the live strip and inspector, Needs you triage, approvals, phone tabs |
| ee042decd | Image viewer fits the whole picture |
| 82768d9c3, 0143c58a6 | Resource tools and Storage |
| 1f5f6989a | Motion, press states and layout-shift polish |
| 82a967ee1 | Sandboxes keep their own Ramu folder (never the real `~/Ramu`); a no-project thread's empty folder is removed when it is done or archived; shorter folder names |
| c613d19c6 | Design fidelity: shadows, button type, radii and chips match `ramu.css` |
| baee0bbbe | The desktop saves the light or dark choice (device state refused the `appearance` key), and native menus and dialogs follow it |
| 7bae46d28 | An open thread takes the whole pane: Work's list column steps aside, and Esc, ⌘[ or Work in the sidebar returns to it with filters and scroll kept |

Verification on this Mac:
- **c613d19c6 plus the appearance fix:** `pnpm check` (format, lint, knip, typecheck, every test suite, release script tests, build) and `pnpm test:desktop-smoke` passed, and `~/Ramu` gained no entries during the run.
- **The full-pane thread change:** lint, the web and shared typecheck, the web tests (1,311), `pnpm build` and the desktop smoke test passed.

## Still to do, in order

1. **Build the Work page to match its mockups.** Not started.
   - Desktop: `design/mockups/desktop-4-work.html`.
     - Header: "Work", a summary such as "3 running · 2 need you · 1 waiting for room", Stop idle agents, and New thread.
     - One filter bar of shared chips: State, Project, Host, Group by. A small filter field (`/`) sits on the right.
     - One full-width list grouped by Needs you, Running, Waiting for room (showing what it waits for), Ready to land (including waiting pull requests), then a collapsed "Finished today". Each 36px row has the glyph, the title, the reason with a coloured state word, the project with its emoji, the host, +/− and the time.
     - A 300px right rail: Hosts cards (room for agents, memory, storage with Low disk and Free up space) and pinned live pages.
     - Opening a thread already takes the full pane (7bae46d28).
   - Phone: `design/mockups/phone-4-work.html`.
     - The large title "Work" with +.
     - A segmented control: Threads | Hosts.
     - A horizontal strip of host cards.
     - Filter chips.
     - Sectioned 60px rows with an emoji avatar and a status badge.
     - The Hosts segment holds the full resources and storage per host.
   - Reuse the existing Work data, resources and storage code, with nothing new on the server. Keep the shared Row, Chip and token components.
   - Take side-by-side screenshots against the mockup, light and dark, using a temporary profile (`RAMU_USER_DATA=$(mktemp -d)/profile RAMU_E2E_HEADLESS=1 RAMU_FAKE_AGENT=1`). Only the installed profile uses `~/Ramu` now.
2. **Mockups, then builds, for the pages that have none yet.** Make them in `design/mockups` with the same kit, then build each:
   - Desktop: Pull requests (list and detail), Issues, Routines, Docs, Settings, Connectors and skills, the topic page, review changes, Resources and Storage, ⌘K, and the hosts popover.
   - Phone: More, Settings, and Pull requests.
3. **Release v2.0.0-alpha.7, desktop and phone,** with the steps below.

## Known issues

- **The ship tool offers a pull-request flow** even though this repository's `ramu.json` sets `deliver.mode` to `push`. Push finished work straight to `main` instead; opening pull requests isn't wanted here.
- **Phone changes are untested on a device.** The redesign, fidelity and polish phone changes passed the phone unit tests and the Expo web build, but not a real iPhone or Android phone. Check them on TestFlight and in Play closed testing after the release.
- **POLISH.md items still marked Next:**
  - 23: Work overview sections pop in.
  - 24: the Needs you brief row appears late.
  - 25: Storage button labels change width.
  - 26: long strip questions hide Reply.
  - 27: phone Chat by host grows as it loads.
  - 28: the largest phone text sizes clip fixed rows.
  - 29: phone image viewer springs.
  - 30: phone keyboard inset on the JS thread.
  - 33: Work overview count cells.
  - 34: the collapsed rail's "99+" badge.
  - 35: offline triage rows can't be selected.
  - 36: the phone chip's weight changes on selection. This one is for the person to decide.
  - 37: haptics on navigation.

  The Work page rebuild replaces the overview that 23 and 33 are about.

## Release steps

Use Node 26 and keep `RAMU_SOCKET` and the Git author variables out of the environment:

```sh
export PATH="$HOME/.local/share/fnm/node-versions/v26.13.1/installation/bin:/opt/homebrew/bin:$PATH"
unset RAMU_SOCKET RAMU_FOLDER GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL
```

1. **Check on main's head** in a clean checkout:

   ```sh
   pnpm install --frozen-lockfile
   pnpm check
   pnpm test:desktop-smoke
   ```

   Fix anything red on `main` and check again. Never tag a commit that hasn't passed both. If only the browser-driving server tests fail, rerun them alone first, because they time out on a busy machine.
2. **Prepare:** run `pnpm release:prepare 2.0.0-alpha.7`. It sets every workspace `package.json` to 2.0.0-alpha.7 and writes `releases/v2.0.0-alpha.7.md`. Replace that file's generated commit list with `docs/handover/alpha7/release-notes-v2.0.0-alpha.7.draft.md`, updated with what landed since. You don't bump the phone version by hand: `apps/mobile/app.json` keeps the store version 2.0.0, `app.config.js` shows the release version, and EAS increments the build numbers remotely (`appVersionSource: remote`, `autoIncrement`).
3. **Commit and push:**

   ```sh
   git add package.json apps/*/package.json packages/*/package.json releases/v2.0.0-alpha.7.md
   git commit -m "chore(release): v2.0.0-alpha.7"
   git fetch origin && git log HEAD..origin/main    # must be empty
   git push origin HEAD:main
   ```

4. **Tag:**

   ```sh
   git tag -a v2.0.0-alpha.7 -m "Ramu v2.0.0-alpha.7"
   git push origin v2.0.0-alpha.7
   ```

   The tag push also starts the **Mobile release** workflow (`.github/workflows/mobile-release.yml`), which builds iOS and Android on EAS and auto-submits iOS to TestFlight and Android to Play's closed testing track (`alpha`). It needs the `EXPO_TOKEN` secret.
5. **Draft:** with the tag checked out and a clean tree, run `pnpm release:draft v2.0.0-alpha.7`. It runs `release.yml` and prints the run. Watch it with `gh run view <id> --json status,conclusion`. If it fails on a macOS network timeout, rerun it once with `gh run rerun <id> --failed`.
6. **Verify and publish:**

   ```sh
   pnpm release:verify v2.0.0-alpha.7
   gh release view v2.0.0-alpha.7 --json isDraft,assets
   gh release edit v2.0.0-alpha.7 --draft=false --latest
   ```

   For `gh release view`, compare the asset count with v2.0.0-alpha.6. It should have macOS arm64 and x64, Windows x64, Linux x64 and arm64, and their SHA256SUMS files.
7. **Downstream:** publishing starts `npm release`, `Linux repositories` and `Arch User Repository`. Find them with `gh run list --json workflowName,status,conclusion,event,headBranch` (event `release`, this tag), and watch each with `gh run watch <id> --exit-status`.
8. **Phone:** watch the Mobile release run for the tag to the end, then check the EAS builds and submissions from `apps/mobile` (`eas build:list`, `eas submit:list`) for the TestFlight and Play build numbers.
   - A code or config problem: fix it on `main` and rerun the workflow with `workflow_dispatch` and the platform.
   - A missing secret or a store account problem: stop and tell the person exactly what to do.
9. **Don't update the Ramu app on a host** from a thread running inside it. Ramu's chat does that after the report, because installing restarts the app.
