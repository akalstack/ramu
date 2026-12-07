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
  warn: 'bg-(--need-wash) text-need',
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
 * A short state or fact as a rounded pill: a pull request's stage, a run's outcome, "Confirmed". `micro` sits inside a
 * row beside a title; `caption` is a fact chip in a card.
 */
export function Pill({
  tone = 'neutral',
  size = 'micro',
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
    <span
      className={cn(
        'inline-flex max-w-full min-w-0 flex-none items-center gap-1 rounded-(--radius-chip) whitespace-nowrap',
        size === 'micro' ? 'px-1.5 text-micro leading-[18px] font-medium' : 'px-2 py-px text-caption',
        TONE_WASH[tone],
        className,
      )}
      {...rest}
    >
      {icon && (
        <span className="flex flex-none [&_svg]:size-3" aria-hidden>
          {icon}
        </span>
      )}
      <span className="min-w-0 truncate">{children}</span>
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
