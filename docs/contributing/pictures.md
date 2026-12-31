# Pictures of the app

The pictures on the site, in the README and on the store pages come from the real apps, running a made-up shop. One command takes all of them, in dark and light:

```sh
pnpm build && pnpm --filter @ramu/mobile build:browser
node scripts/showcase/capture.mjs            # into output/showcase
node scripts/showcase/capture.mjs some/folder --only desktop-project,phone-question
node scripts/showcase/capture.mjs --tablet   # the phone app at the size of a 13-inch iPad
```

It takes about a minute. The desktop's project is shown with its summary open. The desktop pictures are 1440 × 900 points at twice that size, and the phone pictures 402 × 874 points at three times that size.

## The demos on the home page

Everything a visitor can press on the home page is drawn in HTML, not a picture, and calls no agent. When the app's words, states or colours change, change them there too.

- `apps/site/src/components/home/` has a file for each demo, and `app/` the parts they share: a thread's state, a repository's or project's mark, the frame around each demo.
- A demo is a row of steps. `at('2-4')` shows a part during those steps, `states('0:run 3:ask')` changes its state, and `when('answer', 1)` follows the visitor's choice. `apps/site/src/scripts/demos.ts` moves from step to step.
- Only the opening demo (`follows`) stays in place while scrolling moves it through its steps, down and back up. Every other demo and small piece plays once when it comes into view, never holds the page, and then rests. After a press, what follows from it plays up to the next step whose time ends in `?`; a demo that has left the screen waits on its complete step, ready to be pressed.
- Only `transform` and `opacity` may change.
- `still` names the step that shows without scripts and with Reduce Motion, so it has to make sense by itself.

## The film

```sh
node scripts/showcase/film.mjs                  # into output/showcase/film
node scripts/showcase/film.mjs --keep-shots     # draws it again without opening the apps
node scripts/showcase/film.mjs --stills 4,22.9  # only these moments, as pictures
```

`film-shots.mjs` takes a still of both apps for each moment of the story and notes where the message box, the thread cards and the answers sit. `film.html` lifts those pieces off the stills and moves them. `film-story.mjs` holds every time, line of text, colour and position, for both shapes. It needs `ffmpeg` with x264 and SVT-AV1. A full render takes several minutes and most of the processor, so run it alone.

It writes a 2560 × 1440 master and a tall cut, both at 60 frames a second and once with each song, the site's smaller files, a poster for each shape and a short silent GIF. The site shows the film behind its **Watch the film** button. Narrow screens get the tall cut at 720 × 900 and 30 frames a second, which a phone plays without strain. The masters and the site's videos stay out of Git.

`film-sound.mjs` makes the music and the effects. It takes every time from `film-story.mjs`, so they stay on the picture. After changing only the sound, or `MUSIC` in `film-story.mjs`, which picks the song the site plays, `--keep-picture` puts it on the picture already drawn.

### Rights to the sound

| Part                               | Source                                                       | Model or samples | Terms                                                                 | Date       |
| ---------------------------------- | ------------------------------------------------------------ | ---------------- | --------------------------------------------------------------------- | ---------- |
| Songs `warm` and `bright`, effects | Written and synthesized by `scripts/showcase/film-sound.mjs` | None             | [This repository's license](../../LICENSE), like the rest of the code | 2026-12-27 |

## Where they go

`node scripts/showcase/publish.mjs [folder]` makes the site's pictures, the link preview, the README's pictures and Flathub's from what these commands wrote, and copies the site's film. Check them in with the change they belong to.

Git doesn't hold the site's four videos. They are on a GitHub release of their own, which `apps/site/film.json` names along with each file's checksum, and `pnpm --filter @ramu/site run deploy` fetches them from there. `publish.mjs` writes the checksums of a new film; put its files on a new release, and that release's name in `film.json`, before the change merges:

```sh
commit=$(GIT_AUTHOR_DATE=2026-11-19T00:00:00Z GIT_COMMITTER_DATE=2026-11-19T00:00:00Z \
  git commit-tree "$(git mktree < /dev/null)" -m "The site's videos")
git tag site-media-6 "$commit" && git push origin site-media-6
gh release create site-media-6 apps/site/public/media/film*.mp4 --verify-tag --prerelease --latest=false \
  --title "Site videos 6" --notes "The film on getramu.dev. This is not a version of Ramu."
```

The tag has an empty commit of its own because publishing a release runs the packaging workflows found at its tag, and an early date because Homebrew's update takes the newest release by that date.

## The stores

`node scripts/showcase/store.mjs [folder]` puts a caption in English and Indonesian over each phone and tablet screen, at the sizes the App Store and Google Play take, and draws Google Play's feature graphic. It writes them to `store/<language>` in that folder and uploads nothing. The App Store's screens come from [the iPhone app](#the-iphone-app) and Google Play's from `capture.mjs`, so give each its own folder.

A new version keeps the pictures of the one before it. `pnpm release:store-pictures` compares them and fails when the newest iOS version still has the live version's pictures. It needs `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` and `APPLE_API_KEY_P8`, the key itself.

- **App Store:** `pnpm release:store-pictures upload <folder>/store` replaces the pictures of the newest iOS version. Each new picture is ready at Apple before an old one goes, and at the end the order and checksums are compared. If Apple's server fails partway, run it again: it removes what was left. Apple takes new pictures only before a version is submitted, so do this first; a version that waits for review has to be taken out of it and submitted again.
- **TestFlight** shows testers the pictures of the version that is live in the App Store, so new ones appear there once their version is released.
- **Google Play:** upload the phone pictures and the feature graphic by hand in the Play Console, under the store listing of each language.

## What runs

`scripts/showcase/world.mjs` starts the desktop's own service, the desktop app and the phone app's page for browsers. All three share one temporary folder with its own home folder, repositories, keychain and `PATH`. Your Ramu, accounts and files are neither read nor changed, and the folder is removed afterwards.

- `story.mjs` holds every name and word in the pictures. Change the story there.
- `agent.mjs` plays the story in place of a provider. It writes files, commits and pushes to local repositories.
- `preload.mjs` sets the clock to a fixed morning, answers for GitHub from the local repositories, and hides the computer's load and disk space.
- `pages.mjs` holds what the pictures, the scroll scene and the film all do with a page.
- `capture.mjs` walks through the story and takes the pictures.

The story moves on when `capture.mjs` says so (`world.cue('receipts:finish')`), so the desktop and the phone always show the same moment.

## The phone

The phone pictures of `capture.mjs` show the page for browsers at iPhone size. The iPhone app draws its own tab bar, glass and system font. A pull request's search field is hidden, because the page for browsers lays it over the buttons below.

### The iPhone app

Pictures for the App Store come from the app itself, in the simulators of a 6.9-inch iPhone and a 13-inch iPad:

```sh
node scripts/showcase/device.mjs <simulator's id> phone some/folder    # or tablet
```

It sets the simulator's clock, language and look, prints the link that pairs the app, and then takes commands: `next` moves the story on, `shot <name>` takes a picture and `end` closes everything. Going from screen to screen is up to you.

| After `next` | Take                                                                             |
| ------------ | -------------------------------------------------------------------------------- |
| Once         | `started`: the project                                                           |
| Twice        | `project`, `answer` with the first choice ticked, `pull-request` and `artifact`  |
| Three times  | `done`: the project, once its question is answered in the app                    |

- On the iPad, first choose **Settings → Multitasking & Gestures → Full Screen Apps**, or a mark for resizing the window shows in the corner.
- The app shows real time here. Wait with `done` until its message is older than the time it says the work took.

Look through every picture, and the film's stills, before publishing it. Each should show only names from `story.mjs`. The scripts stop when a page shows the real name of your computer or your user.
