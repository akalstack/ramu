import type { ReactNode } from 'react'
import { cn } from 'cn'

/**
 * One fact as a label and its value on a line: Check-in · Fri 12 Dec, To · ayu@example.com. Rows stacked in a column
 * line their values up, so a booking, an order or a message reads like a receipt.
 */
export function DetailRow({
  icon,
  label,
  children,
  className,
}: {
  icon?: ReactNode
  label: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex min-w-0 items-baseline gap-3 text-control', className)}>
      <span className="flex w-[34%] max-w-[160px] min-w-[72px] flex-none items-center gap-1.5 text-muted-foreground">
        {icon && (
          <span className="flex flex-none self-center [&_svg]:size-3.5" aria-hidden>
            {icon}
          </span>
        )}
        <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
      </span>
      <span className="min-w-0 flex-1 text-foreground [overflow-wrap:anywhere]">{children}</span>
    </div>
  )
}
