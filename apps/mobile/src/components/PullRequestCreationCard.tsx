import { useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { creationWords } from '@ramu/shared/pullRequestCreation'
import type { PullRequestCreation } from '@ramu/shared/types'
import { GitPullRequest } from '../icons'
import { useSay } from '../i18n'
import { plainErrorText } from '../runtime/plainError'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space, useTheme } from '../theme'
import { Spinner } from './Spinner'
import { ClampedText } from './ClampedText'
import { Button, Card, T } from './ui'

/** Where a pull request being created will be, as on the desktop: what the host is doing, or why it could not. */
export function PullRequestCreationCard({
  computerId,
  creation,
  readOnly,
  onRetry,
  onChanged,
}: {
  computerId: string
  creation: PullRequestCreation
  readOnly?: boolean
  /** Opens the dialog again with what was typed. */
  onRetry(): void
  onChanged(): void
}) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const { c } = useTheme()
  const [dismissing, setDismissing] = useState(false)
  const words = creationWords(creation)
  const failed = creation.state === 'failed'
  const reason = failed ? plainErrorText(creation.error ?? '', say) : creation.setupError
  const dismiss = () => {
    setDismissing(true)
    store.invoke(computerId, 'forge.dismissPullRequestCreation', creation.id).then(onChanged, (error: unknown) => {
      setDismissing(false)
      showError(error as string, { again: true })
    })
  }
  return (
    <Card style={{ padding: space.m, gap: space.s }}>
      <View style={{ gap: 2 }} accessibilityLiveRegion="polite">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          {creation.state === 'running' ? <Spinner /> : <GitPullRequest size={14} color={failed ? c.bad : c.ok} />}
          <T weight="600">{say(words.title, words.values)}</T>
        </View>
        {words.note ? (
          <T size={font.caption} tone="text2">
            {say(words.note)}
          </T>
        ) : null}
        {reason ? <ClampedText size={font.caption} tone={failed ? 'bad' : 'text2'} lines={8} text={reason} /> : null}
      </View>
      {failed && !readOnly ? (
        <View style={{ flexDirection: 'row', gap: space.s }}>
          <Button size="sm" kind="secondary" title={say('Try again')} style={{ flex: 1 }} onPress={onRetry} />
          <Button size="sm" kind="ghost" title={say('Dismiss')} disabled={dismissing} onPress={dismiss} />
        </View>
      ) : null}
      {creation.url ? (
        <Button
          size="sm"
          kind="secondary"
          icon={GitPullRequest}
          title={say('Open pull request')}
          onPress={() =>
            router.push({
              pathname: '/chat/[id]/pull-request',
              params: {
                id: store.resolveChat(computerId, creation.taskId),
                repoId: creation.repoId,
                url: creation.url!,
              },
            })
          }
        />
      ) : null}
    </Card>
  )
}
