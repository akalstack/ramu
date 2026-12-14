import { useSettingsField } from '../settings/settingsField'
import type { ComponentProps } from 'react'
import { cn } from 'cn'
import { Button as NativeButton } from '@/components/ui/button'
import { PRIMARY_ACTION_CLASS } from './button-classes'

/** Teach the class merger that Ramu's semantic text aliases are font sizes, not text colors. */
function textSizes(className: string) {
  return className.replace(/\S+/g, (token) =>
    token.replace(/(^|:)text-(caption|control|body|chat|heading|hero)$/, '$1text-[length:var(--font-$2)]'),
  )
}

/**
 * Ghost and outline buttons fill on hover, in every theme and on every surface. The registry's own hovers are a muted
 * fill that matches Ramu's raised surfaces, and in dark mode a half-strength muted fill (ghost) or a fill of the
 * transparent input colour (outline) that beats a caller's `hover:bg-*`, so they read as no hover at all on cards,
 * dialogs and settings pages. A button that sets `hover:bg-transparent` has its own hover treatment and keeps it.
 */
function fillHover(className: unknown) {
  const own = typeof className === 'string' ? className : ''
  if (/(^|\s)hover:bg-transparent(\s|$)/.test(own)) return 'dark:hover:bg-transparent'
  // A toggle whose expanded state is its resting state (the sidebar button while the sidebar shows) sets its own.
  return /(^|\s)aria-expanded:bg-/.test(own)
    ? 'hover:bg-fill-hover dark:hover:bg-fill-hover'
    : 'hover:bg-fill-hover dark:hover:bg-fill-hover aria-expanded:bg-fill-hover'
}

/**
 * A link-style button is text that acts: it keeps the surrounding text's size, line and baseline, and no state gives
 * it a box. The registry's sizes add height and padding, and its open state (aria-expanded) adds a fill, which drew a
 * tinted box around an inline "Why?". A caller's own classes still come after these.
 */
const LINK =
  'h-auto min-h-0 p-0 align-baseline text-[length:inherit] leading-[inherit] text-brand bg-transparent shadow-none underline-offset-2 hover:bg-transparent hover:underline aria-expanded:bg-transparent aria-expanded:text-brand'

/**
 * Ramu's buttons. Pick the variant by the action's role and the size by where it sits; never restyle a button's
 * height, padding, corner, label size or colour per surface.
 *
 * | Variant       | Role                                                                    |
 * | ------------- | ----------------------------------------------------------------------- |
 * | `default`     | Primary: the one main action of a surface (Save, Send, Approve). Accent |
 * |               | fill; disabled it drops to the quiet raised fill. One per surface.      |
 * | `secondary`   | Every other action beside it (Cancel, Edit). Quiet fill. `outline` is   |
 * |               | drawn the same way, so an outlined button never appears.                |
 * | `ghost`       | Toolbars, rows, cards and icon actions: muted text, fills on hover.     |
 * | `destructive` | Confirms a destructive act (Delete, Discard): the darkened error fill.  |
 * | `link`        | Text that acts in a sentence: brand text, no box (see `InlineAction`).  |
 *
 * | Size          | Height | Sides | Label          | Icon | Gap |
 * | ------------- | ------ | ----- | -------------- | ---- | --- |
 * | `lg`          | 32     | 12    | control, 500   | 16   | 6   |
 * | `default`     | 28     | 10    | control, 500   | 16   | 6   |
 * | `sm` (`xs`)   | 24     | 8     | caption, 500   | 14   | 4   |
 * | `icon`        | 32     | —     | —              | 16   | —   |
 * | `icon-sm`     | 28     | —     | —              | 16   | —   |
 * | `icon-xs`     | 24     | —     | —              | 14   | —   |
 *
 * Every button has the 8px control corner (`--radius-control`), in cards, dialogs, forms, rows and toolbars alike.
 * `round` makes it a capsule, or a circle when it is icon-only, for a control that is round by identity: one floating
 * over content (go to latest, an overlay's arrows, a header's next step) or a pill among chips. A round button that
 * runs full width or whose words wrap (`whitespace-normal`) is a row and keeps the corner. Icon sizes pair with the
 * text size of the same height. An icon-only button must have an `aria-label`, which also becomes its tooltip unless it sets a
 * `title`. A button that is working stays in place, disabled, with its label ending in "…" (Saving…).
 */
const SIZES: Record<string, string> = {
  lg: "h-auto min-h-8 gap-1.5 px-3 py-0 [&_svg:not([class*='size-'])]:size-(--icon-size)",
  default: "h-auto min-h-7 gap-1.5 px-2.5 py-0 [&_svg:not([class*='size-'])]:size-(--icon-size)",
  sm: "h-auto min-h-6 gap-1 px-2 py-0 text-[length:var(--font-caption)] leading-4 [&_svg:not([class*='size-'])]:size-(--icon-compact)",
  icon: "size-8 min-h-8 p-0 [&_svg:not([class*='size-'])]:size-(--icon-size)",
  'icon-sm': "size-7 min-h-7 p-0 [&_svg:not([class*='size-'])]:size-(--icon-size)",
  'icon-xs': "size-6 min-h-6 p-0 [&_svg:not([class*='size-'])]:size-(--icon-compact)",
}
// `xs` and `icon-lg` are the registry's names for the same steps: kept so no caller has to choose between equal sizes.
SIZES.xs = SIZES.sm!
SIZES['icon-lg'] = SIZES.icon!

/** Role fills on top of the registry's variants; every colour is a theme token. */
const VARIANTS: Record<string, string> = {
  default: PRIMARY_ACTION_CLASS,
  secondary: 'bg-fill text-foreground hover:bg-fill-hover aria-expanded:bg-fill-hover aria-expanded:text-foreground',
  ghost: 'text-muted-foreground hover:text-foreground aria-expanded:text-foreground',
  // The error colour darkened so its white text reads on any theme.
  destructive:
    'border-transparent bg-[color-mix(in_srgb,var(--bad),black_30%)] text-(--bad-ink) hover:bg-[color-mix(in_srgb,var(--bad),black_18%)] dark:bg-[color-mix(in_srgb,var(--bad),black_30%)] dark:hover:bg-[color-mix(in_srgb,var(--bad),black_18%)]',
  link: LINK,
}

/**
 * A disabled button that carries a `title` stays hoverable and focusable so its tooltip can say why it is unavailable;
 * a natively disabled button gets no pointer events or focus, so its title would never show. Clicks and keys are still
 * swallowed by Base UI. These classes keep it looking disabled and stop the hover fill.
 */
const EXPLAINED_DISABLED: Record<string, string> = {
  secondary: 'data-disabled:hover:bg-fill',
  ghost: 'data-disabled:hover:bg-transparent',
  default:
    'data-disabled:bg-raised data-disabled:text-muted-foreground data-disabled:opacity-100 data-disabled:hover:bg-raised',
  destructive: 'data-disabled:hover:bg-[color-mix(in_srgb,var(--bad),black_30%)]',
  link: 'data-disabled:hover:no-underline',
}

/**
 * The press keeps a button where it is. Resetting the press's vertical shift to zero would also drop a centring shift
 * (`-translate-y-1/2`) that an overlay button such as a viewer's previous and next arrows uses for its place, so on
 * press it dropped half its height and sprang back. A centred button keeps its centring shift while pressed instead.
 */
function stillOnPress(className: unknown) {
  return typeof className === 'string' && /(^|\s)-translate-y-1\/2(\s|$)/.test(className)
    ? 'active:not-aria-[haspopup]:-translate-y-1/2'
    : 'active:not-aria-[haspopup]:translate-y-0'
}

/**
 * A full-width button lays out as a row (a disclosure, a list entry), and one whose words wrap can run to several lines,
 * where a capsule's ends would cut into the text; both keep the corner even when asked to be round.
 */
function isRow(className: unknown) {
  return typeof className === 'string' && /(^|\s)(w-full|whitespace-normal)(\s|$)/.test(className)
}

type NativeProps = ComponentProps<typeof NativeButton>
type IconSize = 'icon' | 'icon-xs' | 'icon-sm' | 'icon-lg'
/** A capsule (or circle) instead of the control corner, for a floating control or a pill among chips. */
type Shape = { round?: boolean }
type ButtonProps =
  | (NativeProps & Shape & { size?: Exclude<NativeProps['size'], IconSize> })
  // An icon-only button has no visible words, so it has to be named.
  | (NativeProps & Shape & ({ 'aria-label': string } | { 'aria-labelledby': string }))

/**
 * Keep desktop density and the user's font size while composing the registry Button. A press neither moves nor shrinks
 * a button: the registry nudges every button but a menu trigger down a pixel, and a scaled press made wide controls such
 * as the goal bar visibly shrink under the pointer. A full-width row takes the pressed fill instead (`RowButton`).
 */
export function Button({ className, size, variant: asked = 'secondary', round = false, ...props }: ButtonProps) {
  // Buttons are marked by role, and by fill, never by outline. An outlined button reads as secondary.
  const variant = asked === 'outline' ? 'secondary' : asked
  const field = useSettingsField()
  const disabled = props.disabled || field?.disabled
  const explained =
    !!disabled && props.focusableWhenDisabled === undefined && typeof props.title === 'string' && !!props.title.trim()
  const iconOnly = !!size?.startsWith('icon')
  return (
    <NativeButton
      variant={variant}
      size={size}
      className={cn(
        variant === 'tree'
          ? 'rounded-(--radius-s)'
          : round && !isRow(className)
            ? 'rounded-(--radius-full)'
            : 'rounded-(--radius-control)',
        'text-[length:var(--font-control)] whitespace-inherit disabled:opacity-40',
        stillOnPress(className),
        variant === 'tree' ? 'font-normal' : 'font-medium',
        variant !== 'tree' &&
          variant !== 'link' &&
          !disabled &&
          'transition-[background-color,color,border-color] duration-(--press-duration) ease-(--ease)',
        variant === 'link' || variant === 'tree' ? null : SIZES[size ?? 'default'],
        variant && VARIANTS[variant],
        typeof className === 'string' ? textSizes(className) : className,
        variant === 'ghost' && fillHover(className),
        explained &&
          cn('data-disabled:opacity-40 data-disabled:cursor-default', variant && EXPLAINED_DISABLED[variant]),
      )}
      {...props}
      // Ramu shows `title` as its tooltip (TitleTooltips), so an icon-only button's name is also what hovering shows.
      title={props.title ?? (iconOnly ? props['aria-label'] : undefined)}
      disabled={disabled}
      focusableWhenDisabled={explained || props.focusableWhenDisabled}
    />
  )
}
