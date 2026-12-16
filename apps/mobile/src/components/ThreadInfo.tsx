import { loginDecided } from '@ramu/shared/chat/threadSettings'
import { severalLogins } from '@ramu/shared/providers/accountLabel'
import {
  Archive,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  FileDiff,
  Folder,
  GitBranch,
  GitFork,
  Plug,
  Sparkles,
  GitPullRequest,
  IdCard,
  MessageCircle,
  MessageSquareOff,
  MessageSquareShare,
  Play,
  Receipt,
  Server,
  SlidersHorizontal,
  type LucideIcon,
} from '../icons'
import { Linking, View } from 'react-native'
import { copyText } from '../runtime/feedback'
import { showError } from '../runtime/toast'
import { useSay } from '../i18n'
import { CreatePullRequest } from './CreatePullRequest'
import { BulkModelSheet } from './BulkModelSheet'
import { NEXT_ACTION_LABELS, nextAction, pullRequestRepo, type NextAction } from '@ramu/shared/chat/threadLifecycle'
import { threadStatus } from '@ramu/shared/chat/threadStatus'
import { reportsBackTo } from '@ramu/shared/workspace/followTargets'
import { isConversation } from '@ramu/shared/chat/conversations'
import { STARTED_WAIT_LABELS, startedCounts, startedWait } from '@ramu/shared/chat/startedThreads'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useChatCommands } from './ChatActions'
import { useStore } from '../runtime/store'
import { chatHasChanges, chatLifecycle } from '../runtime/threadLifecycle'
import { providerNames, STANDALONE, type Chat } from '../runtime/types'
import { control, font, space, useTheme } from '../theme'
import { LifecycleChip } from './LifecycleChip'
import { FoldingGroup, SheetGroup, SheetOption } from './SheetOptions'
import { pullRequestStage } from '@ramu/shared/chat/threadSummary'
import type { ThreadSources } from '@ramu/shared/chat/threadSources'
import { useThreadChanges } from '../runtime/threadChanges'
import { Sheet, T, type Icon } from './ui'
import { providerMarkIcon } from './Logos'
import { useAccountLabel } from '../runtime/accountNames'
import { LoginBadge, useThreadLoginBadge } from './LoginBadge'
import { StartedSplit, useStartedThreads } from './StartedCounts'
import { useCurrency } from '../runtime/useCurrency'
import { THREAD_COST_KEY, threadCostShown, threadCostWords, type ThreadCost } from '@ramu/shared/usageCost'
import { afterDismissals } from '../runtime/presentation'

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
  viewOnly,
  focus,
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
  /** Opens another thread on this host, such as one in the line to deliver. */
  onThread?: (taskId: string) => void
  viewOnly?: boolean
  /** Opened from the header's thread count: the threads it started come first. */
  focus?: 'threads'
}) {
  const say = useSay()
  const store = useStore()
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
  // Each row closes the sheet before it acts, as every other sheet's options do.
  const then = (act?: () => void) =>
    act
      ? () => {
          onClose()
          afterDismissals(act)
        }
      : undefined
  const commands = useChatCommands(chat)
  const reportsTo = reportsBackTo(chat)
  const lifecycle = chatLifecycle(chat)
  const next = viewOnly ? null : nextAction(lifecycle, chatHasChanges(chat))
  const [creating, setCreating] = useState(false)
  const [changingModel, setChangingModel] = useState(false)
  const createRepo = pullRequestRepo(lifecycle)
  const cost = useThreadCost(chat, open)
  const currency = useCurrency(store.language === 'id' ? 'id-ID' : 'en-US', chat.computerId)
  const costWords = cost && threadCostShown(store.drafts[THREAD_COST_KEY]) && threadCostWords(cost, currency.local)
  // What lets the thread continue and the goal it works toward read under its state chip.
  const hint = status?.next ? say(status.next) : null
  const goalLine = chat.goal && chat.goal.status !== 'completed' ? say('Goal: {0}', { 0: chat.goal.objective }) : null
  const notes = [hint, goalLine].filter((line): line is string => !!line)
  const NEXT_ICONS: Record<NextAction, LucideIcon> = {
    answer: MessageCircle,
    reply: MessageCircle,
    continue: Play,
    resume: Play,
    review: FileDiff,
    'create-pr': GitPullRequest,
    'open-pr': GitPullRequest,
    archive: Archive,
  }
  const act = (action: NextAction) => {
    if (action === 'review') return onReview?.()
    if (action === 'create-pr') return setCreating(true)
    if (action === 'resume' || action === 'continue') return store.toggleGoal(chat.id)
    if (action === 'open-pr' && lifecycle.delivered?.url) return void Linking.openURL(lifecycle.delivered.url)
    if (action === 'archive') return void commands.toggleArchive()
    // Answer and Reply: the sheet closes onto the thread, where the question or the message box waits; a message
    // resumes a blocked goal.
  }
  const row = (icon: Icon, value: string, label: string, onPress?: () => void, trailing?: ReactNode) => (
    <SheetOption key={label} icon={icon} title={value} help={label} onPress={onPress} trailing={trailing} />
  )
  const summary = <ThreadSummaryGroups chat={chat} project={project} branch={branch} onReview={then(onReview)} />
  const started = (
    <StartedThreadsGroup chat={chat} onThread={onThread && ((taskId) => then(() => onThread(taskId))!())} />
  )
  return (
    <>
      <Sheet open={open} onClose={onClose} title={conversation ? say('Chat details') : say('Thread details')}>
        <View style={{ paddingHorizontal: space.l + 4, paddingTop: space.s, gap: space.xs }}>
          <T weight="600" selectable>
            {chat.title}
          </T>
          <View style={{ flexDirection: 'row' }}>
            <LifecycleChip chat={chat} />
          </View>
          {notes.length ? (
            <T size={font.caption} tone="text2" numberOfLines={4}>
              {notes.join(' · ')}
            </T>
          ) : null}
        </View>
        {focus === 'threads' ? started : null}
        {next ? (
          <SheetGroup>
            <SheetOption
              key="next"
              icon={NEXT_ICONS[next]}
              title={say(NEXT_ACTION_LABELS[next])}
              onPress={then(() => act(next))}
            />
          </SheetGroup>
        ) : null}
        {focus === 'threads' ? null : started}
        {summary}
        <SheetGroup>
          {row(Server, `${host.name} · ${host.status}`, say('Host'))}
          {conversation
            ? null
            : chat.projectId !== STANDALONE && project
              ? row(Folder, identity ? `${project} · ${identity}` : project, say('Project'))
              : row(Folder, say('Standalone'), say('Project'))}
          {chat.projectId !== STANDALONE && branch
            ? row(GitBranch, branch, worktree ? say('Branch, in its own worktree') : say('Branch'))
            : null}
          {/* What it runs on is unknown only before an older host says what it starts on: no row, not the default. */}
          {!chat.sessionId && !chat.settings
            ? null
            : row(
                providerMarkIcon(chat.provider),
                // The login is named as every inline mention names it: only with several, while account names are shown.
                [model?.name ?? (chat.model || providerNames[chat.provider]), effort, login]
                  .filter(Boolean)
                  .join(' · '),
                say('Model'),
                undefined,
                badge ? <LoginBadge badge={badge.badge} name={badge.name} size={18} /> : undefined,
              )}
          {conversation && !viewOnly && store.isOnline(chat.computerId) ? (
            <SheetOption
              key="change-model"
              icon={SlidersHorizontal}
              title={say('Change model for this chat and its threads…')}
              onPress={then(() => setChangingModel(true))}
            />
          ) : null}
          {costWords
            ? row(Receipt, say(costWords.line.key, costWords.line.values), `${say('Cost')} · ${say(costWords.hint)}`)
            : null}
        </SheetGroup>
        <SheetGroup>
          {chat.startedFrom
            ? row(
                GitFork,
                chat.startedFrom.title ?? say('another thread'),
                chat.startedFrom.host
                  ? say('Started by an agent on {0}', { 0: chat.startedFrom.host })
                  : say('Started from'),
                then(onOrigin),
              )
            : null}
          {(chat.followedBy ?? []).map((follower) =>
            row(
              MessageSquareShare,
              follower.title ?? say('another thread'),
              say('Reports to'),
              onThread ? then(() => onThread(follower.taskId)) : undefined,
            ),
          )}
          {row(CalendarClock, when(chat.createdAt), say('Created'))}
          {row(IdCard, chat.taskId, conversation ? say('Chat ID') : say('Thread ID'), () => void copyText(chat.taskId))}
        </SheetGroup>
        {/* Where its reports go is read here, so taking it over as the person's own sits beside it. */}
        {reportsTo.length && !viewOnly ? (
          <SheetGroup>
            <SheetOption
              key="stop-reporting"
              icon={MessageSquareOff}
              title={say('Stop reporting back')}
              help={say('Reports to {0}', {
                0: reportsTo.map((entry) => entry.title ?? say('another thread')).join(', '),
              })}
              onPress={() => {
                onClose()
                void store
                  .invoke(chat.computerId, 'threads.stopReporting', chat.taskId)
                  .catch((error: unknown) => showError(error as string, { again: true }))
              }}
            />
          </SheetGroup>
        ) : null}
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

/**
 * The threads this one started on its host that are not archived, each with its project and the same chip its own
 * screen shows, opening it on tap: at work first, then asking you, waiting their turn or stopped; those done fold under
 * Done (n). Read from the thread list the phone already keeps live, so rows update in place as each thread moves on.
 */
function StartedThreadsGroup({ chat, onThread }: { chat: Chat; onThread?: (taskId: string) => void }) {
  const say = useSay()
  const store = useStore()
  const { c } = useTheme()
  const [showDone, setShowDone] = useState(false)
  const { open, done } = useStartedThreads(chat)
  const counts = useMemo(() => startedCounts(open), [open])
  if (!open.length && !done.length) return null
  const projectOf = (other: Chat) =>
    other.projectId === STANDALONE
      ? undefined
      : store.projects.find((entry) => entry.computerId === other.computerId && entry.id === other.projectId)?.name
  // A thread that is not at work says what it waits for: a free slot, another thread, its turn to land, or you.
  const waitOf = (other: Chat, group: string) => {
    if (group !== 'waiting' && group !== 'needs-you') return undefined
    const wait = startedWait(other, other.goal ?? other.goalState)
    return wait ? say(STARTED_WAIT_LABELS[wait]) : undefined
  }
  const threadRow = (other: Chat, group = 'done') => (
    <SheetOption
      key={other.id}
      icon={GitFork}
      title={other.title}
      help={[waitOf(other, group), projectOf(other)].filter(Boolean).join(' · ') || undefined}
      trailing={<LifecycleChip chat={other} />}
      onPress={onThread ? () => onThread(other.taskId) : undefined}
    />
  )
  return (
    <FoldingGroup foldKey="info-threads" title={say('Threads')} right={<StartedSplit counts={counts} />}>
      {open.map((entry) => threadRow(entry.task, entry.group))}
      {done.length ? (
        <SheetOption
          key="done"
          icon={CircleCheck}
          title={say('Done ({0})', { 0: done.length })}
          trailing={
            showDone ? (
              <ChevronDown size={control.icon.default} color={c.text2} />
            ) : (
              <ChevronRight size={control.icon.default} color={c.text2} />
            )
          }
          onPress={() => setShowDone((shown) => !shown)}
        />
      ) : null}
      {showDone ? done.map((task) => threadRow(task)) : null}
    </FoldingGroup>
  )
}

/**
 * What the thread did, as the desktop's summary shows it: the lines it changed with its branch, its pull request and
 * what it drew on (connectors and skills). There is no side panel on a phone, so it sits in the details sheet, each part
 * folding like a Source Control section. A host from before sources leaves that part out.
 */
function ThreadSummaryGroups({
  chat,
  project,
  branch,
  onReview,
}: {
  chat: Chat
  project?: string
  branch?: string
  onReview?: () => void
}) {
  const say = useSay()
  const store = useStore()
  const changes = useThreadChanges(store.invoke, store.isOnline(chat.computerId), chat)
  const sources = useThreadSources(chat)
  const pr = chat.pullRequest
  const place = [project, branch].filter(Boolean).join(' · ')
  const lines = changes && (changes.added > 0 || changes.removed > 0)
  const used = sources ? sources.connectors.length + sources.skills.length : 0
  return (
    <>
      {changes || pr ? (
        <FoldingGroup foldKey="info-changes" title={say('Changes')}>
          {changes ? (
            <SheetOption
              key="changes"
              icon={GitBranch}
              title={place || say('No repository')}
              onPress={onReview}
              trailing={
                lines ? (
                  <T
                    size={font.caption}
                    style={{ fontVariant: ['tabular-nums'] }}
                    accessibilityLabel={say('{0} lines added, {1} lines removed', {
                      '0': changes.added,
                      '1': changes.removed,
                    })}
                  >
                    <T size={font.caption} tone="ok">{`+${changes.added}`}</T>
                    <T size={font.caption} tone="bad">{` −${changes.removed}`}</T>
                  </T>
                ) : (
                  <T size={font.caption} tone="text2">
                    {say('No changes')}
                  </T>
                )
              }
            />
          ) : null}
          {pr ? (
            <SheetOption
              key="pull-request"
              icon={GitPullRequest}
              title={`#${pr.number} ${pr.title}`}
              trailing={
                <T size={font.caption} tone="text2">
                  {say(pullRequestStage(pr))}
                </T>
              }
              onPress={() => void Linking.openURL(pr.url)}
            />
          ) : null}
        </FoldingGroup>
      ) : null}
      {sources ? (
        <FoldingGroup foldKey="info-sources" title={say('Sources')}>
          {used === 0 ? (
            <SheetOption key="none" title={say('No connectors or skills used yet')} />
          ) : (
            [
              ...sources.connectors.map((name) => (
                <SheetOption key={`connector:${name}`} icon={Plug} title={name} help={say('Connector')} />
              )),
              ...sources.skills.map((name) => (
                <SheetOption key={`skill:${name}`} icon={Sparkles} title={name} help={say('Skill')} />
              )),
            ]
          )}
        </FoldingGroup>
      ) : null}
    </>
  )
}

/** The connectors and skills a thread's agents used, read when the sheet opens; null until read and on an older host. */
function useThreadSources(chat: Chat): ThreadSources | null {
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const [sources, setSources] = useState<ThreadSources | null>(null)
  const online = store.isOnline(chat.computerId)
  useEffect(() => {
    if (!online) return
    let current = true
    runtime.current.invoke(chat.computerId, 'agent.sources', chat.taskId).then(
      (value) => current && setSources(value),
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [online, chat.computerId, chat.taskId])
  return sources
}
