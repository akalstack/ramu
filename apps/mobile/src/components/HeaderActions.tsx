import type { LucideIcon } from '../icons'
import type { HeaderMenuAction } from './Screen'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Sheet } from './ui'

/** What a screen's ⋯ button offers: a native menu on iOS (`menuOf`), the same rows in a sheet elsewhere. */
export interface HeaderAction {
  label: string
  icon: LucideIcon
  symbol: HeaderMenuAction['icon']
  onPress: () => void
  danger?: boolean
  disabled?: boolean
}

export const menuOf = (actions: readonly HeaderAction[]): HeaderMenuAction[] =>
  actions.map(({ label, symbol, onPress, danger, disabled }) => ({
    label,
    icon: symbol,
    onPress,
    ...(danger ? { destructive: true } : {}),
    ...(disabled ? { disabled } : {}),
  }))

/** The rows behind ⋯ where the platform has no menu of its own on the button. */
export function HeaderActionsSheet({
  open,
  onClose,
  title,
  actions,
}: {
  open: boolean
  onClose: () => void
  title: string
  actions: readonly HeaderAction[]
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <SheetGroup>
        {actions.map(({ label, icon, onPress, danger, disabled }) => (
          <SheetOption
            key={label}
            icon={icon}
            title={label}
            {...(danger ? { danger } : {})}
            {...(disabled ? { disabled } : {})}
            onPress={() => {
              onClose()
              onPress()
            }}
          />
        ))}
      </SheetGroup>
    </Sheet>
  )
}
