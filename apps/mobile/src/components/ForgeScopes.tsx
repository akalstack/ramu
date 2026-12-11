import { View } from 'react-native'
import { FORGE_FEATURE_TEXT, FORGE_SCOPES, featuresOf } from '@ramu/shared/forgeScopes'
import type { ForgeService } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { font, space } from '../theme'
import { T } from './ui'

type Say = ReturnType<typeof useSay>

const featureList = (say: Say, host: ForgeService, scope: string) =>
  featuresOf(host, scope)
    .map((feature) => say(FORGE_FEATURE_TEXT[feature]))
    .join(', ')

/** Every scope Ramu uses on a service and what each one is for, so the token made once has all of them. */
export function ScopeList({ host }: { host: ForgeService }) {
  const say = useSay()
  return (
    <View style={{ gap: space.xs }}>
      <T size={font.caption} tone="text2" weight="600">
        {say('Permissions Ramu uses')}
      </T>
      {FORGE_SCOPES[host].map((entry) => (
        <T key={entry.scope} size={font.caption} tone="text2" style={{ lineHeight: 18 }}>
          <T size={font.caption} weight="600">
            {entry.scope}
          </T>
          {entry.required ? ` · ${say('Needed')}` : ''}
          {` · ${featureList(say, host, entry.scope)}`}
        </T>
      ))}
    </View>
  )
}

/** A line naming the scopes a connected token lacks and what stops working without them; null when none. */
export function missingScopesLine(say: Say, host: ForgeService, missing: readonly string[] | undefined): string | null {
  if (!missing?.length) return null
  return missing
    .map(
      (scope) =>
        `${say('Missing {scope}', { scope })}: ${say('Needed for: {what}.', { what: featureList(say, host, scope) })}`,
    )
    .join('\n')
}
