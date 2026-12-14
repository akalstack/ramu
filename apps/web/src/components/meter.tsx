import { cn } from 'cn'

/** One part of a meter: how much of the whole it is, and the fill that draws it (a Tailwind background class). */
export interface MeterPart {
  key: string
  value: number
  className: string
}

/** One entry of a meter's legend; `className` empty draws the hollow swatch that stands for what is left. */
export interface LegendEntry {
  key: string
  label: string
  text: string
  className: string
  /** Dimmed while it is zero, so the line keeps its shape between readings. */
  off?: boolean
}

const percent = (part: number, whole: number) => `${whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0}%`

/**
 * The 4px meter every reading shares (resources, storage, plan windows): a hairline track with its parts side by side
 * and a 2px gap between them, so a stacked reading and a single fill look the same. `label` is the reading in words.
 */
export function MeterTrack({
  parts,
  total,
  label,
  className,
}: {
  parts: readonly MeterPart[]
  total: number
  label: string
  className?: string
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className={cn('flex h-1 w-full flex-none gap-[2px] overflow-hidden rounded-[2px] bg-(--line)', className)}
    >
      {parts
        .filter((part) => part.value > 0)
        .map((part) => (
          <span
            key={part.key}
            className={cn('h-full min-w-[2px] rounded-[2px]', part.className)}
            style={{ width: percent(part.value, total) }}
          />
        ))}
    </div>
  )
}

/** The legend under a meter: a small swatch, the part's name and its figure. */
export function MeterLegend({ entries, className }: { entries: readonly LegendEntry[]; className?: string }) {
  return (
    <div
      className={cn('flex flex-wrap gap-x-3.5 gap-y-0.5 text-caption text-(--text-3) tabular-nums', className)}
      aria-hidden="true"
    >
      {entries.map((entry) => (
        <span key={entry.key} className={cn('inline-flex items-center gap-1.5', entry.off && 'opacity-55')}>
          <span
            className={cn(
              'size-[7px] flex-none rounded-[2px]',
              entry.className || 'shadow-[inset_0_0_0_1px_var(--line-2)]',
            )}
          />
          {entry.label} {entry.text}
        </span>
      ))}
    </div>
  )
}

/**
 * A 4px progress bar with an optional vertical tick marking a reference point on the same scale
 * (a plan's price in Cost & tokens, or how much of a limit window has elapsed in Plan limits).
 */
export function MarkedBar({
  value,
  mark,
  fillClassName,
  className,
  label,
  title,
  markTitle,
  inline = false,
}: {
  /** Filled percentage, 0 to 100. */
  value: number
  /** Reference tick position as a percentage, 0 to 100; omitted to hide the tick. */
  mark?: number | null
  fillClassName: string
  className?: string
  label?: string
  title?: string
  markTitle?: string
  /** Inline `<span>` track for compact bars inside buttons (like the status bar). */
  inline?: boolean
}) {
  const clamped = Math.max(0, Math.min(100, value))
  const clampedMark = mark !== undefined && mark !== null ? Math.max(0, Math.min(100, mark)) : null
  const Tag = inline ? 'span' : 'div'
  return (
    <Tag
      role={!inline && label ? 'progressbar' : undefined}
      aria-label={!inline ? label : undefined}
      aria-valuenow={!inline && label ? Math.round(clamped) : undefined}
      aria-valuemin={!inline && label ? 0 : undefined}
      aria-valuemax={!inline && label ? 100 : undefined}
      title={title}
      className={cn('relative h-1 rounded-full bg-foreground/10', inline ? 'block' : 'w-full', className)}
    >
      <span
        className={cn('absolute inset-y-0 left-0 rounded-full transition-[width] duration-300 ease-out', fillClassName)}
        style={{ width: `${clamped}%` }}
      />
      {clampedMark !== null && (
        <span
          aria-hidden="true"
          className="absolute -inset-y-0.5 w-0.5 bg-foreground"
          style={{ left: `clamp(0px, calc(${clampedMark}% - 1px), calc(100% - 2px))` }}
          title={markTitle}
        />
      )}
    </Tag>
  )
}
