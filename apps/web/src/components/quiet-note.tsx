import type { ReactNode } from 'react'
import type { LucideIcon } from '@/icons'

/** An icon over one muted line in the middle of an empty area, with at most one thing to do about it. */
export function QuietNote({
  icon: Mark,
  children,
  action,
}: {
  icon: LucideIcon
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-2.5 p-6 text-center text-control text-muted-foreground">
      <Mark size={20} className="flex-none" aria-hidden="true" />
      <p className="m-0 max-w-80 text-balance">{children}</p>
      {action}
    </div>
  )
}
