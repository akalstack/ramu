# Fidelity: the app against the mockups

Written on 2026-12-08. The audit compared the mockups in `mockups/` (with `ramu.css` as the spec) to the built app. It measured computed styles in a sandboxed Electron app with a temporary HOME and profile, on 17 desktop screens in light and dark. It checked the phone in the Expo web build, paired with a sandbox host.

Side-by-side screenshots are in `built/`:

- `fidelity-{chat,thread,needs-you}-{light,dark}.png`: the mockup on the left, the app on the right.
- `fidelity-{settings-appearance,work,palette,menu}-{light,dark}-before-after.png`: screens the mockup doesn't cover, before and after.

The app shots use sandbox data, so their content differs from the mockup's; compare the controls and surfaces.

## The spec, from ramu.css

| Role | Light | Dark |
| --- | --- | --- |
| Window, surface, raised, sunken | #f3f3f5, #fff, #fff, #f6f6f8 | #09090b, #111113, #18181b, #0c0c0e |
| Text, text-2, text-3 | #111118, #50505a, #7c7c87 | #ededf0, #a5a5ae, #75757f |
| Line, line-2, hover, selected (ink) | 8%, 13%, 4%, 6% | 7%, 12%, 4.5%, 7.5% |
| Accent, accent-text, on-accent | #5b47e6, #4a37d1, #fff | #8b7cff (buttons #6a58e8), #a99dff, #fff |
| Need, ok, bad | #b26a00, #1a7f45, #c8312b | #f2b149, #4cc77a, #ff6f66 |
| shadow-1 | 0 1px 2px rgb(0 0 0/.04), ring ink/.06 | ring ink/.07 |
| shadow-float | 0 16px 40px .12, 0 2px 6px .06, ring ink/.06 | 0 20px 48px .55, ring ink/.09 |

**Type scale:**

| Name | Size |
| --- | --- |
| micro | 11 |
| cap | 12 |
| ui | 13 |
| body | 14 |
| lg | 16 |
| h | 20 |
| hero | 28 |

**Radii:**

| Name | Value | Used for |
| --- | --- | --- |
| xs | 4 | kbd |
| s | 6 | chip, small button, segment item |
| m | 8 | row, button, search, segmented track, code block |
| l | 12 | pane, live strip, approval card |
| xl | 16 | composer |
| — | 22 | phone sheet and phone composer |

**Row heights:**

| Where | Height |
| --- | --- |
| Navigation | 30 |
| Content | 36 |
| Phone | 60 |
| Header bar | 48 |

**Desktop controls:**

| Control | Height | Padding | Radius | Type | Colour |
| --- | --- | --- | --- | --- | --- |
| Button | 28 | 0 10 | 8 | 500 13px | Text on hover |
| Primary button | 28 | 0 10 | 8 | 500 13px | on-accent on accent |
| Ghost button | 28 | 0 10 | 8 | 500 13px | text-2, transparent |
| Quiet button | 28 | 0 10 | 8 | 500 13px | Transparent, inset line-2 |
| Small button | 24 | 0 8 | 6 | 12px | — |
| Icon button | 28 square | — | — | — | text-2 |
| Chip | 24 | 0 8 | 6 | 12px | text-2, inset line; `.fill` is hover with no ring |
| kbd | 18 (min-width 18) | 0 4 | 4 | 500 10.5px | text-3, inset line-2; on a primary button, on-accent at 35% |
| Count | 18 | 0 5 | pill | 600 11px | need on need-wash; `.plain` is text-3 at 500 |
| Search | 30 | — | 8 | — | text-3, inset line |

- **Buttons:** the mockup defines no hover or pressed states. The app keeps its existing ones.
- **Segmented control:** the track has padding 2, radius 8 and the hover fill. Items are 24 high with padding 0 10, radius 6, weight 500 and text-2. The chosen item is raised, in text colour, with shadow-1 (dark: the selected fill).

**Surfaces:**

| Element | Radius | Fill | Edge | Shadow | Padding |
| --- | --- | --- | --- | --- | --- |
| Pane | 12 | surface | — | shadow-1 | margin 8 |
| User message | 14 14 4 14 | sunken | inset line | — | 8 12 |
| Live strip | 12 | surface | inset line-2 | — | — |
| Composer | 16 | raised | Light: shadow-1 plus 0 8px 24px .04. Dark: inset line-2 | — | 12 12 8 14 |
| Approval | 12 | raised | inset need 45% | 4px need-wash halo | 12 14 |
| Approval code block | 8 | code | inset line | — | — |

- **Send button:** a 30px circle in text colour with a surface-coloured icon. When disabled it takes the selected fill and text-3.
- **Phone controls:**

| Control | Height | Radius | Type | Other |
| --- | --- | --- | --- | --- |
| Segmented track | — | 10 | — | padding 2 |
| Segmented item | 30 | 8 | 500 14px | — |
| Search | 38 | 11 | — | hover fill |
| Sheet | — | 22 | — | shadow-float |
| Sheet button | 50 | 14 | 600 17px | — |
| Composer | — | 22 | — | — |
| Tab badge | — | — | white (dark: #1a1206) | need fill |

## Mismatches found, and the fix

"Before" is origin/main at 82a967ee1.

### Shadows and surfaces

| Element | Mockup | App before | File | Fix |
| --- | --- | --- | --- | --- |
| Main pane shadow (the "top and bottom" shadow) | shadow-1 | 0 8px 28px rgba(0,0,0,.28) plus inset | apps/web/src/App.tsx | `var(--shadow-1)` |
| Composer radius | 16 | 22 | apps/web/src/chat.css | radius-l (16) |
| Composer edge, light | shadow-1 + 0 8px 24px .04, no border | 1px line-2 border + 0 1px 3px .06 | apps/web/src/styles.css, chat.css | `--composer-shadow` for each appearance |
| Composer padding | 12 12 8 14 | 12 10 8 16 | chat.css | As the mockup |
| Settings dialog | radius 12, shadow-float, no border | radius 22, 0 24px 80px .45, border | settings/SettingsPage.tsx | radius-m, shadow-float |
| ⌘K palette | radius 12, shadow-float | radius 16, border | palette/Palette.tsx | radius-m, shadow-float |
| Popovers (resources, notes, activity, topic, progress, emoji, hover card, find, model bar, review chip, suggestions, selection, task pane, window actions, commit, onboarding) | shadow-float, no border | border-edge plus mixed shadows | each file | `[border:0]` with shadow-float and the float highlight |
| Aside panel, toast | shadow-float | border plus a local shadow | AsidePanel, styles.css | shadow-float |
| Live strip (work card) | radius 12, surface, inset line-2 | border, raised fill | ramu/WorkCard.tsx, liveView/LiveView.tsx | Inset line-2 ring, surface fill |
| User message | sunken, inset line, padding 8 12 | dark #1c1c20, no ring, padding 10 14 | views/agent/styles.ts, styles.css | Ring and padding as the mockup; dark sunken #0c0c0e |
| Dark sunken | #0c0c0e | #1c1c20 | styles.css, packages/shared/src/theme.ts, apps/mobile/src/theme | #0c0c0e |

### Buttons

| Element | Mockup | App before | File | Fix |
| --- | --- | --- | --- | --- |
| Button type | 500 13px | 400 14px | components/desktop-button.tsx | `--font-control` at 500 |
| Primary weight | 500 | 600 on Save and Commit, 400 on Sign in | button-classes.ts, CommitDialog, CommentForm | 500 everywhere |
| Primary text | on-accent (#fff in both) | Matched | — | Kept |
| Button size | 28 high, padding 0 10 | Settings 32 high, padding 4 12; footers 0 14 | styles.css context overrides | Overrides removed; the component size rules |
| Small button | 24 high, radius 6, 12px | radius 8, 13–14px | desktop-button.tsx | sm and xs: chip radius, caption text |
| Quiet (outline) button | Transparent, inset line-2 | 1px border, a fill in dark | desktop-button.tsx | Inset ring, transparent |
| Ghost button | text-2 | Text colour | desktop-button.tsx | text-2, text colour on hover or open |
| Send | Text-colour circle, surface icon; off is selected fill, text-3 | Violet primary; off was ink .08 | chat.css | As the mockup |

### Chips, filters, segmented controls and tabs

| Element | Mockup | App before | File | Fix |
| --- | --- | --- | --- | --- |
| Filter chips (State, Project, Group, Host) | Chip: 24 high, radius 6, inset line | Pills, 32 high, filled | sidebar/ThreadFilterBar.tsx | Shared `CHIP_CLASS` |
| Chosen filter | The `.chip.fill` look | Violet wash | ThreadFilterBar.tsx | Hover fill, no ring |
| Composer model and access | Chip: 24 high, radius 6 | 30-high pills | chat.css (`.control-btn`, tray chip) | Chip size; hover fill; inset ring on the tray chip |
| Choice chips in settings, plugins, connectors, new thread, notes, compaction | Chip | Mixed pill or 8-radius buttons | choice-group.tsx, PluginsSection, UseFor, NewThread, HostNotes, CompactBeforeSend | Shared `CHIP_CLASS` |
| Status badges and tags (tone, abilities, MCP, identities, PRs, review, reasoning, started, search, routines, hosts) | Chip radius 6 | rounded-full | each file | radius-chip |
| Segmented control | Track: hover fill, padding 2, radius 8. Item: 24 high, radius 6, 500 | Outlined track, 28-high items | components/choice-group.tsx, ReviewToolbar | `SEGMENT_ITEM_CLASS`, `--segment-on` and `--segment-on-shadow` |
| Needs you tabs | Segmented | Underlined tabs, 42 high | needs-you/NeedsYouParts.tsx | Segmented control |
| Needs you count | need-wash with need text | Red | NeedsYouParts.tsx | Amber |
| kbd | 18 high, radius 4, 10.5px 500, text-3, inset line-2 | radius 8, 12px, hover fill | styles.css | As the mockup, with the on-primary variant |
| Sidebar search | Transparent, inset line, text-3 | Filled | navigation/AppSidebar.tsx | As the mockup |
| Provider route chip | Chip | 28 high, radius 8 | models/ProviderRoute.tsx | Chip size and radius |

### Phone

| Element | Mockup | App before | File | Fix |
| --- | --- | --- | --- | --- |
| Segmented control | Track: hover fill, padding 2, radius 10. Item: 30 high, radius 8, 500 | Line track, 400 | apps/mobile/src/components/ui.tsx | As the mockup, except the item height (see below) |
| Chip | Radius 6, line ring; chosen is the selected fill | Pill with an accent fill | ui.tsx | As the mockup |
| Count badge | need fill, #fff (dark: #1a1206) | Red | ui.tsx | As the mockup |
| Hover and selected fills | 4% / 6% light, 4.5% / 7.5% dark | Missing | apps/mobile/src/theme/index.tsx, packages/shared/src/themeMobile.ts | Added, matching the web tokens |
| User bubble edge | Line | line-2 | components/Transcript.tsx | line; line-2 while waiting |

## Kept apart from the mockup, on purpose

| Value | Why it differs |
| --- | --- |
| text-3: #6e6e78 light, #82828c dark (mockup #7c7c87, #75757f) | The mockup values fall below 4.5:1 on the surfaces, and text-3 carries readable metadata. |
| need, light: #a15f00 (mockup #b26a00) | Gives 4.5:1 for amber text on white. |
| Phone segmented item: 44 high (mockup 30) | Keeps the 44-point touch target the phone tests guard, so large text and thumbs fit. The compact variant is 28 high with a tap slop. |
| One accent role | The theme model has one accent with no separate accent-text. The app's violet text uses the accent itself. |

## Where the mockup is silent

Each case follows the nearest pattern the mockup does show.

- **Dialogs, menus, ⌘K, toasts and the settings window:** radius 12 with shadow-float and no border, as the floating surfaces in the mockup.
- **Filters:** chips. A chosen filter uses the chip's `fill` look, not violet, because violet means running work.
- **Needs you tabs:** the segmented control. Its count uses the need colours, as the sidebar count does.
- **Settings, plugin and connector choices:** chips or the segmented control.
- **Hover and pressed states:** kept from the app, because the mockup defines none.
- **Compact cards and emoji:** kept as they are.

## Found while auditing, not fixed here

- **The desktop appearance choice can't be stored through device state.** `setDeviceState` only accepts keys that match `/^ramu\./`, but the appearance setting uses the key `appearance`. Switching appearance through Settings works.
- **The phone screens couldn't be captured this time.** Pairing the Expo web build to the sandbox host kept failing with "Too many tries", so the phone changes were checked by the phone tests and typecheck, not by screenshots. The phone mockups are rendered in `built/fidelity-phone-mockup-*.png` for reference.
- **The thread approval card couldn't be captured.** The fake agent in a sandbox approves or denies too fast, so the card's styles come from code (`.ask`, matching the mockup) rather than a screenshot. The same goes for the phone approval sheet.
