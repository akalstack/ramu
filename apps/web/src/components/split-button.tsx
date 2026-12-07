import type { ReactNode } from 'react'
import { ButtonGroup } from '@/components/ui/button-group'
import { ChevronDown } from '@/icons'
import { Menu, type MenuEntry } from '../Menu'
import { Button } from './desktop-button'

/**
 * One action with its alternatives beside it (DIRECTION.md: Start a thread in the issue's project, or in another): the
 * main button does the usual thing and the chevron opens a menu of the others. Both halves share the look.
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
    <ButtonGroup className="gap-px">
      <Button variant={variant} disabled={disabled} title={title} className="rounded-r-none" onClick={onClick}>
        {children}
      </Button>
      <Menu
        standard
        label={menuLabel}
        align="end"
        items={items}
        disabled={!items.length}
        menuClassName="max-h-[60vh] overflow-auto"
        className={
          variant === 'default'
            ? 'primary inline-flex min-h-7 items-center rounded-l-none rounded-r-(--radius-s) border-transparent bg-primary px-1.5 text-primary-foreground hover:bg-primary-hover hover:text-primary-foreground aria-expanded:bg-primary-hover'
            : 'inline-flex min-h-7 items-center rounded-l-none rounded-r-(--radius-s) border-transparent bg-hover px-1.5 text-foreground hover:bg-fill-hover aria-expanded:bg-fill-hover'
        }
        icon={<ChevronDown size={14} aria-hidden="true" />}
      />
    </ButtonGroup>
  )
}
