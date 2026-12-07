import { useSettingsField } from '../settings/settingsField'
import type { ComponentProps } from 'react'
import { cn } from 'cn'
import { Button as NativeButton } from '@/components/ui/button'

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
 * A disabled button that carries a `title` stays hoverable and focusable so its tooltip can say why it is unavailable;
 * a natively disabled button gets no pointer events or focus, so its title would never show. Clicks and keys are still
 * swallowed by Base UI. These classes keep it looking disabled and stop the hover fill.
 */
const EXPLAINED_DISABLED: Record<string, string> = {
  secondary: 'data-disabled:hover:bg-fill',
  ghost: 'data-disabled:hover:bg-transparent',
  default: 'data-disabled:hover:bg-primary',
  outline: 'data-disabled:hover:bg-background',
  destructive: 'data-disabled:hover:bg-destructive/10',
  link: 'data-disabled:hover:no-underline',
}

/**
 * Keep desktop density and the user's font size while composing the registry Button. A press shrinks a button slightly
 * about its centre, so it answers at once and stays where it is: the registry nudges every button but a menu trigger
 * down a pixel, so neighbouring buttons in a toolbar moved differently under the pointer. Rows and links don't shrink;
 * a full-width row takes the pressed fill instead (`RowButton`).
 */
export function Button({ className, size, variant = 'secondary', ...props }: ComponentProps<typeof NativeButton>) {
  const field = useSettingsField()
  const disabled = props.disabled || field?.disabled
  const explained =
    !!disabled && props.focusableWhenDisabled === undefined && typeof props.title === 'string' && !!props.title.trim()
  return (
    <NativeButton
      variant={variant}
      size={size}
      className={cn(
        'text-[length:var(--font-body)] font-normal whitespace-inherit disabled:opacity-40 active:not-aria-[haspopup]:translate-y-0',
        variant !== 'tree' &&
          variant !== 'link' &&
          !disabled &&
          'transition-[background-color,color,border-color,transform] duration-(--press-duration) ease-(--ease) active:not-aria-[haspopup]:scale-[0.97]',
        size?.startsWith('icon') ? 'min-h-0' : variant === 'link' ? null : 'h-auto min-h-[26px]',
        variant === 'secondary' && 'bg-fill hover:bg-fill-hover',
        variant === 'link' && LINK,
        typeof className === 'string' ? textSizes(className) : className,
        (variant === 'ghost' || variant === 'outline') && fillHover(className),
        explained &&
          cn('data-disabled:opacity-40 data-disabled:cursor-default', variant && EXPLAINED_DISABLED[variant]),
      )}
      {...props}
      disabled={disabled}
      focusableWhenDisabled={explained || props.focusableWhenDisabled}
    />
  )
}
