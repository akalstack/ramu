import { View } from 'react-native'
import type { ClaudeCodeBatchResult } from '@ramu/shared/claudeCodePlugins'
import { useSay } from '../i18n'
import { font, space } from '../theme'
import { Button, Card, T } from './ui'

/** Plain per-login outcome for installing, updating or removing a Claude Code plugin, with Try again for failed ones. */
export function ClaudeBatchStatus({
  result,
  labelFor,
  busy,
  onRetry,
}: {
  result: ClaudeCodeBatchResult
  labelFor: (accountId: string) => string
  busy?: boolean
  onRetry?: (failedAccounts: string[]) => void
}) {
  const say = useSay()
  const failed = result.results.filter((entry) => !entry.ok)
  if (!failed.length && !result.mirrorError) return null
  return (
    <Card style={{ marginHorizontal: space.l, padding: space.m, gap: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.s }}>
        <T size={font.caption} weight="600" style={{ flex: 1 }}>
          {failed.length
            ? say('{failed} of {total} Claude logins failed', {
                failed: failed.length,
                total: result.results.length,
              })
            : say('Could not update other providers')}
        </T>
        {failed.length && onRetry ? (
          <Button
            size="sm"
            kind="secondary"
            title={say('Try again')}
            disabled={busy}
            onPress={() => onRetry(failed.map((entry) => entry.accountId))}
          />
        ) : null}
      </View>
      {result.results.map((entry) => (
        <View key={entry.accountId} style={{ gap: 2 }}>
          <T size={font.caption} tone={entry.ok ? 'ok' : 'bad'}>
            {labelFor(entry.accountId)} · {entry.ok ? say('Done') : say('Failed')}
          </T>
          {entry.error ? (
            <T size={font.caption} tone="text2">
              {entry.error}
            </T>
          ) : null}
        </View>
      ))}
      {result.mirrorError ? (
        <View style={{ gap: 2 }}>
          <T size={font.caption} tone="bad">
            {say('Other providers')}
          </T>
          <T size={font.caption} tone="text2">
            {result.mirrorError}
          </T>
        </View>
      ) : null}
    </Card>
  )
}
