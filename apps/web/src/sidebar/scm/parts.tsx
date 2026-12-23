import type { ReactNode } from 'react'
import { ChevronRight } from '@/icons'
import { CountBadge } from '@/components/count-badge'
import { Button } from '@/components/desktop-button'
import { formatCount } from '../../i18n'
import { CARET, GROUP_TOGGLE, ICON_BUTTON, SUB_TITLE } from './classes'

export function Caret({ open }: { open: boolean }) {
  return <ChevronRight size={13} className={open ? `${CARET} open` : CARET} />
}

/**
 * Foldable "Conflicts" / "Staged" / "Changes" heading on one line: its name (truncated when the panel is narrow), icon
 * actions and its count, in the column of the rows' Git letters. `children` are extra actions drawn before the bulk
 * action. A quiet heading shows its actions on hover and keyboard focus.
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
  quiet = false,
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
  quiet?: boolean
  onAction: () => void
  children?: ReactNode
}) {
  return (
    <div className={`${SUB_TITLE} group/heading ${quiet ? 'm-[6px_0_2px]! pl-2' : ''}`}>
      <Button variant="tree" className={GROUP_TOGGLE} aria-expanded={open} onClick={onToggle}>
        <Caret open={open} />
        <span className="min-w-0 truncate">{label}</span>
        {tone === 'need' && <CountBadge count={count} need className="ml-auto" />}
      </Button>
      {children}
      {!!count && showAction && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={
            quiet
              ? `${ICON_BUTTON} opacity-0 group-hover/heading:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100`
              : ICON_BUTTON
          }
          aria-label={actionLabel}
          title={actionLabel}
          disabled={busy}
          onClick={onAction}
        >
          {actionIcon}
        </Button>
      )}
      {tone !== 'need' && (
        <span className="min-w-5 pr-2 pl-1 text-right text-caption" aria-hidden="true">
          {formatCount(count)}
        </span>
      )}
    </div>
  )
}
