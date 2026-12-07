import type { ReactNode } from 'react'
import { cn } from 'cn'

/**
 * A quiet note inside a list or pane (DIRECTION.md `.note`): a sunken strip with a hairline, caption text and its
 * actions at the end. For facts that change nothing by themselves, such as a host being offline or a routine having
 * moved; something that needs a decision uses `Notice`.
 */
export function InlineNote({
  icon,
  children,
  actions,
  className,
}: {
  icon?: ReactNode
  children: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return (
    <div
      role="status"
      className={cn(
        'flex min-h-8 min-w-0 flex-none items-center gap-2 rounded-(--radius-row) bg-(--sunken) py-1 pr-1.5 pl-2.5 text-caption text-muted-foreground shadow-[inset_0_0_0_1px_var(--line)]',
        className,
      )}
    >
      {icon && (
        <span className="flex flex-none [&_svg]:size-3.5" aria-hidden>
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</span>
      {actions && <span className="flex flex-none items-center gap-0.5">{actions}</span>}
    </div>
  )
}
