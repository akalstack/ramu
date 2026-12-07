# UI development

The desktop renderer (`apps/web`) uses shadcn/ui on Base UI, Tailwind 4 and Ramu's theme tokens. The phone app (`apps/mobile`) is React Native with its own components (see its [README](../../apps/mobile/README.md)). What each feature does for people is in the [guide](../README.md).

## Components

- Add registry components with `pnpm ui:add <component>`. `apps/web/src/components/ui/` is upstream-owned. Never edit or copy it for Ramu behavior. Build app components beside it, as `components/desktop-button.tsx` does.
- Use the app-owned controls, never raw elements (`sharedButtons.test.ts` rejects raw buttons):

| Control | Use |
| --- | --- |
| `desktop-button.tsx` | Every desktop action |
| `row-button.tsx` | Selectable rows |
| `drag-handle.tsx` | Reorder handles |
| `inline-action.tsx` | Host mutations and external links |
| `desktop-checkbox.tsx`, `desktop-input.tsx` | Form controls |
| `combobox.tsx` | Any choice from a list long enough to search: models, branches, projects, issues |

- Short fixed lists use `Dropdown` (`Menu.tsx`). A list that grows with the person's data uses `Combobox`: every typed word narrows it in any order (`matchesWords` in `packages/shared/src/search/matchWords.ts`), options can carry an icon, a second line and a sticky group heading, and a long list draws its first 200 rows until the search narrows it. Model pickers build their rows with `modelOption` (`models/modelOptions.tsx`), which names a model with `modelLabel` (`packages/shared/src/providers/modelLabel.ts`): its provider's mark and clean name, grouped under its provider or OpenCode route, with the full id in the tooltip. The phone's model sheet uses the same `modelLabel` and `matchesWords`.
- Base UI triggers use `render`, not `asChild`. Dialogs use `onOpenChange(open, details)`.
- `ui.css` maps colors and type to tokens and `styles.css` holds shared sizing. Tailwind preflight is off because Monaco and xterm style themselves.
- Brand marks: `ProviderIcon` for agent providers, `DeviceIcon` for operating systems and `BrandIcon` (`components/brand-icon.tsx`) for forges, hosting platforms and services, typed by `BrandId` in `packages/shared/src/brands.ts`. A mark sits beside the brand's name, never instead of it. Add a mark to `apps/web/src/assets/brands/` with its source in its `SOURCES.md`, then run `node apps/mobile/scripts/gen-assets.mjs` so the phone gets it too.
- Settings sections and their four groups (You, Work and tools, Hosts and devices, App) are listed once in `packages/shared/src/settingsMenu.ts`, which the desktop and the phone both draw. Settings wait for **Save changes**. Settings stored outside app preferences stage through `useStagedValue` (`settings/stagedChanges.tsx`). Lists use `SettingsCard` and `usePaged`.

## Reading text

Every block of Markdown or long-form text reads on one scale, `packages/shared/src/prose.ts`, on both apps. Pick a density and let the shared renderer do the rest:

| Density | Use |
| --- | --- |
| `reply` (default) | Agent answers and anything read like one: user messages, reports, summaries, checkpoints, review diffs, a pull request's description |
| `compact` | Text inside a card or row: thinking, comments, task results, tool output, learned notes |
| `document` | A whole Markdown file, with larger headings and rules under h1 and h2 |

- Desktop: render with `MarkdownText` (`apps/web/src/chat/MarkdownText.tsx`). It sets the text in `.ramu-prose` (`apps/web/src/prose.css`) and draws tables, code, rules and task boxes with `chatMarkdownComponents`. Override only what the surface needs (links, images, plugins). Text that `MarkdownText` does not draw, such as the Markdown editor or a hand-drawn diff, spreads `proseProps(density)`. Set a surface's size or colour with a utility on `className`. Don't restyle paragraphs, lists or headings per surface.
- Phone: render with `Markdown` (`apps/mobile/src/components/Markdown.tsx`) and its `density` prop. The scale follows the in-app text size. The app's native Markdown view draws it with native selection and the Quote, New thread, Ask aside and More menu. A message's text goes through it, never through a selection UI of its own.
- Type tokens: `text-micro` (counts and badges), `text-caption`, `text-control`, `text-body`, `text-chat`, `text-heading` and `text-hero` follow the font size setting. Don't hard-code pixel sizes. Replies use the full column, as cards, code and tables beside them do.

## Motion

`packages/shared/src/chat/presentation.ts` is the shared reference for desktop and phone: 180 ms, a 4-point rise and one easing curve. New blocks fade and rise. History, pagination and recycled rows don't animate. System and in-app Reduce Motion turn it all off.

- Nothing a key opens or closes animates. `lib/keyboardIntent.ts` marks the document from a key press until the next pointer press, and `motion.css` turns off the palette's, menus', pickers' and dialogs' motion while it is set.
- Tooltips wait before the first one shows. The next one within 300 ms shows at once, with no entrance.
- Buttons shrink to 0.97 on press. Full-width rows take the pressed fill instead.
- Floating surfaces (menus, popovers, tooltips, the palette) take their edge from `--shadow-float` or `--shadow-tip`, never from a border.
- Lists, strips and sections hold their space while data loads, so nothing above the pointer moves.
- On the phone, gestures run on the UI thread (Gesture Handler with Reanimated) and settle with the finger's velocity. Sheets are the platform's own.

## Copy

Every visible string goes through `t()` with an Indonesian translation ([Localization](localization.md)). Name things the way the product does: **thread** in copy, `task` in code.

## Navigation

The desktop has one sidebar (`navigation/AppSidebar.tsx`), the same whichever place is open: search, **New thread**, the places, topics and the threads Ramu looks after, with the hosts footer (`navigation/HostsFooter.tsx`) at its foot. A place's own list and filters go in the list column at the start of its page (`navigation/SectionLayout.tsx`), never in the sidebar.

## Command palette

`apps/web/src/palette/` is a set of sources, each its own group. With no prefix it searches files, projects, threads and file text. `>` runs commands and `#` searches file contents. ⌘K opens it on the sources in `palette/everywhereSources.tsx`: threads, topics, pull requests, settings and actions on every connected host. To add a source, write a `PaletteSource` (`palette/sources.ts`) and list it in `Palette.tsx`. A source that waits on the server needs a debounce and a minimum length, and must honour `signal`.

## Shortcuts

Commands and their keys live in `apps/web/src/commands.tsx`. Show the shortcut in the control's title with `formatKeys`.

## Isolated content

Theme previews run on a `ramu-theme:` origin and artifacts (Pages and Docs) on `ramu-content:`. Never render generated documents through terminal or Markdown HTML ([Artifacts](../guide/artifacts.md)).

## Testing UI

Pure parts get unit tests in `apps/web/test`. Visible desktop changes run `pnpm build` then `pnpm test:desktop-smoke`. Include screenshots in pull requests.
