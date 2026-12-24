import { useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { GitPullRequest } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import { CreatePullRequest } from './CreatePullRequest'
import { creationFor } from '@ramu/shared/pullRequestCreation'
import { usePullRequestCreations } from '../runtime/pullRequestCreations'
import { PullRequestCreationCard } from './PullRequestCreationCard'
import { Button, Card, T } from './ui'

/**
 * The end of a thread's conversation, as on the desktop: its committed work has no pull request yet, and one tap
 * drafts it. While one is being created, or has failed, this is where that shows.
 */
export function PullRequestReady({
  chat,
  repoId,
  linked,
  viewOnly,
}: {
  chat: Chat
  /** The repository ready for one, or null. */
  repoId: string | null
  /** The thread already offers the way to its pull request. */
  linked: boolean
  viewOnly: boolean
}) {
  const say = useSay()
  const store = useStore()
  const { c } = useTheme()
  const [creating, setCreating] = useState(false)
  const [creations, reload] = usePullRequestCreations(chat.computerId)
  const asked = creationFor(creations, chat.taskId)
  const creation =
    asked && (asked.state !== 'done' || (!linked && !chat.pending && chat.lastActiveAt <= asked.startedAt))
      ? asked
      : null
  const target = creation?.repoId ?? repoId
  if (!target) return null
  const commits = chat.lifecycle?.ahead?.commits ?? 0
  const summary = [
    say(commits === 1 ? '{0} commit' : '{0} commits', { 0: commits }),
    chat.lifecycle?.verified ? say('Checks passed') : null,
  ].filter(Boolean)
  return (
    <View style={{ marginHorizontal: space.l }}>
      {creation ? (
        <PullRequestCreationCard
          computerId={chat.computerId}
          creation={creation}
          readOnly={viewOnly}
          onRetry={() => setCreating(true)}
          onChanged={reload}
        />
      ) : (
        <Card style={{ padding: space.m, gap: space.s }}>
          <View style={{ gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
              <GitPullRequest size={14} color={c.text2} />
              <T weight="600">{say('Ready for a pull request')}</T>
            </View>
            <T size={font.caption} tone="text2">
              {summary.join(' · ')}
            </T>
          </View>
          <Button
            kind="secondary"
            icon={GitPullRequest}
            title={say('Create pull request')}
            onPress={() => setCreating(true)}
          />
        </Card>
      )}
      <CreatePullRequest
        computerId={chat.computerId}
        taskId={chat.taskId}
        repoId={target}
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={() => {
          setCreating(false)
          reload()
          void store.refresh(chat.computerId, new Set([chat.taskId]))
        }}
      />
    </View>
  )
}

/** The same place once the pull request exists: the phone's header has no room for the way to it. */
export function PullRequestOpen({ chat }: { chat: Chat }) {
  const say = useSay()
  const router = useRouter()
  const pr = chat.pullRequest
  if (!pr) return null
  return (
    <Button
      kind="secondary"
      icon={GitPullRequest}
      title={`${say('Open PR')} #${pr.number}`}
      style={{ marginHorizontal: space.l }}
      onPress={() =>
        router.push({ pathname: '/chat/[id]/pull-request', params: { id: chat.id, repoId: pr.repoId, url: pr.url } })
      }
    />
  )
}
