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

/** A plan window's fill by how close it is to its limit: quiet while there is room, amber near it, red at it. */
export const USAGE_FILL = { ok: 'bg-(--text-3)', warn: 'bg-need', bad: 'bg-bad' } as const
