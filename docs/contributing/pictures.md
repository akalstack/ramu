# Pictures of the app

The pictures on the site, in the README and on the store pages come from the real apps, running a made-up shop. One command takes all of them, in dark and light:

```sh
pnpm build && pnpm --filter @ramu/mobile build:browser
node scripts/showcase/capture.mjs            # into output/showcase
node scripts/showcase/capture.mjs some/folder --only desktop-project,phone-question
```

It takes about a minute. The desktop pictures are 1440 × 900 points at twice that size, and the phone pictures 402 × 874 points at three times that size.

## What runs

`scripts/showcase/world.mjs` starts the desktop's own service, the desktop app and the phone app's page for browsers. All three share one temporary folder with its own home folder, repositories, keychain and `PATH`. Your Ramu, accounts and files are neither read nor changed, and the folder is removed afterwards.

- `story.mjs` holds every name and word in the pictures. Change the story there.
- `agent.mjs` plays the story in place of a provider. It writes files, commits and pushes to local repositories.
- `preload.mjs` sets the clock to a fixed morning, answers for GitHub from the local repositories, and hides the computer's load and disk space.
- `capture.mjs` walks through the story and takes the pictures.

The story moves on when `capture.mjs` says so (`world.cue('receipts:finish')`), so the desktop and the phone always show the same moment.

## The phone

The phone pictures show the page for browsers at iPhone size. The iPhone app draws its own tab bar, glass and system font, so pictures for the App Store come from the iPhone app itself. A pull request's search field is hidden, because the page for browsers lays it over the buttons below.

Look through every picture before publishing it. Each should show only names from `story.mjs`.
