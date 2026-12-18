import type { ReactNode } from 'react'

/**
 * The chip bar above the message box on the start screens: New thread's host, project and checkout chips and New
 * chat's host chip sit in this one row, so the two screens keep the same height and spacing.
 */
export function StartBar({ children, trailing }: { children: ReactNode; trailing?: ReactNode }) {
  return (
    <div className="start-chips-row flex min-w-0 items-start gap-0.5">
      <div className="start-context flex min-w-0 flex-1 flex-wrap items-center gap-0.5">{children}</div>
      {trailing}
    </div>
  )
}
