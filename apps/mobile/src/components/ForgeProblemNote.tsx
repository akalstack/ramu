import { useState } from 'react'
import { View } from 'react-native'
import { FORGE_FEATURE_TEXT, forgeProblemText, forgeTokenPage } from '@ramu/shared/forgeScopes'
import type { ForgeProblem } from '@ramu/shared/types'
import { ExternalLink, Info, RefreshCw, ShieldAlert } from '../icons'
import { useSay } from '../i18n'
import { openLink } from '../runtime/feedback'
import { space } from '../theme'
import { RefreshIcon } from './RefreshIcon'
import { Button, Notice } from './ui'

/**
 * Why a picker's list is short or empty, shown above it: the permission the token lacks with what it breaks and where
 * to make a new token, or a list that failed to arrive with Retry. `recent` says the people shown come from the
 * repository's latest pull requests instead.
 */
export function ForgeProblemNote({
  problem,
  recent,
  onRetry,
}: {
  problem: ForgeProblem | null
  recent: boolean
  onRetry?: () => Promise<unknown>
}) {
  const say = useSay()
  const [retrying, setRetrying] = useState(false)
  if (!problem && !recent) return null
  const recentLine = recent ? say('Showing people from recent pull requests.') : null
  let note
  if (!problem) note = <Notice icon={Info}>{recentLine}</Notice>
  else if (problem.kind === 'unavailable') {
    const text = forgeProblemText(problem)
    note = (
      <Notice
        icon={RefreshCw}
        title={say(text.title, text.values)}
        actions={
          onRetry ? (
            <Button
              kind="secondary"
              size="sm"
              lead={(icon) => <RefreshIcon busy={retrying} {...icon} />}
              title={say('Retry')}
              busy={retrying}
              onPress={() => {
                setRetrying(true)
                void onRetry().finally(() => setRetrying(false))
              }}
            />
          ) : undefined
        }
      >
        {recentLine}
      </Notice>
    )
  } else {
    const text = forgeProblemText(problem)
    const page = forgeTokenPage(problem.host, problem.origin)
    note = (
      <Notice
        tone="need"
        icon={ShieldAlert}
        title={say(text.title, text.values)}
        actions={
          page ? (
            <Button
              kind="secondary"
              size="sm"
              icon={ExternalLink}
              title={say('New token')}
              onPress={() => void openLink(page)}
            />
          ) : undefined
        }
      >
        {say('Needed for: {what}. Make a token with it, then replace this one in Settings → Git.', {
          what: say(FORGE_FEATURE_TEXT[problem.what]),
        })}
        {recentLine ? `\n${recentLine}` : ''}
      </Notice>
    )
  }
  return <View style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>{note}</View>
}
