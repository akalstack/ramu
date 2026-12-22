import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { ChevronDown } from '@/icons'
import { formatLocale, t, useLanguage } from '../i18n'
import { timeAgo } from '../Menu'
import { timeFormat } from '../views/agent/lib/format'

/**
 * The one card every block in a transcript that is not a message is drawn in: a filled surface with the medium corner,
 * no border, the control text size. Thread cards, reports, messages from elsewhere, questions and recordings all share
 * it, so the chat reads as one system.
 */
export const CARD_CLASS = 'my-2 flex min-w-0 flex-col rounded-(--radius-m) bg-fill text-control'

/** Inner padding, the same for the header, the lines and the folded words, so everything lines up under the title. */
const PAD = 'px-3.5'

export function TranscriptCard({
  label,
  role = 'group',
  className,
  children,
  ...data
}: {
  label: string
  role?: 'group' | 'note' | 'region'
  className?: string
  children: ReactNode
} & Record<`data-${string}`, string | undefined>) {
  return (
    <section className={cn(CARD_CLASS, className)} role={role} aria-label={label} {...data}>
      {children}
    </section>
  )
}

/**
 * A card's header: a 16px mark (an icon, or the sidebar's StatusGlyph for a thread), the title, quieter meta beside
 * it, and the time at the far end. Actions never go here; they sit in the card's action row.
 */
export function CardHeader({
  icon,
  title,
  meta,
  at,
  trailing,
  stacked = false,
  muted = false,
  menu,
}: {
  /** The card's ⋯ menu, at the far right. */
  menu?: ReactNode
  /** The title takes more than one line, so the mark, state and time stay level with its first. */
  stacked?: boolean
  /** What the card is about has settled: its title reads quieter. */
  muted?: boolean
  icon: ReactNode
  title: ReactNode
  meta?: ReactNode
  at?: number
  /** A state chip or short mark that belongs to the title, before the time. */
  trailing?: ReactNode
}) {
  return (
    <header
      className={cn(
        'flex min-h-9 min-w-0 gap-2 pt-1',
        stacked ? 'items-start py-2 [&>*]:leading-5' : 'items-center',
        PAD,
      )}
    >
      <span
        className="grid size-4 flex-none place-items-center text-muted-foreground [&>svg]:size-4"
        aria-hidden={typeof icon === 'string' ? undefined : true}
      >
        {icon}
      </span>
      <span
        className={cn(
          'min-w-0 flex-initial truncate',
          muted
            ? 'text-muted-foreground [&_*]:font-normal [&_button]:text-muted-foreground'
            : 'font-medium text-foreground',
        )}
      >
        {title}
      </span>
      {meta ? <span className="min-w-0 flex-1 truncate text-caption text-muted-foreground">{meta}</span> : null}
      {!meta && <span className="flex-1" />}
      {trailing}
      {at !== undefined && <CardTime at={at} />}
      {menu}
    </header>
  )
}

/** The one time format on cards: how long ago, with the full date and time on hover. */
export function CardTime({ at }: { at: number }) {
  useLanguage()
  const date = new Date(at)
  return (
    <time
      className="flex-none text-caption text-muted-foreground tabular-nums"
      dateTime={date.toISOString()}
      title={timeFormat(formatLocale()).full.format(date)}
    >
      {timeAgo(at)}
    </time>
  )
}

/** The card's lines under its header, indented to the title so every mark sits in the header icon's column. */
export function CardBody({ children }: { children: ReactNode }) {
  return <div className={cn('flex min-w-0 flex-col gap-1 pb-3', PAD)}>{children}</div>
}

const LINE_TONE = {
  muted: 'text-muted-foreground',
  good: 'text-ok',
  warn: 'text-need',
  bad: 'text-bad',
  accent: 'text-[color:light-dark(var(--primary),var(--accent))]',
} as const

export type CardTone = keyof typeof LINE_TONE

/** One fact on a card: a 13px mark in the header icon's column, then the words in caption size. */
export function CardLine({
  icon,
  tone = 'muted',
  title,
  children,
  ...data
}: {
  icon?: ReactNode
  tone?: CardTone
  title?: string
  children: ReactNode
} & Record<`data-${string}`, string | undefined>) {
  return (
    <div
      className={cn('flex min-h-5 min-w-0 items-center gap-2 text-caption', LINE_TONE[tone])}
      title={title}
      {...data}
    >
      <span className="grid w-4 flex-none place-items-center [&>svg]:size-[13px]" aria-hidden="true">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate">{children}</span>
    </div>
  )
}

/** The tallest a folded card's words stand, in pixels, before the fold ends on the last whole line that fits. */
const FOLD_MAX = 72

/**
 * Words that fold: they end on a whole block or line, never through one, with a short fade, until the card's Show more
 * opens them. The height snaps to the last block that fits whole, or its last whole line when one block is longer.
 */
export function CardFold({
  folded,
  children,
  ...data
}: { folded: boolean; children: ReactNode } & Record<`data-${string}`, string | undefined>) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    box.style.maxHeight = ''
    if (!folded) return
    const top = box.getBoundingClientRect().top
    let root: Element = box
    while (root.children.length === 1) root = root.children[0]!
    let fit = 0
    for (const block of Array.from(root.children)) {
      const bottom = block.getBoundingClientRect().bottom - top
      if (bottom <= FOLD_MAX) fit = bottom
      else {
        // A block that does not fit whole: keep its whole lines only, unless nothing fit before it.
        if (!fit) {
          const line = parseFloat(getComputedStyle(block).lineHeight) || 20
          fit = Math.max(line, Math.floor((FOLD_MAX - (block.getBoundingClientRect().top - top)) / line) * line)
        }
        break
      }
    }
    if (fit) box.style.maxHeight = `${Math.ceil(fit)}px`
  }, [folded, children])
  return (
    <div
      ref={ref}
      className={
        folded
          ? 'max-h-[4.5rem] overflow-hidden [mask-image:linear-gradient(to_bottom,black_calc(100%-0.75rem),transparent)]'
          : 'max-h-[360px] overflow-y-auto'
      }
      {...data}
    >
      {children}
    </div>
  )
}

/**
 * The card's action row, inside its padding at the foot: the actions in order of what is needed (the first one is the
 * next step), then Show more at the far end. Absent when there is nothing to do or open.
 */
export function CardActions({
  children,
  more,
  align = 'start',
}: {
  children?: ReactNode
  more?: { open: boolean; onToggle: () => void; label?: string }
  align?: 'start' | 'end'
}) {
  useLanguage()
  if (!children && !more) return null
  return (
    <div
      className={cn(
        '-mt-1 flex min-w-0 flex-wrap items-center empty:hidden',
        align === 'end' ? 'justify-end gap-1.5 px-3 pb-2.5' : 'gap-1 px-1.5 pb-1.5',
      )}
      data-card-actions=""
    >
      {children}
      {more && (
        <Button
          variant="ghost"
          size="xs"
          className="ml-auto gap-1 font-normal"
          aria-expanded={more.open}
          onClick={more.onToggle}
        >
          {more.open ? t('Show less') : (more.label ?? t('Show more'))}
          <ChevronDown size={12} className={`transition-transform ${more.open ? 'rotate-180' : ''}`} />
        </Button>
      )}
    </div>
  )
}
