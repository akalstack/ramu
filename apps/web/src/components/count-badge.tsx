import { cn } from 'cn'
import { formatCount } from '../i18n'

/**
 * The one count chip: sidebar places, section headers, tabs and the rail. A small rounded chip, 18px tall, in the
 * muted fill; `need` tints it amber for what waits on the person. Zero shows nothing, so callers need no guard.
 */
export function CountBadge({
  count,
  need = false,
  cap = false,
  showZero = false,
  className,
  ...rest
}: {
  count: number | undefined
  /** Waits on the person: the amber wash instead of the muted fill. */
  need?: boolean
  /** Shows 99+ above ninety-nine, for a tab or a place row where width is tight. */
  cap?: boolean
  /** A section header that lists nothing still says "0". */
  showZero?: boolean
} & Omit<React.HTMLAttributes<HTMLSpanElement>, 'children'>) {
  if (count === undefined || count < 0 || (count === 0 && !showZero)) return null
  return (
    <span
      data-count-badge={need ? 'need' : 'plain'}
      className={cn(
        'inline-grid h-[18px] min-w-[18px] flex-none place-items-center rounded-[6px] px-[5px] text-[length:11.5px] leading-none font-medium tabular-nums',
        need ? 'bg-(--need-wash) text-need font-semibold' : 'bg-fill text-(--text-3)',
        className,
      )}
      {...rest}
    >
      {cap && count > 99 ? '99+' : formatCount(count)}
    </span>
  )
}
