import { useEffect, useRef } from 'react'
import { useRouter } from 'expo-router'
import { loginBadge, threadLogin } from '@ramu/shared/providers/loginBadge'
import { loginUsage } from '@ramu/shared/providers/loginUsage'
import { otherLogins } from '@ramu/shared/providers/otherLogins'
import { providerAccountOrder, providerName } from '@ramu/shared/providers/providers'
import type { LimitChoice } from '@ramu/shared/chat/startLimit'
import { Clock3, Layers } from '../icons'
import { useSay } from '../i18n'
import { useAccountLabel, useAccountNamesShown } from '../runtime/accountNames'
import { afterDismissals } from '../runtime/presentation'
import { useStore } from '../runtime/store'
import { useAccountLogins } from '../runtime/useAccountLogins'
import { useAccountUsage } from '../runtime/useAccountUsage'
import { font } from '../theme'
import { LoginBadge } from './LoginBadge'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Sheet, T } from './ui'

/** As on the desktop: the provider's other logins, from what the phone holds; null when there is nothing to choose. */
export function useOtherLogins(
  computerId: string,
  on: Pick<LimitChoice, 'provider' | 'model' | 'accountId'> | undefined,
) {
  const store = useStore()
  const config = store.appPreferences[computerId]?.providerBinaries
  const provider = on?.provider ?? 'claude-code'
  const order = providerAccountOrder(config, provider)
  const several = !!on && order.length > 1
  const logins = useAccountLogins([computerId], several)[computerId]?.[provider] ?? {}
  const readings = useAccountUsage(computerId, several)
  const label = useAccountLabel(computerId, 'picker')
  const shown = useAccountNamesShown('picker')
  const current = threadLogin(config, provider, on?.accountId)
  if (!several || !on || !current) return null
  const list = otherLogins(
    order,
    current,
    (id) => loginUsage(readings, provider, id, on.model),
    (id) => !!logins[id]?.signedOut,
    store.language,
  )
  return list.length
    ? {
        list,
        provider,
        name: (id: string) => label(provider, id, logins[id]) ?? providerName(provider),
        badge: (id: string) => loginBadge(config, provider, id, logins[id], shown),
      }
    : null
}
export type OtherLogins = NonNullable<ReturnType<typeof useOtherLogins>>

/**
 * The menu behind the arrow of a usage limit line. It only lists the logins: Ramu never goes to another subscription
 * login unless the person taps it here.
 */
export function LoginSheet({
  computerId,
  logins,
  open,
  onClose,
  onPick,
  onOtherModel,
}: {
  computerId: string
  logins: OtherLogins | null
  open: boolean
  onClose: () => void
  onPick: (accountId: string) => void
  onOtherModel: () => void
}) {
  const say = useSay()
  const router = useRouter()
  // The list it opened with stays while it closes, though a move ends the limit at once.
  const kept = useRef(logins)
  useEffect(() => {
    if (logins) kept.current = logins
  })
  const shown = logins ?? kept.current
  return (
    <Sheet open={open && !!shown} onClose={onClose} title={say('Choose another login')}>
      {shown ? (
        <SheetGroup title={say('{0} account', { 0: providerName(shown.provider) })}>
          {shown.list.map(({ id, state, line }) => (
            <SheetOption
              key={id}
              leading={<LoginBadge badge={shown.badge(id)} size={28} />}
              title={shown.name(id)}
              foot={
                <T size={font.caption} tone="text2">
                  {state === 'signed-out' ? `${line} · ${say('Sign in')}` : line}
                </T>
              }
              onPress={() => {
                onClose()
                if (state === 'signed-out')
                  afterDismissals(() =>
                    router.push({
                      pathname: '/settings/[section]',
                      params: { section: 'providers', host: computerId },
                    }),
                  )
                else onPick(id)
              }}
            />
          ))}
        </SheetGroup>
      ) : null}
      <SheetGroup>
        <SheetOption
          icon={Layers}
          title={say('Other model…')}
          onPress={() => {
            onClose()
            afterDismissals(onOtherModel)
          }}
        />
        <SheetOption icon={Clock3} title={say('Keep waiting')} onPress={onClose} />
      </SheetGroup>
    </Sheet>
  )
}
