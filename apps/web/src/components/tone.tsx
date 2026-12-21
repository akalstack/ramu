import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from 'cn'

/**
 * How much something asks of the person, in the theme's state colors: done, needs a look, failed, Ramu's own accent,
 * or nothing in particular. Every pill, round mark and notice reads one of these, so a theme change reaches them all.
 */
export type Tone = 'neutral' | 'accent' | 'ok' | 'warn' | 'bad'

/**
 * A tinted wash with its text color, for pills and marks. Keep each string whole so Tailwind finds its tokens. The
 * accent is a pale purple, so on paper-white surfaces its text takes the deeper primary to stay readable.
 */
export const TONE_WASH: Record<Tone, string> = {
  neutral: 'bg-fill text-muted-foreground',
  accent: 'bg-(--accent-wash) text-[color:light-dark(var(--primary),var(--accent))]',
  ok: 'bg-(--ok-wash) text-ok',
  warn: 'bg-fill text-need',
  bad: 'bg-(--bad-wash) text-bad',
}
export const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-muted-foreground',
  accent: 'text-[color:light-dark(var(--primary),var(--accent))]',
  ok: 'text-ok',
  warn: 'text-need',
  bad: 'text-bad',
}

/**
 * The one badge shape, taken from the pull request badge: 20px tall, 7px sides, a fully rounded capsule, the words at
 * the badge size (11.5px by default, following the text size setting) in a semibold weight. Pills, the UI `Badge`, trust
 * labels and pull request states all spell it from here; add colours (`TONE_WASH`) and content, never another size.
 * Full rounding is for these pills only, not for ordinary buttons.
 */
export const BADGE_SHAPE =
  'inline-flex h-5 max-w-full min-w-0 flex-none items-center gap-1 rounded-full px-[7px] text-badge leading-none font-semibold whitespace-nowrap'

/** A badge's words, cut with an ellipsis when long; the taller line keeps the clip from cutting the tails of g and y. */
export const BADGE_WORDS = 'min-w-0 truncate leading-4'

/** The same size for a count: square-ish, with a 6px corner and equal width for one digit. */
export const BADGE_COUNT_SHAPE =
  'inline-grid h-[18px] min-w-[18px] flex-none place-items-center rounded-[6px] px-[5px] text-badge leading-none font-medium tabular-nums'

/**
 * A short state or fact as a rounded pill: a pull request's stage, a run's outcome, "Confirmed". `size` is kept for
 * callers that still pass it; every pill is the one badge size.
 */
export function Pill({
  tone = 'neutral',
  size: _size,
  icon,
  children,
  className,
  ...rest
}: {
  tone?: Tone
  size?: 'micro' | 'caption'
  icon?: ReactNode
  children: ReactNode
} & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span className={cn(BADGE_SHAPE, TONE_WASH[tone], className)} {...rest}>
      {icon && (
        <span className="flex flex-none [&_svg]:size-3" aria-hidden>
          {icon}
        </span>
      )}
      <span className={BADGE_WORDS}>{children}</span>
    </span>
  )
}

/** The round mark that starts a row: what the row is, tinted by its tone. */
export function ToneMark({
  tone = 'neutral',
  size = 'md',
  children,
  className,
}: {
  tone?: Tone
  /** `md` starts a list row; `sm` sits beside a single line. */
  size?: 'sm' | 'md'
  children: ReactNode
  className?: string
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid flex-none place-items-center rounded-full',
        size === 'md' ? 'size-8 [&_svg]:size-[15px]' : 'size-6 [&_svg]:size-3.5',
        TONE_WASH[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}
