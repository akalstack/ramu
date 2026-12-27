import { useState } from 'react'
import { loginBadge } from '@ramu/shared/providers/loginBadge'
import { loginChoices } from '@ramu/shared/providers/loginChoices'
import { providerAccountOrder, providerName } from '@ramu/shared/providers/providers'
import { resolveStep } from '@ramu/shared/providers/routing'
import type { AgentProvider } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { useAccountLabel, useAccountNamesShown } from '../runtime/accountNames'
import { useStore } from '../runtime/store'
import { useAccountLogins } from '../runtime/useAccountLogins'
import { useAccountUsage } from '../runtime/useAccountUsage'
import { control, space } from '../theme'
import { AccountNamesToggle } from './AccountNamesToggle'
import { LoginBadge } from './LoginBadge'
import { RowLabel } from './SettingRowContent'
import { SheetOption } from './SheetOptions'
import { Row, SelectValue, Sheet } from './ui'
import { PickGroup } from './PickSheet'

interface LoginPickerProps {
  computerId: string
  provider: AgentProvider
  model: string
  accountId: string | undefined
  /** Undefined is any login. */
  onChange: (accountId: string | undefined) => void
  /** For a row of the fallback order; see `loginChoices`. */
  taken?: (accountId: string | undefined) => boolean
  disabled?: boolean
}

function useLoginPicker({ computerId, provider, model, accountId, taken }: LoginPickerProps) {
  const store = useStore()
  const config = store.appPreferences[computerId]?.providerBinaries
  const wanted = !!accountId || providerAccountOrder(config, provider).length > 1
  const logins = useAccountLogins([computerId], wanted)[computerId]?.[provider] ?? {}
  const readings = useAccountUsage(computerId, wanted)
  const label = useAccountLabel(computerId, 'picker')
  const shown = useAccountNamesShown('picker')
  const picker = loginChoices({
    config,
    provider,
    // An empty model means the provider's default, whose own limits then count.
    model: resolveStep({ id: '', provider, model, effort: null }, store.catalogs?.[computerId] ?? [])?.model ?? model,
    accountId,
    logins,
    readings,
    name: (id) => label(provider, id, logins[id]) ?? providerName(provider),
    language: store.language,
    taken,
  })
  return picker && { ...picker, badge: (id: string) => loginBadge(config, provider, id, logins[id], shown) }
}

/**
 * Which login a model runs on, as on the desktop, in the sheet where the model is set up: any login, chosen by Ramu, or
 * one of the provider's, each with its room. Draws nothing while there is one login.
 */
export function LoginRows(props: LoginPickerProps) {
  const say = useSay()
  const picker = useLoginPicker(props)
  if (!picker) return null
  return (
    <PickGroup title={say('Login')} right={<AccountNamesToggle place="picker" />} footer={picker.problem}>
      {picker.choices.map((choice) => (
        <SheetOption
          key={choice.id || 'any'}
          leading={
            choice.state === 'any' || choice.state === 'removed' ? undefined : (
              <LoginBadge badge={picker.badge(choice.id)} size={28} />
            )
          }
          title={choice.label}
          help={choice.note}
          selected={choice.id === picker.selected}
          disabled={props.disabled || choice.disabled}
          onPress={() => {
            if (choice.id !== picker.selected) props.onChange(choice.id || undefined)
          }}
        />
      ))}
    </PickGroup>
  )
}

/** The same choice as one row that opens it, under a model chosen on a page. */
export function LoginRow(props: LoginPickerProps) {
  const say = useSay()
  const picker = useLoginPicker(props)
  const [open, setOpen] = useState(false)
  if (!picker) return null
  const chosen = picker.choices.find((choice) => choice.id === picker.selected)?.label ?? ''
  return (
    <>
      <Row
        accessibilityRole="button"
        accessibilityLabel={`${say('Login')}, ${chosen}`}
        disabled={props.disabled}
        style={{ paddingVertical: space.m, opacity: props.disabled ? control.disabledOpacity : 1 }}
        onPress={() => setOpen(true)}
      >
        <RowLabel title={say('Login')} help={picker.problem} />
        <SelectValue label={chosen} />
      </Row>
      <Sheet open={open} onClose={() => setOpen(false)} title={say('Login')}>
        <LoginRows
          {...props}
          onChange={(accountId) => {
            setOpen(false)
            props.onChange(accountId)
          }}
        />
      </Sheet>
    </>
  )
}
