import { LoadingLine } from '../../../components/LoadingLine'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import type { TaskPullRequest } from '@ramu/shared/types'
import { useChat, useStore } from '../../../runtime/store'
import { useSay } from '../../../i18n'
import { font, space } from '../../../theme'
import { ActionError, Header, PageScrollView, Screen } from '../../../components/Screen'
import { ReadableColumn } from '../../../components/ReadableColumn'
import { taskPullRequestState } from '@ramu/shared/pullRequestState'
import { PullRequestGlyph, StateBadge } from '../../../components/PullRequestParts'
import { Button, Card, Divider, IconButton, Row, T, TextField, iconRowDivider } from '../../../components/ui'
import { X } from '../../../icons'
import { useHostChanges } from '../../../runtime/useHostChanges'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * The pull requests a thread works on, as on the desktop: linked on their own from its branch, by the agent or here.
 * Linking takes a link or a number from any of the thread's repositories; removing keeps the branch from linking it back.
 */
export default function ThreadPullRequests() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const chat = useChat(id)
  const store = useStore()
  const router = useRouter()
  const say = useSay()
  const [linked, setLinked] = useState<TaskPullRequest[] | null>(null)
  const [reference, setReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const computerId = chat?.computerId
  const taskId = chat?.taskId
  const writable =
    !!computerId &&
    store.isOnline(computerId) &&
    store.computers.find((host) => host.id === computerId)?.access !== 'viewer'
  useEffect(() => {
    if (!computerId || !taskId) return
    void store.invoke(computerId, 'forge.threadPullRequests', taskId).then(setLinked, (cause: unknown) => {
      setLinked([])
      setError(message(cause))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per thread
  }, [computerId, taskId])
  // An agent links or opens a pull request while this page is up.
  useHostChanges(computerId, ['workspace:changed', 'forge:changed'], () => {
    if (computerId && taskId)
      void store.invoke(computerId, 'forge.threadPullRequests', taskId).then(setLinked, () => {})
  })
  const run = async (work: () => Promise<TaskPullRequest[]>) => {
    setBusy(true)
    setError(null)
    try {
      setLinked(await work())
      if (computerId) void store.refresh(computerId).catch(() => {})
      return true
    } catch (cause) {
      setError(message(cause))
      return false
    } finally {
      setBusy(false)
    }
  }
  const link = async () => {
    const wanted = reference.trim()
    if (!wanted || !computerId || !taskId) return
    if (await run(() => store.invoke(computerId, 'forge.attachPullRequest', taskId, wanted))) setReference('')
  }
  return (
    <Screen>
      <Header title={say('Pull requests')} subtitle={chat?.title} />
      <PageScrollView keyboardShouldPersistTaps="handled">
        <ReadableColumn style={{ paddingHorizontal: space.l, gap: space.m, paddingBottom: space.xl }}>
          <T size={font.caption} tone="text2">
            {say('What “{0}” works on. Its row, Needs you and the pull request pages show them as this thread’s.', {
              0: chat?.title ?? '',
            })}
          </T>
          {linked === null ? (
            <LoadingLine />
          ) : linked.length ? (
            <Card>
              {[...linked].reverse().map((pr, index) => (
                <View key={pr.url}>
                  {index ? <Divider {...iconRowDivider(16, space.l, space.s)} /> : null}
                  <Row
                    accessibilityLabel={`#${pr.number} ${pr.title}`}
                    onPress={() =>
                      router.push({
                        pathname: '/chat/[id]/pull-request',
                        params: { id: id!, repoId: pr.repoId, url: pr.url },
                      })
                    }
                    style={{ gap: space.s, alignItems: 'center' }}
                  >
                    <PullRequestGlyph pr={pr} state={taskPullRequestState(pr)} size={16} />
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <T numberOfLines={2}>
                        #{pr.number} {pr.title}
                      </T>
                      <StateBadge state={taskPullRequestState(pr)} />
                    </View>
                    {writable ? (
                      <IconButton
                        icon={X}
                        label={say('Remove #{0} from this thread', { 0: String(pr.number) })}
                        disabled={busy}
                        onPress={() =>
                          void run(() => store.invoke(computerId!, 'forge.detachPullRequest', taskId!, pr.url))
                        }
                      />
                    ) : null}
                  </Row>
                </View>
              ))}
            </Card>
          ) : (
            <T tone="text2">{say('No pull requests are linked to this thread yet.')}</T>
          )}
          {writable ? (
            <View style={{ gap: space.s }}>
              <TextField
                value={reference}
                onChangeText={setReference}
                placeholder={say('Pull request link or number')}
              />
              <Button
                title={busy ? say('Linking…') : say('Link')}
                disabled={busy || !reference.trim()}
                onPress={() => void link()}
              />
            </View>
          ) : null}
          {error ? <ActionError size={font.caption}>{error}</ActionError> : null}
        </ReadableColumn>
      </PageScrollView>
    </Screen>
  )
}
