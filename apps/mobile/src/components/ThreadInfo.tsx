import { useRouter } from 'expo-router'
import { openChatContext, openInstructions } from '../runtime/openInstructions'
import { threadOriginLabel } from '@ramu/shared/workspace/threadOrigin'
import { loginDecided } from '@ramu/shared/chat/threadSettings'
import { severalLogins } from '@ramu/shared/providers/accountLabel'
import {
  Archive,
  Ellipsis,
  FileDiff,
  Folder,
  GitBranch,
  GitFork,
  GitPullRequest,
  MessageCircle,
  MessageSquareShare,
  Play,
  Receipt,
  Server,
  type LucideIcon,
} from '../icons'
import { View } from 'react-native'
import { openPullRequestLink } from '../runtime/openPullRequest'
import { DetailsActions } from './DetailsActions'
import { showError } from '../runtime/toast'
import { useSay } from '../i18n'
import { CreatePullRequest } from './CreatePullRequest'
import { creationFor } from '@ramu/shared/pullRequestCreation'
import { usePullRequestCreations } from '../runtime/pullRequestCreations'
import { BulkModelSheet } from './BulkModelSheet'
import { NEXT_ACTION_LABELS, nextAction, pullRequestRepo, type NextAction } from '@ramu/shared/chat/threadLifecycle'
import { threadStatus } from '@ramu/shared/chat/threadStatus'
import { offersStopReporting } from '@ramu/shared/workspace/followTargets'
import { detailsName } from '@ramu/shared/chat/threadSummary'
import { projectNamesHost } from '@ramu/shared/workspace/projectPlace'
import { isConversation } from '@ramu/shared/chat/conversations'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useChatCommands } from './ChatActions'
import { useStore } from '../runtime/store'
import { chatHasChanges, chatLifecycle } from '../runtime/threadLifecycle'
import { providerNames, STANDALONE, type Chat } from '../runtime/types'
import { font, space } from '../theme'
import { LifecycleChip } from './LifecycleChip'
import { SheetGroup, SheetOption } from './SheetOptions'
import { IconButton, Sheet, T, type Icon } from './ui'
import { providerMarkIcon } from './Logos'
import { useAccountLabel } from '../runtime/accountNames'
import { LoginBadge, useThreadLoginBadge } from './LoginBadge'
import { useCurrency } from '../runtime/useCurrency'
import { THREAD_COST_KEY, threadCostShown, threadCostWords, type ThreadCost } from '@ramu/shared/usageCost'
import { afterDismissals } from '../runtime/presentation'
import type { WorkKind } from '../app/chat/[id]/work'
import { WorkContentsGroups } from './WorkContentsGroups'
import { ProjectPlaceGroups } from './ProjectPlace'
import { ProjectAsksGroup, SummaryThreadsGroup, ThreadSummaryGroups } from './ThreadSummaryGroups'

/**
 * What the title of a thread opens: where it runs and works, on what, and since when, in one place. The bar under the
 * title keeps only the line that tells threads apart; everything else about the thread is one tap away here.
 */
export function ThreadInfoSheet({
  chat,
  open,
  onClose,
  host,
  project,
  identity,
  branch,
  worktree,
  onOrigin,
  onReview,
  onThread,
  onThreads,
  onList,
  onArtifact,
  onCheckpoint,
  viewOnly,
}: {
  chat: Chat
  open: boolean
  onClose: () => void
  host: { name: string; status: string }
  project?: string
  identity?: string
  branch?: string
  /** The thread works in a worktree of its own rather than the project's checkout. */
  worktree?: boolean
  /** Opens the thread an agent started this one from, when it is on this phone. */
  onOrigin?: () => void
  /** Opens the thread's changes, for **Review changes**. */
  onReview?: () => void
  /** Opens another thread, on this host unless another is named, such as one in the line to deliver. */
  onThread?: (taskId: string, computerId?: string) => void
  /** Opens the Threads list. */
  onThreads: () => void
  /** The sheet closes for a page that lists more of what it shows. */
  onList: () => void
  /** Opens an artifact the thread made. */
  onArtifact?: (id: string) => void
  /** Opens the saved checkpoint, when there is one. */
  onCheckpoint?: () => void
  viewOnly?: boolean
}) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  // A chat (in the app or a chat app's) reads as a chat here, not a thread: its title, its id and no project row.
  const conversation = isConversation(chat)
  const status = threadStatus(chat, false, chat.goal)
  const model = store.catalogs[chat.computerId]
    ?.flatMap((catalog) => catalog.models)
    .find((entry) => entry.provider === chat.provider && entry.id === chat.model)
  const effort = chat.settings?.effort ?? chat.effort
  // A thread that has not started and names no login gets one when it starts: say so, never name the default login.
  const decided = !chat.settings || loginDecided(chat.settings, !!chat.sessionId)
  const config = store.appPreferences[chat.computerId]?.providerBinaries
  const named = useAccountLabel(chat.computerId, 'mention')(chat.provider, chat.settings?.accountId)
  const login = decided ? named : severalLogins(config, chat.provider) ? say('Login chosen when it starts') : null
  const badge = useThreadLoginBadge(chat.computerId, chat.provider, chat.settings?.accountId, decided)
  const when = (at: number) =>
    new Date(at).toLocaleString(store.language === 'id' ? 'id-ID' : undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    })
  const inRepository = !conversation && chat.projectId !== STANDALONE
  const runsOn = !!chat.sessionId || !!chat.settings
  // Each row closes the sheet before it acts, as every other sheet's options do.
  const then = (act?: () => void) =>
    act
      ? () => {
          onClose()
          afterDismissals(act)
        }
      : undefined
  // Back from a page that lists more of what is here comes to this sheet again.
  const toList = (go: () => void) =>
    then(() => {
      onList()
      go()
    })!
  const listPage = (kind: WorkKind) =>
    toList(() => router.push({ pathname: '/chat/[id]/work', params: { id: chat.id, kind } }))
  const commands = useChatCommands(chat)
  const lifecycle = chatLifecycle(chat)
  const next = viewOnly ? null : nextAction(lifecycle, chatHasChanges(chat))
  const [creating, setCreating] = useState(false)
  const [changingModel, setChangingModel] = useState(false)
  const [more, setMore] = useState(false)
  // It opens on the details again, whatever it was closed on.
  useEffect(() => {
    if (open) setMore(false)
  }, [open])
  const createRepo = pullRequestRepo(lifecycle)
  const [creations] = usePullRequestCreations(open && createRepo ? chat.computerId : '')
  // One being created shows in the thread; offering it again would only answer the same.
  const offered = next === 'create-pr' && creationFor(creations, chat.taskId)?.state === 'running' ? null : next
  const cost = useThreadCost(chat, open)
  const currency = useCurrency(store.language === 'id' ? 'id-ID' : 'en-US', chat.computerId)
  const costWords = cost && threadCostShown(store.drafts[THREAD_COST_KEY]) && threadCostWords(cost, currency.local)
  // What lets the thread continue and the goal it works toward read under its state chip.
  const hint = status?.next ? say(status.next) : null
  const goalLine = chat.goal && chat.goal.status !== 'completed' ? say('Goal: {0}', { 0: chat.goal.objective }) : null
  const notes = [hint, goalLine].filter((line): line is string => !!line)
  const NEXT_ICONS: Record<NextAction, LucideIcon> = {
    answer: MessageCircle,
    continue: Play,
    resume: Play,
    'resume-queue': Play,
    review: FileDiff,
    'create-pr': GitPullRequest,
    'open-pr': GitPullRequest,
    archive: Archive,
  }
  const act = (action: NextAction) => {
    if (action === 'review') return onReview?.()
    if (action === 'create-pr') return setCreating(true)
    if (action === 'resume' || action === 'continue') return store.toggleGoal(chat.id)
    if (action === 'resume-queue' && chat.sessionId)
      return void store
        .invoke(chat.computerId, 'agent.resumeQueue', chat.sessionId)
        .then(() => store.refresh(chat.computerId))
        .catch((error: unknown) => showError(error as string, { again: true }))
    if (action === 'open-pr' && lifecycle.delivered?.url)
      return openPullRequestLink(store, router, chat.computerId, lifecycle.delivered.url, say)
    if (action === 'archive') return void commands.toggleArchive()
    // Answer and Reply: the sheet closes onto the thread, where the question or the message box waits; a message
    // resumes a blocked goal.
  }
  const changeModel =
    conversation && !viewOnly && store.isOnline(chat.computerId) ? then(() => setChangingModel(true)) : undefined
  const row = (icon: Icon, value: string, label: string, onPress?: () => void, trailing?: ReactNode, key = label) => (
    <SheetOption key={key} icon={icon} title={value} help={label} onPress={onPress} trailing={trailing} />
  )
  const toThread = onThread && ((thread: Chat) => then(() => onThread(thread.taskId, thread.computerId))!())
  const started = <SummaryThreadsGroup chat={chat} onThread={toThread} onAll={toList(onThreads)} />
  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title={more ? say('More actions') : say(detailsName(conversation))}
        onBack={more ? () => setMore(false) : undefined}
        action={
          more ? undefined : <IconButton icon={Ellipsis} label={say('More actions')} onPress={() => setMore(true)} />
        }
      >
        {more ? (
          <DetailsActions
            chat={chat}
            viewOnly={viewOnly}
            onTerminal={then(() => router.push({ pathname: '/chat/[id]/terminal', params: { id: chat.id } }))!}
            onModel={changeModel}
            onStopReporting={
              !viewOnly && offersStopReporting(chat, lifecycle)
                ? () => {
                    onClose()
                    void store
                      .invoke(chat.computerId, 'threads.stopReporting', chat.taskId)
                      .catch((error: unknown) => showError(error as string, { again: true }))
                  }
                : undefined
            }
          />
        ) : (
          <>
            <View style={{ paddingHorizontal: space.l + 4, paddingTop: space.s, gap: space.xs }}>
              <T weight="600" selectable>
                {chat.title}
              </T>
              <View style={{ flexDirection: 'row' }}>
                {/* The one place with room to name what it waits for in full. */}
                <LifecycleChip chat={chat} lines={2} />
              </View>
              {notes.length ? (
                <T size={font.caption} tone="text2" numberOfLines={4}>
                  {notes.join(' · ')}
                </T>
              ) : null}
            </View>
            {offered ? (
              <SheetGroup>
                <SheetOption
                  key="next"
                  icon={NEXT_ICONS[offered]}
                  title={say(NEXT_ACTION_LABELS[offered])}
                  onPress={then(() => act(offered))}
                />
              </SheetGroup>
            ) : null}
            <ThreadSummaryGroups
              chat={chat}
              project={project}
              branch={branch}
              asks={
                conversation ? <ProjectAsksGroup chat={chat} onThread={toThread} onAll={toList(onThreads)} /> : null
              }
              threads={started}
              place={
                conversation ? (
                  <ProjectPlaceGroups
                    chat={chat}
                    open={open}
                    viewOnly={viewOnly}
                    onContext={
                      viewOnly || chat.contextItems === undefined
                        ? undefined
                        : then(() => openChatContext(router, chat))
                    }
                    leave={(go) => then(go)!()}
                    leaveToList={(go) => toList(go)()}
                  />
                ) : inRepository && (project || branch) ? (
                  <SheetGroup>
                    {project ? row(Folder, identity ? `${project} · ${identity}` : project, say('Repository')) : null}
                    {branch
                      ? row(GitBranch, branch, worktree ? say('Branch, in its own worktree') : say('Branch'))
                      : null}
                  </SheetGroup>
                ) : null
              }
              onReview={then(onReview)}
              onPullRequests={
                viewOnly || !store.isOnline(chat.computerId)
                  ? undefined
                  : toList(() => router.push({ pathname: '/chat/[id]/pull-requests', params: { id: chat.id } }))
              }
              onInstructions={viewOnly ? undefined : then(() => openInstructions(router, chat))}
              onSources={listPage('sources')}
              onAgents={listPage('agents')}
              onCheckpoint={then(onCheckpoint)}
              leave={(go) => then(go)!()}
              host={
                projectNamesHost(store.computers.length, store.isOnline(chat.computerId)) ? (
                  <SheetGroup>{row(Server, `${host.name} · ${host.status}`, say('Host'))}</SheetGroup>
                ) : null
              }
              agent={
                runsOn || costWords ? (
                  <SheetGroup>
                    {/* What it runs on is unknown only before an older host says what it starts on: no row, not the default. */}
                    {!runsOn
                      ? null
                      : row(
                          providerMarkIcon(chat.provider),
                          // The login is named as every inline mention names it: only with several, while account names are shown.
                          [model?.name ?? (chat.model || providerNames[chat.provider]), effort, login]
                            .filter(Boolean)
                            .join(' · '),
                          say('Model'),
                          changeModel,
                          badge ? <LoginBadge badge={badge.badge} name={badge.name} size={18} /> : undefined,
                        )}
                    {costWords
                      ? row(
                          Receipt,
                          say(costWords.line.key, costWords.line.values),
                          `${say('Cost')} · ${say(costWords.hint)}`,
                        )
                      : null}
                  </SheetGroup>
                ) : null
              }
              origin={
                chat.startedFrom || chat.followedBy?.length ? (
                  <SheetGroup>
                    {chat.startedFrom
                      ? row(
                          GitFork,
                          chat.startedFrom.title ?? say('another thread'),
                          chat.startedFrom.host ? threadOriginLabel(chat.startedFrom, say) : say('Started from'),
                          then(onOrigin),
                        )
                      : null}
                    {(chat.followedBy ?? []).map((follower) =>
                      row(
                        MessageSquareShare,
                        follower.title ?? say('another thread'),
                        say('Reports to'),
                        onThread ? then(() => onThread(follower.taskId)) : undefined,
                        undefined,
                        `reports:${follower.taskId}`,
                      ),
                    )}
                  </SheetGroup>
                ) : null
              }
              results={
                <WorkContentsGroups
                  chat={chat}
                  onArtifact={onArtifact && ((id) => then(() => onArtifact(id))!())}
                  leave={(go) => then(go)!()}
                  leaveToList={(go) => toList(go)()}
                />
              }
            />
            <T size={font.caption} tone="text3" style={{ textAlign: 'center', paddingTop: space.l }}>
              {`${say('Created')} · ${when(chat.createdAt)}`}
            </T>
          </>
        )}
      </Sheet>
      {createRepo ? (
        <CreatePullRequest
          computerId={chat.computerId}
          taskId={chat.taskId}
          repoId={createRepo}
          open={creating}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false)
            void store.refresh(chat.computerId, new Set([chat.taskId]))
          }}
        />
      ) : null}
      <BulkModelSheet target={{ kind: 'chat', chat }} open={changingModel} onClose={() => setChangingModel(false)} />
    </>
  )
}

/**
 * What the thread used over its finished turns, read each time the sheet opens so the turns since count. A host that
 * cannot say (an older one) leaves the row out.
 */
function useThreadCost(chat: Chat, open: boolean): ThreadCost | null {
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const [cost, setCost] = useState<ThreadCost | null>(null)
  const online = store.isOnline(chat.computerId)
  useEffect(() => {
    if (!open || !online || !chat.sessionId) return
    let current = true
    runtime.current.invoke(chat.computerId, 'usage.thread', chat.sessionId).then(
      (value) => current && setCost(value),
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [open, online, chat.computerId, chat.sessionId])
  return cost
}
