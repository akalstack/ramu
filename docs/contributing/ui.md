# UI development

The desktop renderer (`apps/web`) uses shadcn/ui on Base UI, Tailwind 4 and Ramu's theme tokens. The phone app (`apps/mobile`) is React Native with its own components (see its [README](../../apps/mobile/README.md)). What each feature does for people is in the [guide](../README.md).

## Principles

- The desktop and the phone have the same features. The phone does each one the native mobile way (sheets, long press, swipes, the system share and keyboard) instead of copying the desktop layout, so neither device leaves a person stuck and each feels at home.
- Remove a feature a person would not reach for or understand, rather than hide or explain it: every control on screen costs attention.

## Design language

The UI is calm, dense and fast. At a glance a person sees what is running, what needs them and where it runs.

- **Few surfaces, one hairline.** The main screen is two greys: the sidebar and the work area, which reaches the window's edges. One hairline parts two panes and nothing else does: no ringed boxes around a pane, no line under a toolbar, none above a footer. Hierarchy comes from weight and grey (`foreground`, `--text-2`, `--text-3`).
- **One reading column.** The transcript, its cards and the message box share one centred column (`--chat-column-width`, 720px). A thread's title floats over the transcript, which fades out beneath it.
- **Secondary actions wait.** What a row or a section heading can do shows on hover, on keyboard focus and while it is in use (a filter that narrows the list). It keeps its room, so nothing shifts, and stays in the tab order with its label. A list row's button takes the time's place at the end of the first line (`action` on `Row`), never a place over it. States, counts and warnings always show.
- **Say it once.** A sidebar thread row shows its branch icon only for a worktree, and its provider mark on hover, right before the row's buttons on projects and threads. Places sit a step quieter than the threads at work.
- **One row everywhere.** Sidebar, lists and the phone share one row (`list-row.tsx`): a lead (status glyph, emoji or line icon), a title, a quiet reason and right-aligned meta. Rows have a fixed height (30px navigation, 36px content lists, 68px on the phone) and never grow; long text truncates the reason before the title. A thread list row (48px on the desktop) has no lead, so its title keeps the width: its status glyph sits before its time at the end of the first line, in the same colour, and its one status word ends the second line after its repository, then its pull request or a branch whose name says more than the title (`threadRowFact` in `packages/shared` decides both, for the desktop and the phone). A branch Ramu named after the thread (`ramu/<slug>`) stays in the thread's details; main or a branch the person chose shows. One word only: one that asks the person, then the state, and with none of those the pull request's stage. A thread waiting its turn, or on threads it started that still work, has no word: its mark says it, with its place in line or what it waits on in the mark's tooltip. The host shows only with more than one host, and never for this computer. A project's row leads with a round chat mark (20px in the desktop sidebar, 32px on the phone) and a thread's with nothing, so the two read apart at a glance. A project's own row under **Projects** leaves out its chat app's name, which the section or its group already says, and is one line (32px on the desktop, 44px on the phone) when nothing is left for its second line; `chatsParts` in `packages/shared` decides the section's list and groups for both. The status word never truncates; the repository and branch give way first. An idle thread shows only its time, a finished one only its check and time, and finished work whose changes wait for you says **Review changes**. The state word keeps its width and the branch truncates before it. Work under way (working, waiting, asking) has a bright title; a done or idle thread's title is muted, a step less while it is unread, and an unread row has a small dot after its title. A project with threads ends its second line with how they stand, each count in its state's colour (**2 working · 1 needs you**, `threadBoardStatus`), and nothing nests under it: its threads list beside the conversation. `chatThreadList` and `chatsShown` decide the Threads section's and the Projects section's rows.
- **One line for what a list holds back.** A thread or project list ends its open rows in one 24px caption line (`ThreadFoldLine`, 44pt on the phone, so each half is a whole touch target), such as **10 more · 32 done**, never in a row for each count. Each half is its own button, opens in place and then offers the way back. A thread that needs the person is never held back, and a single row is shown instead of being counted unless the person closed that part (`threadFold.ts` in `packages/shared` decides both).
- **A fold turns its arrow, nothing else.** Open or closed, it has no fill, and a mouse click leaves no box, outline or row buttons behind; those stay only for keyboard focus (`focus-visible`, never `focus-within`). `Button` does this for every button with `aria-expanded` and no `aria-haspopup`: it lets go of the focus a mouse click gave it, or the next key press would draw the ring there. Only a button whose menu, list or dialog is open keeps a fill, with the `popup-open:` variant; never fill on `aria-expanded:`. A name is edited in its own line, at the title's place and size, and the row's buttons, marks and time step aside.
- **The person's fold holds.** Whatever opens and closes stays as the person left it, remembered per group on the device where the group lasts. Closing hides every row in one click, the selected one too, and the group's own line takes the selected row's text colour (`aria-current`) instead, with no fill. New data, state changes, reconnects, remounts and restarts never open or close a group they touched. Only going to an item inside another way opens a closed group, once: the desktop's sidebar uses `useRevealOnArrival` (`navigation/folds.ts`), not a change of the selection. On the desktop `useFoldChoice` (`lib/folds.ts`) keeps a lasting group's choice on the device and `useKeptState` keeps what is open in a page while the window runs; the phone keeps choices as drafts and uses `useKeptState` (`runtime/keptState.ts`). A transcript's folds live in `OpenMemory` (`packages/shared/src/chat/openFolds.ts`), which keeps what Ramu opened by itself (`openByItself`) apart from the person's choices, so a new turn folds only the former. Never let data override a choice, name a group by its place in a list, or keep its state in a component that unmounts while the group stays.
- **One status language** (`status-glyph.tsx`, the same on desktop, phone, toasts and notifications): running is a violet dot with a slow halo, needs you an amber dot with a halo, failed a red dot, done a green check, idle a hollow grey circle. Colour always comes with shape.
- **Colour has a job.** Violet is for running and the primary action. Amber is only for what needs the person. A pull request has one status, chosen by `pullRequestStatusOf` in `packages/shared`, and one colour per status: red when something is broken, amber when a person needs to act, green when it can merge, grey while it waits on others.
- **Lists over cards.** Cards are for live things (a running thread, an approval); static content is a plain list whose rows are parted by space, never by a hairline. A hairline sits only between the rows of a grouped card (settings), or between really different content.
- **Where it runs is visible** on every live strip, thread header, approval and phone section.
- **A card about a thread reads the same on both apps** (`packages/shared/src/chat/threadCard.ts`): the status glyph, the state word in its status colour, the title, and its repository when that is not the one being read; the provider and model are in the opened row. A thread's row offers **Don't report back** while that thread still reports to the one showing it, and a project's rows offer **Review changes** only for what its agent changed.
- **What an agent writes between its calls is for the person, like its answer** (`packages/shared/src/chat/turnNotes.ts`): it reads in the full text colour while the turn runs, once it is done and in opened steps. Only the note a turn was cut off on is quieter, so it is not taken for an answer. The steps of a turn at work share one left edge and one 8px gap; only an answer has action buttons. Both apps read the same cases in `packages/shared/test/fixtures/progressNotes.ts`.
- **In a transcript the shape says what a row is.** Everything beside messages and tools is one `TranscriptRow` (in `apps/web/src/chat` and `apps/mobile/src/components`), in one of three shapes. What **needs the person** (`asks`) is a card with a border, a neutral fill and one main button. What the person can **open** (`card`: a thread, routine, recording, artifact, a reply's changes) is a quiet card with a light border, no fill and no shadow, and a press anywhere but its own buttons opens it, so it has no Open button. What **happened** is a small grey line. A card that asked becomes a line once it is answered, or the card of what it started. A card has its title first and its state at the right, then a line that begins with what it is (`meta`: "Thread · ramu · 52m"); its arrow folds the rest away. Titles shorten in a narrow pane; the state and the main button stay whole. Say a thing once: name a repository per row only where the rows differ. A thread has one card, which stays where it first showed and changes in place; news after the person wrote again is a line where it arrives. Three or more small lines in a row fold into one ("3 updates"); what needs the person or failed never folds, and the folded line says when it holds an Undo. What is still going reads brighter. Its fill, under the pointer or a finger, covers the whole row with the same room on every side and reaches past the reading column, so marks stand in one 16px column and words in another whatever kind of row it is, tool calls and agents included; the time and the buttons are on the title's first line, and every other line starts under the title. The phone's values are `transcriptRow` in `apps/mobile/src/theme/scale.ts`; use them for a new row rather than its own numbers. What happened comes before the title (**Marked done ·**, **Message from ·**), so a long title never hides it, and the icon says what happened, never which provider did it; the icons and labels are listed once in `eventMarks.ts`. Small rows of one family back to back fold into one that counts them (`eventRuns.ts`), and the closed row still says when one inside failed or needs the person. What a thread's row says comes from `packages/shared/src/chat/threadRowView.ts`, and which row shows a report from `reportPlaces.ts`.
- **An opened call is one bordered box** (`ToolBlock` on the phone, `TOOL_CARD_CLASS` on the desktop): what it was given, a hairline, what it returned, with no fill, no shadow and no heading words, and more room under the box than inside it. Its cuts follow `toolPreview` in `packages/shared/src/chat/toolLog.ts`: code keeps its lines and scrolls sideways, sentences wrap, and **Show all** is there only when lines are hidden. On the phone an action on the call goes at the foot of the box, never beside the row's title. Its colours follow `packages/shared/src/chat/toolLanguage.ts`: only what the tool, a field's name or a file name says, or what parses as JSON, is coloured; words, failures and anything uncertain stay plain.
- **What is true now sits at the message box; what happened stays in the transcript.** A state of the whole thread (its pull request, a limit, a paused queue, waiting for room, done) is a row of the one strip above the message box (`ThreadStateStrip` in both apps), never a card at the end of the transcript. `threadStates` in `packages/shared/src/chat/threadStates.ts` decides which states count, their order and their words; add a new one there. The strip shows the first and counts the rest, which open over the conversation, so its height never changes with them. The words are cut short before the action is. Only a finished state can be closed or goes once seen (`seenKey`). A request whose card is in view is not repeated.
- **A fill never touches what it holds.** A row's hover, pressed or selected fill leaves the same room on both sides, and no parent cuts it off. Where the words must stay on a column's edge, the fill reaches past it: the phone's bare transcript rows spread `ROW_FILL` (`TranscriptRow.tsx`), and `rowFills.test.mjs` rejects a rounded pressed fill with no room.
- **Chips** (`CHIP_CLASS`: toggles, choices, small labels) are 28px capsules. A toolbar control that opens something, such as a filter, a sort or a saved view, takes `TOOLBAR_CONTROL_CLASS`: the same height and fill with the 8px control corner, like the search field and buttons beside it. Both change only their fill on hover.
- **A file on a message** is one 24px chip (`Attachments` in `apps/web/src/composer`, `ContextChip` on the phone): its icon, its name cut in the middle, and its size, whose place the remove button takes on hover or keyboard focus. A picture is a 56px thumbnail. The words scroll below the files with a steady gap; on the desktop they fade over 12px at an edge with more beyond it, and the caret stays clear of the fade.
- **A scroller fades at an edge with more beyond it** (`scroll-fade-y`, `scroll-fade-x`), over 12px, and never at rest at its first or last line. The size, and the room that keeps a caret or a focused row clear of the fade, are set once in `ui.css`. Put a fill or a border on a box around the scroller, or its edges fade with the text, and keep a sticky heading out of it. `scripts/check-built-styles.mjs` checks that the fades survive the build.
- **Toasts:** at most two at once; newer ones wait.
- **Icons:** emoji for things the person names, line icons for Ramu's own places and actions.
- **Type has roles.** A page title is the heading size (the phone's large title on its tab pages), a section title the large size, and a title inside a card or row is never bigger than reading text: 13 over a 12 second line and meta on the desktop and in the phone's cards (`font.cardTitle`), 15 over 13 in the phone's list rows. Weight sets a card title apart, not size, and a title is one step above the line under it.
- **Tokens** (type scale, spacing, radii and colour roles for light and dark) live in `packages/shared/src/tokens.ts`; `ui.css` and `styles.css` map them for the desktop.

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
| `combobox.tsx` | Any choice from a list long enough to search: models, branches, repositories, issues |

- **Long lists have search.** `listHasSearch` (`packages/shared/src/search/listSearch.ts`) is the one threshold: more than seven entries. `Dropdown` (`Menu.tsx`) opens such a list as a `Combobox` by itself, and `Menu` puts the same field over a long list of items with `selected`, or with `pick` where there is no tick to show; a menu of actions gets none. A fixed scale such as font sizes says `plain`. On the phone, a sheet that picks from the person's items is a `PickSheet`, and one such group beside other fields a `PickGroup` (`components/PickSheet.tsx`).
- A choice that needs search at any length, a second line or many groups uses `Combobox` directly: every typed word narrows it in any order (`matchesWords` in `packages/shared/src/search/matchWords.ts`), options can carry an icon, a second line and a sticky group heading, and a long list draws its first 200 rows until the search narrows it. Model pickers build their rows with `modelOption` (`models/modelOptions.tsx`), which names a model with `modelLabel` (`packages/shared/src/providers/modelLabel.ts`): its provider's mark and clean name, grouped under its provider or OpenCode route, with the full id in the tooltip. The phone's model sheet uses the same `modelLabel` and `matchesWords`.
- Every page draws its top from `components/page-header.tsx`, and every control in these rows is 28px (`pageHeaders.test.ts` rejects a page that writes its own):
  - `PageHeader` is the page's row: its mark and title, its tabs, then its actions.
  - `ListToolbar`, with `ToolbarSearch` and `ToolbarFilter`, sits over a list, at the header's 20px sides and with no line under it. A set of filters is a dropdown, as wide as its value up to 240px. Once it narrows the list, a clear button takes its chevron's place inside it. When the row runs out of room the search shortens first, then the longest filter, and hovering a cut value shows all of it.
  - `ToolbarButton` is a quiet action in a header or toolbar (Import, Templates, Customize), and `RefreshButton` reads a list again, with when it was last read in the same button.
  - `ListDetail` (`components/list-detail.tsx`) puts a page's list beside the open item. In a page too narrow for both, one of them has the whole width, and the item gets a way back to the list. The file column follows the same rule in its panel. `lib/listDetail.ts` holds the rules and `useRoom` measures the space, so a new list and detail uses these instead of a breakpoint of its own. The hidden one stays mounted, so its scroll place, filter and drafts are kept.
  - A layout inside a page or panel answers to that space (`useRoom`, or a container query such as `@[480px]/detail:`), not to the window: a sidebar or an open panel can leave it far less.
  - `DetailHeader` in `DETAIL_COLUMN_CLASS` tops a chosen item: where it lives and its actions in one row, then its title, then where it stands. The item's main action sits below, beside what it acts on.
- A host is named by `components/host-picker.tsx`: `HostPicker` where another host can be chosen, which turns into the plain `HostLabel` when there is no choice. A page leaves both out when the person has one host.
- Hosts that are offline take one quiet line above a list, however many there are, never a card or a line each: `OfflineHostsLine` (`components/offline-hosts.tsx` on the desktop, `components/OfflineHosts.tsx` on the phone).
  - `offlineNotice` in `packages/shared/src/offlineHosts.ts` words it for both apps, and `useAwayHosts` says which hosts count, so a short reconnect never shows it.
  - It opens to each host, when this page was last read from it and **Try again**; whatever else needs explaining goes there, once.
  - Rows last read from an offline host stay where they were with a muted title and `OfflineMark`. Never dim a row with opacity: its text must stay readable.
  - When nothing at all is saved, the page's empty state says so instead (`useOfflineEmpty`).
  - The line keeps its room while every host answers, so the list never moves. Notices above it are only for what the person can act on, such as an expired sign-in or a failed read.
  - A message about one thing on one host, such as an open thread, says so in its own place.
- The speech bubbles icon (`MessagesSquare`) starts or opens a thread. The arrow-out icon (`ExternalLink`, `ServiceLink`) only marks what leaves Ramu.
- Base UI triggers use `render`, not `asChild`. Dialogs use `onOpenChange(open, details)`.
- `ui.css` maps colors and type to tokens and `styles.css` holds shared sizing. Tailwind preflight is off because Monaco and xterm style themselves.
- Brand marks: `ProviderIcon` for agent providers, `DeviceIcon` for operating systems and `BrandIcon` (`components/brand-icon.tsx`) for forges, hosting platforms and services, typed by `BrandId` in `packages/shared/src/brands.ts`. A mark sits beside the brand's name, never instead of it. Add a mark to `apps/web/src/assets/brands/` with its source in its `SOURCES.md`, then run `node apps/mobile/scripts/gen-assets.mjs` so the phone gets it too.
- Settings sections and their five groups (You, Agents, Tools, Hosts and devices, App) are listed once in `packages/shared/src/settingsMenu.ts`, which the desktop and the phone both draw; a renamed or merged section keeps its old id in `SECTION_ALIASES`, and `settingsLinkSection` resolves links. Each row's title, help and options live in `packages/shared/src/settingsCatalog.ts`. A change applies at once with **Undo**; text fields save on blur or Enter. A setting applies to every host unless `packages/shared/src/settingScopes.ts` says otherwise, and a row names its scope (host, device or hybrid) only when it differs from its page's, so the common case reads without labels. Settings stored outside app preferences stage through `useStagedValue` (`settings/stagedChanges.tsx`). Lists use `SettingsCard` and `usePaged`.


### Buttons

Pick a button's variant by its role and its size by where it sits. Don't restyle a button's height, padding, corner, label size or colour for one surface. `desktop-button.tsx` holds the classes, and the phone mirrors them.

| Variant | Role |
| --- | --- |
| `default` (primary) | The one main action of a surface (Save, Send, Approve). Accent fill. When disabled it drops to the quiet raised fill. One per surface. |
| `secondary` | Every other action beside it (Cancel, Edit). Quiet `--fill`. `outline` draws the same way. |
| `ghost` | Toolbars, rows, cards and icon actions. Muted text that fills on hover. |
| `destructive` | Confirms a destructive act (Delete, Discard). Darkened error fill. |
| `link` | Text that acts inside a sentence (`InlineAction`). |

| Size | Height | Sides | Label | Icon | Gap |
| --- | --- | --- | --- | --- | --- |
| `lg` | 32 | 12 | control, medium | 16 | 6 |
| `default` | 28 | 10 | control, medium | 16 | 6 |
| `sm` (`xs`) | 24 | 8 | caption, medium | 14 | 4 |
| `icon` | 32 | — | — | 16 | — |
| `icon-sm` | 28 | — | — | 16 | — |
| `icon-xs` | 24 | — | — | 14 | — |

- Corners follow the control's role, from one token on each platform: `--radius-control` (desktop) and `radius.control` (phone), 8px.

  | Shape | Where |
  | --- | --- |
  | 8px control corner | Text buttons in cards, dialogs, forms, settings, list rows, tool and report cards; toolbar actions and desktop icon-only toolbar buttons; the message box's model and access pickers; desktop toast actions and their ✕; text fields, selects, dropdown triggers and menu rows; search fields. |
  | Capsule or circle (`--radius-full`, `radius.full`; `round` on the desktop `Button`) | Floating controls (the phone's floating bar and glass buttons, go to latest, a header's "Next: needs you", overlay arrows), chips, badges and status pills, the message box's round buttons (send, stop, mic, dictation), tab pills, the phone's list search, the phone's icon-only buttons, and the actions and ✕ of the phone's toasts and banners. |

  A round button that runs full width or whose words wrap keeps the corner. Cards, panels, dialogs, multi-line fields and the message box keep their own larger corners.
- Toasts and banners, one line or many, have the 12px pane corner (`--radius-m`) on the desktop. On the phone they take a 24pt corner (`radius.notice`), concentric with their 32pt round buttons set 8pt in from the edge.
- An icon-only button needs an `aria-label` (the types require it). The label is also its tooltip unless it sets a `title`.
- Tooltips are the `title` attribute, which `TitleTooltips` draws as Ramu's one tooltip (`lib/titleTip.ts` decides when); never add a second tooltip mechanism or let the system's native tip show beside it, and never set a `title` that only repeats visible text. Give a control with visible text a `title` only when it adds something: a shortcut, why it is disabled, or details the control does not show. A tip stands clear of the fields beside its control, and stays away when no side is free. Truncating text (a row title, a path, a branch, a chip) may carry its own text as its `title`: the tip shows only while the text is cut off. `Row` does this for a text title, so pass `tooltip` only for details the row does not show. Text that opens nothing when clicked needs no `title` to be readable: while it is cut (`truncate`, a line clamp), the same layer shows all of it, in a tip the pointer can go into to select and copy, and Tab stops at it. Text with its own Show more takes `data-opens-whole`. On the phone, use `CutText`, which opens in place on a tap; never inside a row that opens something, whose tap it would take.
- A disabled button with a `title` stays focusable so its tooltip can say why. A working button stays disabled in place, and its label ends in "…" (Saving…).
- An icon action inside a chip or a field (a chip's ×, a search field's clear) may shrink to 20px with `size-5`.

### Form controls

Fields line up with the buttons beside them: a 32px field sits next to an `lg` or `icon` button, and a 28px field next to a default button, a chip or a dropdown.

| Control | Look |
| --- | --- |
| `Input` (`desktop-input.tsx`) | `default` 32px in forms, dialogs and settings. `sm` 28px in toolbars and filter rows. `inline` for renaming inside a row. 10px sides, `--field` fill, no outline, the 8px corner, control text, placeholder in `--text-3`. |
| `Textarea` (`desktop-input.tsx`) | The same field, at least 64px tall, with 8px above and below. Mark a caller's own minimum height important (`min-h-20!`): the page reset clears a plain one. |
| Focus, error, disabled | Focus draws the neutral `--line-2` edge with no glow. `aria-invalid` draws the `--bad` edge. Disabled fades to 40%. |
| `SearchField` | An `Input` with the search mark and a clear button. `size="sm"` takes the toolbar controls' fill and height; both sizes keep the fields' corner. The filter above a sidebar or file list takes `LIST_FILTER_INPUT`, a quieter fill. The sidebar's takes a navigation row's height and corner. A field's fill and the filter button beside it always show, never only on hover. |
| `Dropdown`, `Combobox` | The field's fill and corner. The trigger is 32px in a form and 28px in a toolbar or Settings row. |
| Menu items | At least 28px, 4px by 8px padding, 8px gap, control text, 14px muted icons, shortcuts in caption `--text-3`, 4px separators. A destructive item uses `text-bad`. |
| `Checkbox` (`desktop-checkbox.tsx`) | 16px, a 4px corner, the primary fill when checked. |
| `Switch` | One size, coloured by `--switch-on` and `--switch-off`. |
| `SegmentedControl`, tabs that read as one | 24px items on a 2px track, 28px in all, so they line up with buttons. The chosen item is raised. |
| Labels and help | A label stacks 6px above its field in caption text. Help and error text sit below in caption text, with errors in `text-bad`. |

## Reading text

Every block of Markdown or long-form text reads on one scale, `packages/shared/src/prose.ts`, on both apps. Pick a density and let the shared renderer do the rest:

| Density | Use |
| --- | --- |
| `reply` (default) | Agent answers and anything read like one: user messages, reports, summaries, checkpoints, review diffs, a pull request's description |
| `compact` | Text inside a card or row: thinking, comments, task results, tool output, learned notes |
| `document` | A whole Markdown file, with larger headings and rules under h1 and h2 |

- Desktop: render with `MarkdownText` (`apps/web/src/chat/MarkdownText.tsx`). It sets the text in `.ramu-prose` (`apps/web/src/prose.css`) and draws tables, code, rules and task boxes with `chatMarkdownComponents`. Override only what the surface needs (links, images, plugins). Text that `MarkdownText` does not draw, such as the Markdown editor or a hand-drawn diff, spreads `proseProps(density)`. Set a surface's size or colour with a utility on `className`. Don't restyle paragraphs, lists or headings per surface.
- Phone: render with `Markdown` (`apps/mobile/src/components/Markdown.tsx`) and its `density` prop. The scale follows the in-app text size. The app's native Markdown view draws it with native selection and the Quote, New thread, Ask aside and More menu. A message's text goes through it, never through a selection UI of its own.
- Type tokens: `text-micro`, `text-badge` (badges and counts), `text-caption`, `text-control`, `text-body`, `text-chat`, `text-heading` and `text-hero` follow the font size setting. Don't hard-code pixel sizes. Replies use the full column, as cards, code and tables beside them do.
- Sizes and colours merge separately: in `cn(…)` the last size wins over other sizes and the last colour over other colours, so `cn('text-badge', 'text-need')` keeps both. `apps/web/src/lib/cn.ts` tells the merge the theme's size names, and `import { cn } from 'cn'` reaches it everywhere. A new `--text-*` in `ui.css` needs its name there; `classMerge.test.ts` fails until it has it.
- Code: what the machine was given or printed (commands, paths, patterns, output, diffs) is set in the code face (`--mono` on the desktop, `font.mono` on the phone), at the caption step (`--font-code`) or inline code's 0.86 of the text around it (`PROSE.reply.code`). A tool row keeps its verb in the sans and sets its command or path in the code face (`workRowParts` in `packages/shared/src/chat/workRow.ts`); a provider's own title stays in the sans.

## Motion

The desktop has one spring (`MOTION` in `packages/shared/src/tokens.ts`; `--spring` and `--spring-duration` in CSS). CSS plays it where a state change is enough (menus, dialogs, the go-to-latest button). Where something moves from one place to another, `apps/web/src/lib/spring.ts` plays it with the Web Animations API, on `transform` and `opacity` only, always from where the element is on screen, so a move can be turned around midway.

- **No animation library.** Opening a thread can hold the main thread for several frames. Animations a script draws frame by frame stop there; the compositor's keep going. Don't add one.
- **Panes** (`workspace/paneMotion.tsx`): the layout lands in one step, the pane slides over from its edge, and the reading column glides to its new middle. Never animate a pane's width or a grid track. A closing pane keeps its content until it is out of sight.
- **States change at once.** Hover, pressed, selected and focus fills, text and border colours, and the actions a row shows on hover, change in the same frame: never fade them, and never slide a highlight from one choice to the next (`instantStates.test.ts`).
- **The choice answers first** (`pickThen` and `useChosen` in `lib/selection.ts`): the row or tab lights up in the next frame, and what it opens is drawn after that frame. A second pick before then replaces the first.
- **Whole views never move.** Switching threads, tabs and pages swaps the view in one step, with no slide or fade. A view to come back to stays laid out behind the shown one (`keptView`), so returning does not lay it out again; the last few conversations of a checkout are kept (`keptChats.ts`), and the last few threads' panes (`keptPanes.ts`). A hidden pane rests: it holds the workspace store as it was left (`HeldWorkspaceStore`) and reads nothing on a timer (`usePaneLive`). Its contents are skipped, and `checkVisibility()` tells whether it is shown, not its size.
- **Drag areas never cover a control.** The window reads its drag areas by place, whatever is drawn on top and even in a view that is hidden but still mounted, and scripted clicks do not notice. A row at the top of the window moves it with `WindowDragArea`, which goes away with its view; popups are kept clear in one rule in `styles.css`, and the desktop smoke test computes what covers each control.
- **What opens over content moves.** Base UI's surfaces do so in `motion.css`. For anything else, such as the thread summary, use `useAppear` (`lib/appear.ts`): it moves only when opened or closed in view, not when its page is switched to.
- **Rows** (`RowGlide`): threads glide when the list's order changes, not while filtering or scrolling.
- **What never moves:** typing and what grows with it (the message box), scrolling, streaming text, and what a key opens or picks.

`packages/shared/src/chat/presentation.ts` is the shared reference for desktop and phone: 180 ms, a 4-point rise and one easing curve. New blocks fade and rise. History, pagination and recycled rows don't animate. System and in-app Reduce Motion turn it all off. Opening or returning to a thread shows everything written so far settled: while a transcript is hidden, loading or catching up (`useSettling`), nothing it draws makes an entrance, and only what arrives afterwards does. On the phone, `threadView` (`apps/mobile/src/runtime/conversationOpen.ts`) is the one rule for what an open thread shows: its rows as soon as the list can draw them, without waiting for the host, else the loading mark, and after 20 seconds an error with Retry. A new state goes there and must draw something.

- Nothing a key opens or closes animates. `lib/keyboardIntent.ts` marks the document from a key press until the next pointer press; `motion.css` turns off the palette's, menus', pickers', composer tray cards' and `useAppear` surfaces' motion while it is set, and `lib/dialogMotion.ts` the dialogs'.
- Menus, pickers and popovers fade and scale from 96% out of their trigger. They use CSS transitions on Base UI's `data-starting-style` and `data-ending-style`, so closing one mid-open turns it around from where it is. They enter over `--enter-duration` and leave over the shorter `--exit-duration`, and a leaving surface lets clicks through.
- Dialogs come from `components/dialog.tsx`, never from `components/ui/`. It opens and closes every one of them the same way (`lib/dialogMotion.ts`), however it is taken away: its parent can set `open={false}` or stop drawing it. One short fade with a scale from 99%: 120 ms in and 80 ms out (`MOTION.dialogInMs`, `dialogOutMs`), with no spring, and none for a key or with Reduce Motion. A closed dialog is gone at once for focus, clicks and shortcuts, and only its picture fades; opening it again meanwhile turns it around. Closing never waits for a save.
- Inside the transcript only opacity and transform animate, and only on a row whose size is already set. A disclosure opens at its full height with a fade and closes at once, so the list never re-measures while something moves, and streaming text never animates.
- Everything that shows ongoing work breathes together: a pulse takes its phase from the wall clock and the shared period (`pulsePhase` in `packages/shared/src/pulse.ts`), never from when it appeared. The desktop holds every CSS `pulse` there (`lib/pulseClock.ts`), so use those keyframes; the phone uses `usePulse`.
- Tooltips wait 500 ms before the first one shows. The next one within 300 ms shows at once, with no entrance. A press, a key or a scroll hides the tip, and it stays away until the pointer leaves that control.
- A press neither moves nor shrinks a button. Full-width rows take the pressed fill instead.
- Floating surfaces (menus, popovers, tooltips, the palette) take their edge from `--shadow-float` or `--shadow-tip`, never from a border.
- Lists, strips and sections hold their space while data loads, so nothing above the pointer moves.
- A conversation scrolls through its whole pane and its message box lies over its foot, so the scrollbar runs to the bottom beside the box. The box's height is one length, `--composer-inset` (`composerInset.ts`), which the space after the last message, the fade, the jump button and the scroll padding all read. Never reserve the box's room a second way.
- The transcript never jumps while the person types or while content above them resizes. Inside it, only opacity and transform move: never transition a width, height, spacing, position or `all` there, because each frame of it shifts every line below (`transcriptMotion.test.ts` checks `src/chat`, `chat.css` and `prose.css`).
- On the phone, a spinner is the size of the icons beside it (`Spinner`'s default, smaller only on a small control), and every pull-to-refresh is `PullRefresh`, which never stays spinning on a read that has not answered.
- On the phone, gestures run on the UI thread (Gesture Handler with Reanimated) and settle with the finger's velocity. Sheets are the platform's own. A closing sheet or viewer keeps what it showed until it has left the screen (`SheetSlot.tsx`); wrap one that its screen draws only while open in `SheetSlot`, so it slides away instead of vanishing.

## Copy

Every visible string goes through `t()` with an Indonesian translation ([Localization](localization.md)). Name things the way the product does: **thread** in copy, `task` in code. Write plain, short, human copy with no jargon or internal names, so a person understands it at a glance.

## Badges and chips

- Every badge is one shape with one size, weight and height, and only its tone changes. The desktop draws words with `Pill`, `Badge`, `TrustBadge` or `StateBadge` (`BADGE_SHAPE` in `components/tone.tsx`, `text-badge`) and numbers with `CountBadge`; the phone draws every badge with `Pill` (`components/ui.tsx`, `font.micro`). Don't spell a badge's corner, padding or size by hand.
- A tab, chip or filter that carries the amber needs-you badge shows only that badge, never a second count beside it: two numbers on one control make the person work out which matters.
- Quote, @, slash and transcript chips sit inline in the message text with a space after them, never on a line of their own, and the phone never adds a newline around one. They look and behave the same on desktop and phone, each in its platform's idiom, so a message reads the same wherever it was written.

## Navigation

The desktop has one sidebar (`navigation/AppSidebar.tsx`: places as rows above the threads, the hosts footer from `navigation/HostsFooter.tsx` at its foot) and the section's content beside it. Only its header and New stay in place while the list scrolls: 4px above and below New, and rows fade out under it instead of meeting a line. With projects on, New is New project with a New thread button over its end, a sibling of the row in the count badges' column. The sidebar stays the same whatever place is open. A place with a list of its own draws it on its page under `PageHeader`, beside the content (`components/list-detail.tsx`; Customize's sections in `connectors/CustomizePage.tsx`), and gives the column up when the page is narrow. A thread opens only in Threads, wherever it is opened from (`navigation/openThread.ts`); no other section shows a thread in its center or a second list beside one.

A project's threads list in the **Threads** tab of its panel (`workspace/ThreadsTab.tsx`), on the phone in a screen of the project (`app/chat/[id]/threads.tsx`). `threadBoardGroup` in `packages/shared` puts each thread in exactly one group for both: Needs you, Ready for review, Working, Merging, Idle, then Done, which starts folded. Leave out an empty group, and change the rule there, never in one app. The rows are the app's thread row, and only those in view are drawn.

**What the panel can open** is one list, `PANEL_PLACES` with `panelPlaces` (`workspace/workspaceModel.ts`) for what is available here. The start list, which shows while no tab is open, and the **+** menu both draw it, so a new place is added there and nowhere else. The start list has only an icon, a name and the shortcut per row: no heading, border or description. The panel never opens by itself while work goes on; a mark on its button is enough. What came of a project or thread is listed there and nowhere else: `CONTENT_VIEWS` (pull requests, artifacts, routines) read `packages/shared/src/chat/workContents.ts`, as the phone's details do. The thread summary counts and opens them; it does not list them again.

A thread of a project opens in that tab, in place of the list, with the conversation left as it was. It is the same thread view as anywhere else, not a second one: each open thread has one mounted pane (`PaneHome` in `App.tsx`), whose element moves between the side and the window, so terminals, editors and drafts survive **Open in the main view**. `openTask` routes every link, notification and search result there; only `openTask(id, 'full')` gives such a thread the window. Both conversations are on screen, so a handler for "the conversation in use" asks `conversationInUse`, and anything about what the person has seen counts `useShownBeside` too.

## Command palette

`apps/web/src/palette/` is a set of sources, each its own group. With no prefix it searches files, repositories, threads and file text. `>` runs commands and `#` searches file contents. ⌘K opens it on the sources in `palette/everywhereSources.tsx`: threads, pull requests, settings and actions on every connected host. To add a source, write a `PaletteSource` (`palette/sources.ts`) and list it in `Palette.tsx`. A source that waits on the server needs a debounce and a minimum length, and must honour `signal`.

## Shortcuts

Commands and their keys live in `apps/web/src/commands.tsx`. Show the shortcut in the control's title with `formatKeys`.

## Isolated content

Theme previews run on a `ramu-theme:` origin and artifacts (Pages and Docs) on `ramu-content:`. Never render generated documents through terminal or Markdown HTML ([Artifacts](../guide/artifacts.md)).

## Testing UI

Pure parts get unit tests in `apps/web/test`. Visible desktop changes run `pnpm build` then `pnpm test:desktop-smoke`. Include screenshots in pull requests.
