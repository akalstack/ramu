/**
 * The quiet button states every toolbar, row action and card uses. They read only theme tokens (muted text, hover fill),
 * so a theme change reaches all of them. Keep each class string whole so Tailwind can find its tokens.
 */

/** Transparent button that fills on hover and while its menu is open. */
export const GHOST_BUTTON_CLASS =
  'ghost bg-transparent border-transparent text-muted-foreground hover:bg-fill-hover hover:text-foreground aria-expanded:bg-fill-hover'

/** Quiet square icon button; always give it an accessible label. */
export const GHOST_ICON_BUTTON_CLASS = `${GHOST_BUTTON_CLASS} icon p-0 size-(--action-size) flex-none justify-center small-icon p-0 size-(--action-compact)`

/**
 * A chip (DIRECTION.md): 24px, a 6px corner, caption text in the second text colour and a hairline drawn inside. Chosen
 * or open, it takes the quiet fill instead of the hairline, as the composer's model chip does. Filters, choices and
 * small labels all use it, so they read as one family.
 */
export const CHIP_CLASS =
  'chip inline-flex h-6 min-h-6 flex-none items-center gap-[5px] rounded-(--radius-chip) border-transparent bg-transparent px-2 text-[length:var(--font-caption)] font-normal whitespace-nowrap text-muted-foreground shadow-[inset_0_0_0_1px_var(--line)] hover:bg-hover hover:text-foreground aria-pressed:bg-hover aria-pressed:text-foreground aria-pressed:shadow-none aria-expanded:bg-hover aria-expanded:shadow-none'

/** The quiet button with caption-size text, for chat toolbars and cards. */
export const GHOST_TEXT_BUTTON_CLASS = `${GHOST_BUTTON_CLASS} small text-caption`

/** The filled destructive action (Delete, Discard): the error color, darkened so white text reads on any theme. */
export const DANGER_ACTION_CLASS =
  'bg-[color-mix(in_srgb,var(--bad),black_30%)] hover:bg-[color-mix(in_srgb,var(--bad),black_18%)] text-(--bad-ink) border-transparent font-medium'

/** The filled primary action (Save, Send, Confirm); it dims to a quiet raised fill when disabled. */
export const PRIMARY_ACTION_CLASS =
  'primary bg-primary text-primary-foreground border-transparent font-medium justify-center hover:bg-primary-hover hover:text-primary-foreground aria-expanded:bg-primary-hover aria-expanded:text-primary-foreground disabled:bg-raised disabled:text-muted-foreground disabled:opacity-100'
