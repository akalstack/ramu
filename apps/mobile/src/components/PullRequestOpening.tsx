import { View } from 'react-native'
import { forgeUnavailableKey, readErrorKey } from '@ramu/shared/pullRequestAccess'
import type { PullRequestOpening } from '@ramu/shared/pullRequestOpening'
import { FORGE_NAMES } from '@ramu/shared/pullRequests'
import type { ForgeService, TaskPullRequest } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { font, space } from '../theme'
import { LoadingLine } from './LoadingLine'
import { Button, T } from './ui'

/** The title the thread already shows for this pull request, for its page while it is read. */
export const linkedTitle = (linked: TaskPullRequest | null | undefined, url: string): string | undefined =>
  linked?.url === url ? linked.title : linked?.others?.find((other) => other.url === url)?.title

/**
 * A pull request's screen before it can show one: loading under its title, or why there is nothing to show. "Not
 * found" is only what the service itself answered.
 */
export function PullRequestOpeningCard({
  opening,
  title,
  service,
  online,
  connecting,
  onRetry,
}: {
  opening: Exclude<PullRequestOpening, { kind: 'shown' }>
  title: string | undefined
  service: ForgeService
  online: boolean
  /** The host is being connected to, and the page is read once it is there. */
  connecting: boolean
  onRetry: () => Promise<void>
}) {
  const say = useSay()
  if (connecting || opening.kind === 'loading')
    return (
      <View style={{ gap: space.s }}>
        {title ? (
          <T size={font.heading} weight="600" style={{ lineHeight: 24 }}>
            {title}
          </T>
        ) : null}
        <LoadingLine style={{ marginVertical: space.xl }} />
      </View>
    )
  const text =
    opening.kind === 'missing'
      ? say('This pull request was not found with this account.')
      : opening.kind === 'unavailable'
        ? say(forgeUnavailableKey(opening.availability, service))
        : online
          ? say(readErrorKey(opening.failure), { 0: FORGE_NAMES[service] })
          : say('Can’t reach the host. Check that it’s online, then try again.')
  return (
    <View style={{ gap: space.m }}>
      <T weight="600">
        {opening.kind === 'missing' ? say('Pull request not found') : say('This pull request could not be read')}
      </T>
      <T tone="text2">{text}</T>
      <Button kind="secondary" title={say('Try again')} onPress={() => void onRetry()} />
    </View>
  )
}
