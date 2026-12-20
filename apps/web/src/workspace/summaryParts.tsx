import type { ReactNode } from 'react'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { ChevronDown } from '@/icons'

/**
 * A titled group in the card. The label and the rows start on one line, 16px in. One whose content is empty (a goal
 * this thread does not have) is not drawn; `bodyRef` gives a body the chat fills in through a portal.
 */
export function Section({
  label,
  action,
  collapsed,
  onToggle,
  bodyRef,
  bodyClassName,
  children,
}: {
  label: string
  action?: ReactNode
  /** With `onToggle`, the label folds the group. */
  collapsed?: boolean
  onToggle?: () => void
  bodyRef?: (element: HTMLElement | null) => void
  bodyClassName?: string
  children?: ReactNode
}) {
  return (
    <section aria-label={label} className="flex flex-col [&:not(:has(.section-body_>_*))]:hidden">
      <div className="flex h-6 items-center justify-between">
        {onToggle ? (
          <Button
            variant="ghost"
            size="xs"
            className="h-6 gap-1 px-2 text-caption font-medium text-muted-foreground aria-expanded:bg-transparent"
            aria-expanded={!collapsed}
            onClick={onToggle}
          >
            {label}
            <ChevronDown className={cn('size-3 transition-transform', collapsed && '-rotate-90')} />
          </Button>
        ) : (
          <h3 className="m-0 px-2 text-caption font-medium text-muted-foreground">{label}</h3>
        )}
        {action}
      </div>
      <div
        ref={bodyRef}
        className={cn(
          'section-body flex flex-col items-stretch gap-0.5 [&_>_.header-fit]:self-start [&_>_*]:max-w-full',
          collapsed && 'hidden',
          bodyClassName,
        )}
      >
        {children}
      </div>
    </section>
  )
}

/** The look of a row in the card: one line, the icon on the label's line, the text at body size. */
export const SUMMARY_ROW_CLASS =
  'h-8 w-full justify-start gap-2.5 px-2 text-[length:var(--font-chat)] font-normal [&_svg]:size-4 [&_svg]:text-muted-foreground'

export function Row({
  icon,
  onClick,
  pressed,
  children,
}: {
  icon: ReactNode
  onClick: () => void
  /** Set for a row that toggles something open beside the chat. */
  pressed?: boolean
  children: ReactNode
}) {
  return (
    <Button variant="ghost" aria-pressed={pressed} className={SUMMARY_ROW_CLASS} onClick={onClick}>
      {icon}
      {children}
    </Button>
  )
}
