import type { ReactNode } from 'react'
import { ButtonGroup } from '@/components/ui/button-group'
import { ChevronDown } from '@/icons'
import { Menu, type MenuEntry } from '../Menu'
import { Button } from './desktop-button'

/**
 * One action with its alternatives beside it (Start a thread in the issue's project, or in another): the main button
 * does the usual thing and the chevron, past a hairline gap, opens a menu of the others. Both halves share the look.
 */
export function SplitButton({
  children,
  onClick,
  disabled = false,
  title,
  variant = 'default',
  menuLabel,
  items,
}: {
  children: ReactNode
  onClick: () => void
  disabled?: boolean
  title?: string
  variant?: 'default' | 'secondary'
  menuLabel: string
  items: MenuEntry[]
}) {
  return (
    // The group's own end corner is the row's, not a control's.
    <ButtonGroup className="gap-px [&>[data-slot]:not(:has(~[data-slot]))]:rounded-r-(--radius-control)!">
      <Button variant={variant} disabled={disabled} title={title} className="rounded-r-none" onClick={onClick}>
        {children}
      </Button>
      <Menu
        variant={variant}
        label={menuLabel}
        align="end"
        items={items}
        disabled={!items.length}
        menuClassName="max-h-[60vh] overflow-auto"
        className="w-7 flex-none rounded-l-none px-0"
        icon={<ChevronDown size={14} aria-hidden="true" />}
      />
    </ButtonGroup>
  )
}
