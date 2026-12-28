import type { ReactNode } from 'react'
import { useRouter } from 'expo-router'
import { isConversation } from '@ramu/shared/chat/conversations'
import { SUMMARY_SHOWN } from '@ramu/shared/chat/threadSummary'
import { taskPullRequestState } from '@ramu/shared/pullRequestState'
import { CalendarClock, GitPullRequest } from '../icons'
import { useSay } from '../i18n'
import { openPullRequestLink } from '../runtime/openPullRequest'
import { nextRunText } from '../runtime/routineModel'
import { useLatestStore, useStoreFields } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { useWorkContents } from '../runtime/useWorkContents'
import { font } from '../theme'
import { PullRequestFoot } from './PullRequestParts'
import { FoldingGroup, SheetOption } from './SheetOptions'
import { T } from './ui'
import { ViewAll } from './ViewAll'

/**
 * What came of a chat and the threads it started, or of one thread, as the desktop's panel lists it beside the
 * conversation: pull requests, artifacts and routines, the first of each here and all of them on a page of their own. A
 * thread's own pull request sits with its changes instead. A part that is empty, or that an older host cannot tell, is
 * left out.
 */
export function WorkContentsGroups({
  chat,
  onArtifact,
  leave,
  leaveToList,
}: {
  chat: Chat
  onArtifact?: (id: string) => void
  /** Closes the sheet, then goes where a row leads. */
  leave: (go: () => void) => void
  /** The same for the page of a whole list, whose Back comes here again. */
  leaveToList: (go: () => void) => void
}) {
  const say = useSay()
  const latest = useLatestStore()
  const router = useRouter()
  const { language } = useStoreFields((store) => ({ language: store.language }))
  const contents = useWorkContents(chat)
  const { list: pullList, hosts: pullHosts, total: pullTotal } = contents.pullRequests
  const pulls = isConversation(chat) ? pullList.view(pullHosts, {}).rows : []
  const pullsShown = pulls.slice(0, SUMMARY_SHOWN)
  // One thread's name on every row would say nothing.
  const severalThreads = new Set(pullsShown.map(({ host, threadId }) => `${host}:${threadId}`)).size > 1
  const { list: artifactList, hosts: artifactHosts, total: artifactTotal } = contents.artifacts
  const artifacts = artifactList.view(artifactHosts, {}).rows
  const { routines } = contents.routines
  const all = (kind: 'pulls' | 'artifacts' | 'routines') => () =>
    leaveToList(() => router.push({ pathname: '/chat/[id]/work', params: { id: chat.id, kind } }))
  return (
    <>
      {pulls.length ? (
        <Group foldKey="info-pulls" title={say('Pull requests')} total={pullTotal} onAll={all('pulls')}>
          {pullsShown.map(({ host, pullRequest, threadId, threadTitle }) => (
            <SheetOption
              key={pullRequest.url}
              icon={GitPullRequest}
              title={`#${pullRequest.number} ${pullRequest.title}`}
              foot={
                <PullRequestFoot
                  state={taskPullRequestState(pullRequest)}
                  {...(severalThreads && !(host === chat.computerId && threadId === chat.taskId)
                    ? { thread: threadTitle }
                    : {})}
                />
              }
              onPress={() => leave(() => openPullRequestLink(latest(), router, host, pullRequest.url, say))}
            />
          ))}
        </Group>
      ) : null}
      {artifacts.length ? (
        <Group foldKey="info-artifacts" title={say('Artifacts')} total={artifactTotal} onAll={all('artifacts')}>
          {artifacts.slice(0, SUMMARY_SHOWN).map((artifact) => (
            <SheetOption
              key={artifact.id}
              leading={<T size={font.body}>{artifact.icon}</T>}
              title={artifact.title}
              onPress={
                // The thread shows its own host's beside it; one made on another host opens on its own page.
                artifact.host !== chat.computerId
                  ? () =>
                      leave(() =>
                        router.push({
                          pathname: '/artifact/[computer]/[id]',
                          params: { computer: artifact.host, id: artifact.id },
                        }),
                      )
                  : onArtifact && (() => onArtifact(artifact.id))
              }
            />
          ))}
        </Group>
      ) : null}
      {routines.length ? (
        <Group foldKey="info-routines" title={say('Routines')} total={routines.length} onAll={all('routines')}>
          {routines.slice(0, SUMMARY_SHOWN).map((routine) => (
            <SheetOption
              key={routine.id}
              icon={CalendarClock}
              title={routine.name}
              help={nextRunText(routine, language)}
              onPress={() =>
                leave(() =>
                  router.push({ pathname: '/routines/[id]', params: { id: routine.id, computer: chat.computerId } }),
                )
              }
            />
          ))}
        </Group>
      ) : null}
    </>
  )
}

/** A part of the sheet: its first few rows, and all of them, with search and filters, behind View all. */
function Group({
  foldKey,
  title,
  total,
  onAll,
  children,
}: {
  foldKey: string
  title: string
  total: number
  onAll: () => void
  children: ReactNode[]
}) {
  return (
    <FoldingGroup foldKey={foldKey} title={title}>
      {children}
      {total > children.length ? <ViewAll key="all" total={String(total)} onPress={onAll} /> : null}
    </FoldingGroup>
  )
}
