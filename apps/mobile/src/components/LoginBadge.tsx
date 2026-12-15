import { Text, View } from 'react-native'
import { PROJECT_TILE_COLORS } from '@ramu/shared/projectIcon'
import { loginBadge, threadLogin, type LoginBadge as Badge } from '@ramu/shared/providers/loginBadge'
import { providerName } from '@ramu/shared/providers/providers'
import type { AgentProvider } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { useAccountLabel, useAccountNamesShown } from '../runtime/accountNames'
import { useAccountLogins } from '../runtime/useAccountLogins'
import { useStore } from '../runtime/store'
import { useTheme } from '../theme'

/**
 * Which of a provider's logins something runs on, as on the desktop: a small round letter in the login's own color,
 * drawn only where the provider has several logins on. `name` is what a screen reader hears; without one it is only
 * decoration, beside a name already written out.
 */
export function LoginBadge({ badge, name, size = 14 }: { badge: Badge; name?: string; size?: number }) {
  const { scheme } = useTheme()
  const say = useSay()
  const colors = PROJECT_TILE_COLORS[badge.color]![scheme]
  return (
    <View
      {...(name
        ? { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel: `${say('Account')}: ${name}` }
        : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const })}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        flexShrink: 0,
        backgroundColor: colors.background,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text
        allowFontScaling={false}
        style={{ color: colors.foreground, fontSize: Math.max(8, Math.round(size * 0.6)), fontWeight: '600' }}
      >
        {badge.letter}
      </Text>
    </View>
  )
}

/**
 * The badge of the login a thread runs on, from its settings, so a thread moved to another login shows the new one.
 * Null with one login on, or a host that tells nothing about its logins.
 */
export function useThreadLoginBadge(
  computerId: string | undefined,
  provider: AgentProvider,
  accountId: string | undefined,
  enabled = true,
) {
  const store = useStore()
  const config = computerId ? store.appPreferences[computerId]?.providerBinaries : undefined
  const id = enabled ? threadLogin(config, provider, accountId) : null
  const logins = useAccountLogins(computerId ? [computerId] : [], !!id)[computerId ?? '']?.[provider] ?? {}
  // Named as the model picker names it, so the letter and its name match the picker's.
  const shown = useAccountNamesShown('picker')
  const label = useAccountLabel(computerId, 'picker')
  if (!id) return null
  return {
    badge: loginBadge(config, provider, id, logins[id], shown),
    name: label(provider, id, logins[id]) ?? providerName(provider),
  }
}
