import { View } from 'react-native'
import type { PullRequestAutomation, PullRequestWatchStatus } from '@ramu/shared/types'
import { addressReviewsText, fixChecksText } from '@ramu/shared/pullRequestWatchText'
import { font, space } from '../theme'
import { useSay } from '../i18n'
import { T, Toggle } from './ui'

/** One watched pull request's two switches, each with where it stands. */
export function WatchSwitches({
  status,
  disabled,
  onChange,
}: {
  status: PullRequestWatchStatus
  disabled: boolean
  onChange: (kind: PullRequestAutomation, on: boolean) => unknown
}) {
  const say = useSay()
  const { fixChecks, addressReviews } = status
  if (!fixChecks || !addressReviews) return null
  const fix = fixChecksText(fixChecks)
  const rows = [
    {
      kind: 'fixChecks' as const,
      title: say('Fix checks until green'),
      on: fixChecks.on,
      state: say(fix.text, fix.values),
      stopped: fixChecks.on && fixChecks.state === 'gave-up',
    },
    {
      kind: 'addressReviews' as const,
      title: say('Address review comments'),
      on: addressReviews.on,
      state: say(addressReviewsText(addressReviews)),
      stopped: addressReviews.on && addressReviews.paused,
    },
  ]
  return (
    <View style={{ gap: space.m, marginTop: space.m }}>
      {rows.map((row) => (
        <View key={row.kind} style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
          <View style={{ flex: 1 }}>
            <T size={font.control}>{row.title}</T>
            <T size={font.caption} tone={row.stopped ? 'need' : 'text2'}>
              {row.state}
            </T>
          </View>
          <Toggle
            accessibilityLabel={row.title}
            disabled={disabled}
            value={row.on}
            onValueChange={(on) => onChange(row.kind, on)}
          />
        </View>
      ))}
    </View>
  )
}
