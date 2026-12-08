# Ramu redesign: polish audit (2026-12-07)

An audit of the desktop app (`apps/web`) and the phone app (`apps/mobile`) on main after the redesign landed:
- the foundation;
- the sidebar;
- the live strip;
- the Needs you inbox;
- the phone tabs;
- Storage.

The skills used were emil-design-eng, improve-animations, review-animations, remove-animations, find-animation-opportunities, fix-layout-shift, break-ui, animate-expo, gestures and apple-design. Items are ordered by value. **Fixed** means it is in the polish commit; **Next** means it is still open, with the fix described.

Before and after shots are in `built/polish-*`. `polish-*-session.webm` are recordings of the same scripted session (Indonesian, worst-case titles) before and after.

## P0: felt on every use

| # | Where | Problem | Fix | Status |
|---|---|---|---|---|
| 1 | Desktop: ⌘K palette, menus, pickers, dialogs | They faded and slid in even when a key opened them: at 30ms after ⌘K the palette was still half transparent (`polish-before-palette-30ms-*`). DIRECTION.md says nothing triggered from the keyboard animates. | `lib/keyboardIntent.ts` marks the document from a key press until the next pointer press. `motion.css` turns off the open and close motion of the palette, menus, selects, popovers and dialogs while it is set. A pointer-opened menu keeps its 120ms entrance. | Fixed |
| 2 | Desktop: every tooltip | Each tooltip waited 450ms (250ms on the rail), even when moving straight from one button to the next. It slid down 3px whichever side it opened on. | Once a tip has shown, the next one within 300ms opens at once with no entrance. A press, a key or a scroll resets this. The entrance is 125ms, opacity plus scale(.97) from the trigger's side (`--transform-origin`). | Fixed |
| 3 | Desktop: menus, selects, popovers, hover cards, tooltips, palette | Hard 1px `--edge` borders and heavy black shadows (`0 8px 30px #0006` in light) read as harsh boxes, worst on white. | All floating surfaces use the existing `--shadow-float` token: a soft ring plus a layered shadow, with a faint top light in dark (`--float-highlight`). Tooltips use a lighter `--shadow-tip`. | Fixed |
| 4 | Desktop: every button and row | No press feedback anywhere. The registry's 1px nudge had been removed, and nothing replaced it. | Buttons scale to .97 on press over 120ms on the app curve, transitioning only background, colour, border and transform (not `all`). Full-width rows don't scale; they take the `--pressed` fill. | Fixed |
| 5 | Desktop: live strip (main chat) | The strip changed height when a turn ended (the step line went) and when the first check arrived. Every strip below it moved. | The step and checks lines are always drawn, empty and hidden when they have nothing to say. The loading shell holds the same lines. A strip now changes height only if it gains a goal. | Fixed |
| 6 | Phone: swipe rows (Work, Chat) | The swipe was a `PanResponder` on the JS thread. On a busy thread the row lagged the finger, and letting go ignored the flick's speed. | It is a Gesture Handler pan on the UI thread. It settles with a spring seeded with the finger's velocity: a fast flick opens, closes or runs the full swipe. The rubber band past either end and the arming tick are unchanged. | Fixed |
| 7 | Phone: Reduce Motion | `useReducedMotion` started `false` and only updated after an async read. Anything that decided on mount still animated under Reduce Motion: the sent-message slide, chat entrances, the drawn mark. | One cache, read at start (the startup screen waits for it), feeds the hook's first value and every listener. | Fixed |

## P1: noticed often

| # | Where | Problem | Fix | Status |
|---|---|---|---|---|
| 8 | Desktop: Needs you | "Loading…" sat above the groups and then vanished, so the row under the pointer or the J/K selection jumped. | Nothing is drawn above the rows. A cold load shows three skeleton rows; a slow second host shows Loading under the rows. | Fixed |
| 9 | Desktop: Needs you tabs | Count pills appeared as counts arrived, so the centred Waiting / Later / Learned tabs slid sideways. | The pill is always drawn and invisible at zero. | Fixed |
| 10 | Desktop: Storage | The section went from one "Measuring…" line to the full layout (bar, totals, five biggest items). | A skeleton about the result's size is held while it measures. The disk bars no longer animate `width` (DIRECTION.md: width never animates). The same applies to Resources. | Fixed |
| 11 | Desktop: shared row | Right-aligned meta couldn't shrink, so "Klien Bank Mandiri · northwind-industries-holdings-api · Aleksandras-MacBook-Pro.local · 12m" squeezed the title to "…". | The meta truncates and is capped at 40%, so the title's first words always show. | Fixed |
| 12 | Desktop: live strip checks line | Parts and the model were `flex-none` inside a truncating flex box, so they were cut mid-word with no ellipsis ("3 lulus · 1 gagal · 2 klaim tidak terlihat"). | Each part truncates; the model is capped at 35%. | Fixed |
| 13 | Desktop: approval card | The host label couldn't shrink; a long host wrapped the title one character per line. | Capped at 45% and truncated. | Fixed |
| 14 | Desktop: page header | `1fr auto 1fr` columns pushed the centred tabs off centre when Indonesian actions were wide. | `minmax(0,1fr) auto minmax(0,1fr)`. | Fixed |
| 15 | Desktop: palette rows | A long detail (project · host) pushed the label out unless there was a snippet. | The detail is always capped at 45% and truncated. | Fixed |
| 16 | Desktop: thread inspector | `direction: rtl` on raw paths moved punctuation (`.github/…` became `github/….`) and reordered Arabic names. | The path is wrapped in `<bdi dir="ltr">`, keeping the start-truncation. | Fixed |
| 17 | Phone: approval sheet | Allow and Deny gave the same selection tick as every button. | Allow gives a success notification haptic; Deny a medium impact (the `decision` prop on `Button`). | Fixed |
| 18 | Phone: notice banner | It entered with a loose spring and left on ease-in; Reduce Motion still slid it. Its buttons had no press state, and the close target was under 44pt. | 180ms in and 150ms out on the app curve, fade only under Reduce Motion, opacity .6 on press, `hitSlop` 12. | Fixed |
| 19 | Phone: counts | Chip counts, the red count badge and segment counts had proportional figures, so widths changed as data arrived. Segment labels could wrap at 320pt ("Dipelajari 12"). | `fontVariant: ['tabular-nums']` with `flexShrink: 0`; segment labels are one line. | Fixed |
| 20 | Phone: layout animations | `LayoutAnimation` ran when cost data arrived, and on every Done-group toggle of the virtualised Work list. | Both removed. The pairing flow keeps its one-time layout animation. | Fixed |
| 21 | Phone: timings | The floating action button's press spring overshot (damping ratio about .3). PressGrow took 160ms; the Glow faded out over 700ms on ease-in. | 120ms timing on the app curve; 120ms / 160ms; 300ms on the app curve. | Fixed |
| 22 | Shared: chat motion curve | `CHAT_MOTION.easing` was `[0.22,1,0.36,1]`, not DIRECTION.md's curve, so chat entrances differed from every other enter. | `[0.2,0.8,0.2,1]` on both apps. | Fixed |
| 23 | Desktop: Work overview | Pinned pages and Live sections pop in above Projects and Hosts once each host answers. | Hold a skeleton of their height while a host loads, or move them below Projects. | Moot: Work no longer has the Hosts rail or pinned pages; Live sits under the list. |
| 24 | Desktop: Needs you brief row | The one-row brief appears above the groups once the brief resolves. | Hold a 44px slot while the brief loads on a host that has one. | Moot: the brief lives only in the main chat. |
| 25 | Desktop: Storage buttons | "Hapus 12,4 GB" → "Menghapus…" and "Ukur lagi" → "Mengukur…" change width. | Keep the label; show a spinner in a fixed slot, or stack both labels in a grid. | Fixed: both labels hold one grid cell. |
| 26 | Desktop: strip questions | Four long options overflow the strip and hide Reply. | Show at most two inline and the rest under More. | Fixed: two answers inline, the rest under More. |
| 27 | Phone: Chat by host | Topics and folders start empty on every mount, so the list grows as they load. | Seed from a per-host cache, with placeholder rows of the cached count. | Next |
| 28 | Phone: fixed-height rows | The OS's largest text sizes clip 60pt rows and the 36pt goal strip. | `maxFontSizeMultiplier={1.3}` and a row height scaled by `min(fontScale, 1.3)`. | Next |
| 29 | Phone: image viewer | Dismiss and snap-back are fixed timing, not seeded with the fling velocity; the zoomed pan has no momentum. | Velocity-seeded springs and `withDecay`. | Next |
| 30 | Phone: keyboard inset | `useKeyboardInset` (folders, Source control) uses `LayoutAnimation` on the JS thread. | Wrap that content in `KeyboardPadding`, which follows the keyboard on the UI thread. | Next |

## P2

| # | Where | Problem | Fix | Status |
|---|---|---|---|---|
| 31 | Desktop: hosts footer | "1 dari 3 online" changed width as hosts connected. | Tabular numbers. | Fixed |
| 32 | Desktop: menus and popovers | Exits took as long as entrances. | Exits take 90ms. | Fixed |
| 33 | Desktop: Work overview counts | Count cells appear and disappear, so icons don't line up between rows. | Fixed-width cells, invisible at zero. | Moot: the Hosts rail is gone. |
| 34 | Desktop: collapsed rail badge | "99+" covers the icon. | Above 9, an 8px dot. | Fixed. |
| 35 | Desktop: offline triage rows | Natively disabled, so a click can't select them. | Give a tooltip so the explained-disabled path applies. | Fixed: selectable, with a tooltip. |
| 36 | Phone: Chip selected state | The weight changes from 500 to 600 on selection, so the chip changes width. | Keep the weight and mark selection with the fill alone (a visible design change; for the person to decide). | Next |
| 37 | Phone: haptics on navigation | `tap()` fires on every navigation row and ghost button. | Keep selection haptics for real selection changes only. | Next |

## Checked and kept
- **Sheets on the phone** are native: the iOS sheet presentation and the Android Material 3 sheet. They track the finger, are interruptible and take the fling's velocity already. The JS `FloatingSheet` only runs in the web preview.
- **Reanimated honours Reduce Motion** by default (`ReduceMotion.System`), so springs and timings on the UI thread jump to their end. The running ring stills, as DIRECTION.md asks.
- **Loading pulses** (skeletons, `ConversationState`) and the working label's shimmer are the only loops besides the ring. They only run while something is loading or working, they match the desktop's `working-glow` and skeleton pulse, and they stop under Reduce Motion. Removing them is a product call, not a polish fix.
- **Thread rows fade their last letters** (`FadeText`) instead of an ellipsis, by design.
- **Toasts** are Base UI's toast (`components/ui/toast.tsx`), not Sonner, so ask-sonner does not apply. The 500ms toast transform is upstream-owned.
- **Desktop hover** in raw CSS isn't gated to fine pointers, but the desktop renderer only runs in Electron with a mouse or trackpad. Tailwind's `hover:` is already gated.
- **Tokens, compact cards and emoji** are unchanged. No decorative motion was added.
