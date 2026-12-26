/**
 * The quiet button states every toolbar, row action and card uses. They read only theme tokens (muted text, hover fill),
 * so a theme change reaches all of them. Keep each class string whole so Tailwind can find its tokens.
 */

/** Transparent button that fills on hover and while its menu is open. */
export const GHOST_BUTTON_CLASS =
  'ghost bg-transparent border-transparent text-muted-foreground hover:bg-fill-hover hover:text-foreground aria-expanded:bg-fill-hover'

/** Quiet square icon button; always give it an accessible label. */
export const GHOST_ICON_BUTTON_CLASS = `${GHOST_BUTTON_CLASS} icon p-0 size-(--action-size) flex-none justify-center small-icon p-0 size-(--action-compact)`

const QUIET_CONTROL =
  'inline-flex h-7 min-h-7 flex-none items-center gap-1.5 border-transparent bg-hover text-[length:var(--font-control)] font-normal whitespace-nowrap text-muted-foreground shadow-none hover:bg-fill-hover hover:text-foreground aria-pressed:bg-(--selected) aria-pressed:text-foreground aria-expanded:bg-fill-hover aria-expanded:text-foreground'

/**
 * A chip (docs/contributing/ui.md): 28px, a capsule (round by identity, unlike buttons), quiet fill and second text
 * colour. Toggles and small labels use it, so they read as one family.
 */
export const CHIP_CLASS = `chip ${QUIET_CONTROL} rounded-(--radius-full) px-3`

/**
 * A toolbar control that opens something (a filter, a sort, a saved view): the chip's height and fill with the 8px
 * corner and 10px sides of the search field and buttons it stands beside, so the row reads as one set.
 */
export const TOOLBAR_CONTROL_CLASS = `chip ${QUIET_CONTROL} rounded-(--radius-control) px-2.5`

/** A chip on the start screens, beside the message box: no fill until hovered or open, so the box leads. */
export const START_CHIP_CLASS = `chip-btn ${CHIP_CLASS} rounded-(--radius-full)! bg-transparent! shadow-none hover:bg-hover! aria-expanded:bg-hover! [&.on]:bg-hover! [&.on]:text-foreground [&.on]:shadow-none [&_svg]:text-muted-foreground`

/**
 * One height and text line for everything in the status bar, words and buttons alike, so they share a centre line. The
 * bar leaves 27px under its hairline, so an odd height sits with the same gap above and below.
 */
export const STATUS_ITEM_CLASS =
  'inline-flex h-[21px] min-h-[21px] flex-none items-center gap-1.5 border-0 px-1.5 py-0 leading-[18px]'

/**
 * A button in the status bar. Its focus ring is drawn inside, since one outside would run over the bar's edges, and its
 * text weighs the same as the words beside it.
 */
export const STATUS_BUTTON_CLASS = `text-caption ${STATUS_ITEM_CLASS} bg-transparent font-normal text-muted-foreground hover:bg-fill-hover hover:text-foreground focus-visible:bg-fill-hover focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-inset aria-expanded:bg-fill-hover aria-expanded:text-foreground aria-pressed:bg-fill-hover aria-pressed:text-foreground [&_svg:not([class*='size-'])]:size-3.5`

/** The quiet button with caption-size text, for chat toolbars and cards. */
export const GHOST_TEXT_BUTTON_CLASS = `${GHOST_BUTTON_CLASS} small text-caption`

/**
 * The filled primary action (Save, Send, Confirm); it dims to a quiet raised fill when disabled. `Button` draws its
 * `default` variant with it; use it directly only on a trigger that is not a `Button`, such as a split button's menu
 * half, so both halves read as one primary action.
 */
export const PRIMARY_ACTION_CLASS =
  'primary bg-primary text-primary-foreground border-transparent font-medium justify-center hover:bg-primary-hover hover:text-primary-foreground aria-expanded:bg-primary-hover aria-expanded:text-primary-foreground disabled:bg-raised disabled:text-muted-foreground disabled:opacity-100'

/** A named group in a searchable list, its heading staying in view while its rows scroll. */
export const COMMAND_GROUP_CLASS =
  '[&_[cmdk-group-heading]]:sticky [&_[cmdk-group-heading]]:top-0 [&_[cmdk-group-heading]]:z-1 [&_[cmdk-group-heading]]:truncate [&_[cmdk-group-heading]]:bg-popover [&_[cmdk-group-heading]]:px-1.5 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-caption [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground'
