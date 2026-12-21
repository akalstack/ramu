import type { ReactNode } from 'react'
import { ChevronRight } from '@/icons'
import { CountBadge } from '@/components/count-badge'
import { Button } from '@/components/desktop-button'
import { CARET, GROUP_TOGGLE, ICON_BUTTON, SUB_TITLE } from './classes'

export function Caret({ open }: { open: boolean }) {
  return <ChevronRight size={13} className={open ? `${CARET} open` : CARET} />
}

/**
 * Foldable "Conflicts" / "Staged" / "Changes" heading on one line: its name (truncated when the panel is narrow), its
 * count and icon actions. `children` are extra actions drawn before the bulk action, so the bulk action of every group
 * lines up at the right edge.
 */
export function ChangeGroupHeader({
  label,
  open,
  count,
  tone = 'plain',
  actionLabel,
  actionIcon,
  busy,
  onToggle,
  onAction,
  showAction = true,
  children,
}: {
  label: string
  open: boolean
  count: number
  tone?: 'plain' | 'need'
  actionLabel: string
  actionIcon: ReactNode
  busy: boolean
  onToggle: () => void
  showAction?: boolean
  onAction: () => void
  children?: ReactNode
}) {
  return (
    <div className={SUB_TITLE}>
      <Button variant="tree" className={GROUP_TOGGLE} aria-expanded={open} onClick={onToggle}>
        <Caret open={open} />
        <span className="min-w-0 truncate">{label}</span>
        <CountBadge count={count} need={tone === 'need'} className="ml-auto" />
      </Button>
      {children}
      {!!count && showAction && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON}
          aria-label={actionLabel}
          title={actionLabel}
          disabled={busy}
          onClick={onAction}
        >
          {actionIcon}
        </Button>
      )}
    </div>
  )
}
