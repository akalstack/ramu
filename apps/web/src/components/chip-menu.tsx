import type { ReactNode } from 'react'
import { cn } from 'cn'
import { ChevronDown } from '@/icons'
import { Menu, type MenuEntry } from '../Menu'
import { CHIP_CLASS } from './button-classes'

/**
 * A short fixed choice drawn as a chip (DIRECTION.md filters): the chosen option's name and a chevron, opening a menu
 * that marks it. `label` names the choice for assistive tech, as in "Sort: Recently updated".
 */
export function ChipMenu({
  label,
  value,
  options,
  onChange,
  icon,
  className,
  disabled = false,
}: {
  label: string
  value: string
  options: { value: string; label: string; title?: string }[]
  onChange: (value: string) => void
  icon?: ReactNode
  className?: string
  disabled?: boolean
}) {
  const chosen = options.find((option) => option.value === value)
  const items: MenuEntry[] = options.map((option) => ({
    key: option.value,
    label: option.label,
    title: option.title,
    selected: option.value === value,
    onSelect: () => onChange(option.value),
  }))
  return (
    <Menu
      standard
      label={chosen ? `${label}: ${chosen.label}` : label}
      align="start"
      items={items}
      disabled={disabled}
      menuClassName="max-h-[60vh] overflow-auto"
      className={cn(CHIP_CLASS, 'max-w-48 min-w-0', className)}
      icon={
        <>
          {icon}
          <span className="min-w-0 truncate">{chosen?.label ?? label}</span>
          <ChevronDown size={12} className="flex-none text-muted-foreground" aria-hidden="true" />
        </>
      }
    />
  )
}
