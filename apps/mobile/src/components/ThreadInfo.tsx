import {
  Archive,
  ArrowRight,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  FileDiff,
  Folder,
  GitBranch,
  GitFork,
  GitMerge,
  GitPullRequest,
  IdCard,
  MessageCircle,
  MessageSquareOff,
  MessageSquareShare,
  Play,
  Receipt,
  Server,
  type LucideIcon,
} from '../icons'
import { Linking, View } from 'react-native'
import { copyText } from '../runtime/feedback'
import { showError } from '../runtime/toast'
import { useSay } from '../i18n'
import {
  DELIVERY_STEP_LABELS,
  NEXT_ACTION_LABELS,
  lifecycleChip,
  nextAction,
  type NextAction,
} from '@ramu/shared/chat/threadLifecycle'
import { ordinal } from '@ramu/shared/i18n'
import { FINISH_LINE_LABEL } from '@ramu/shared/ship'
import { threadStatus } from '@ramu/shared/chat/threadStatus'
import { reportsBackTo } from '@ramu/shared/workspace/followTargets'
import { isConversation } from '@ramu/shared/chat/conversations'
import { STARTED_WAIT_LABELS, startedCounts, startedWait } from '@ramu/shared/chat/startedThreads'
import type { ShipProjectStatus } from '@ramu/shared/types/ship'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useChatCommands } from './ChatActions'
import { useStore } from '../runtime/store'
import { chatHasChanges, chatJourney, chatLifecycle } from '../runtime/threadJourney'
import { providerNames, STANDALONE, type Chat } from '../runtime/types'
import { control, font, space, useTheme } from '../theme'
import { LifecycleChip, LIFECYCLE_TONE } from './LifecycleChip'
import { SheetGroup, SheetOption } from './SheetOptions'
import { ThreadJourneySteps } from './ThreadJourney'
import { Sheet, T, type Icon } from './ui'
import { providerMarkIcon } from './Logos'
import { useAccountLabel } from '../runtime/accountNames'
import { StartedSplit, useStartedThreads } from './StartedCounts'
import { useCurrency } from '../runtime/useCurrency'
import { THREAD_COST_KEY, threadCostShown, threadCostWords, type ThreadCost } from '@ramu/shared/usageCost'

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
  const status = threadStatus(chat, false, chat.goal && { ...chat.goal, verifying: !!chat.goal.claim })
  const model = store.catalogs[chat.computerId]
    ?.flatMap((catalog) => catalog.models)
    .find((entry) => entry.provider === chat.provider && entry.id === chat.model)
  const effort = chat.settings?.effort ?? chat.effort
  const login = useAccountLabel(chat.computerId, 'mention')(chat.provider, chat.settings?.accountId)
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
          setTimeout(act, 300)
        }
      : undefined
  const commands = useChatCommands(chat)
  const reportsTo = reportsBackTo(chat)
  const lifecycle = chatLifecycle(chat)
  const next = viewOnly ? null : nextAction(lifecycle, chatHasChanges(chat))
  const ship = useProjectShip(chat, open)
  const cost = useThreadCost(chat, open)
  const currency = useCurrency(store.language === 'id' ? 'id-ID' : 'en-US', chat.computerId)
  const costWords = cost && threadCostShown(store.drafts[THREAD_COST_KEY]) && threadCostWords(cost, currency.local)
  const journey = chatJourney(chat, ship)
  const chipTone = LIFECYCLE_TONE[lifecycleChip(lifecycle).tone]
  // What lets the thread continue and the goal it works toward read under the step it stands on, not as loose lines.
  const hint = status?.next ? say(status.next) : null
  const goalLine = chat.goal && chat.goal.status !== 'completed' ? say('Goal: {0}', { 0: chat.goal.objective }) : null
  const notes = [hint, goalLine].filter((line): line is string => !!line)
  const NEXT_ICONS: Record<NextAction, LucideIcon> = {
    answer: MessageCircle,
    reply: MessageCircle,
    continue: Play,
    resume: Play,
    review: FileDiff,
    deliver: GitMerge,
    'open-pr': GitPullRequest,
    archive: Archive,
  }
  const act = (action: NextAction) => {
    if (action === 'review') return onReview?.()
    if (action === 'resume' || action === 'continue') return store.toggleGoal(chat.id)
    if (action === 'open-pr' && lifecycle.delivered?.url) return void Linking.openURL(lifecycle.delivered.url)
    if (action === 'archive') return void commands.toggleArchive()
    if (action === 'deliver')
      void store
        .invoke(chat.computerId, 'threads.deliver', chat.taskId)
        .catch((error: unknown) => showError(error as string, { again: true }))
    // Answer and Reply: the sheet closes onto the thread, where the question or the message box waits; a message
    // resumes a blocked goal.
  }
  const line = chat.delivery
    ? store.chats
        .filter((other) => other.computerId === chat.computerId && other.projectId === chat.projectId && other.delivery)
        .sort((a, b) => a.delivery!.position - b.delivery!.position)
    : []
  const stepOf = (other: typeof chat) =>
    other.delivery!.state === 'landing' && other.delivery!.step
      ? say(DELIVERY_STEP_LABELS[other.delivery!.step])
      : say('In line to deliver · {2}', { 2: ordinal(other.delivery!.position) })
  const row = (icon: Icon, value: string, label: string, onPress?: () => void) => (
    <SheetOption key={label} icon={icon} title={value} help={label} onPress={onPress} />
  )
  const started = (
    <StartedThreadsGroup chat={chat} onThread={onThread && ((taskId) => then(() => onThread(taskId))!())} />
  )
  return (
    <Sheet open={open} onClose={onClose} title={conversation ? say('Chat details') : say('Thread details')}>
      <View style={{ paddingHorizontal: space.l + 4, paddingTop: space.s, gap: space.xs }}>
        <T weight="600" selectable>
          {chat.title}
        </T>
        <View style={{ flexDirection: 'row' }}>
          <LifecycleChip chat={chat} />
        </View>
        {/* Without a path to show, what lets it continue and its goal stay under the chip. */}
        {!journey && notes.length ? (
          <T size={font.caption} tone="text2" numberOfLines={4}>
            {notes.join(' · ')}
          </T>
        ) : null}
      </View>
      {focus === 'threads' ? started : null}
      {journey ? (
        <SheetGroup
          title={ship ? say(FINISH_LINE_LABEL[ship.finishLine]) : say('Path to done')}
          footer={journey.rule ? say(journey.rule.label, journey.rule.values) : undefined}
        >
          <ThreadJourneySteps journey={journey} tone={chipTone} extra={notes} />
        </SheetGroup>
      ) : null}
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
      {line.length ? (
        <SheetGroup title={say('Line to deliver')}>
          {line.map((other) => (
            <SheetOption
              key={other.id}
              icon={other.id === chat.id ? GitMerge : ArrowRight}
              title={`${other.delivery!.position}. ${other.title}`}
              help={stepOf(other)}
              onPress={other.id === chat.id || !onThread ? undefined : then(() => onThread(other.taskId))}
            />
          ))}
        </SheetGroup>
      ) : null}
      {chat.deliveryReturn?.owner && !chat.delivery && onThread ? (
        <SheetGroup>
          <SheetOption
            key="owner"
            icon={GitFork}
            title={say('Open thread')}
            help={chat.deliveryReturn.owner.title}
            onPress={then(() => onThread(chat.deliveryReturn!.owner!.taskId))}
          />
        </SheetGroup>
      ) : null}
      {focus === 'threads' ? null : started}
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
        {row(
          providerMarkIcon(chat.provider),
          // The login is named as every inline mention names it: only with several, while account names are shown.
          [model?.name ?? (chat.model || providerNames[chat.provider]), effort, login].filter(Boolean).join(' · '),
          say('Model'),
        )}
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
  )
}

/** The project's finish line and whether it delivers by itself, read once the sheet opens; null until the host says. */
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
    const wait = startedWait(other, other.goal ? { ...other.goal, verifying: !!other.goal.claim } : other.goalState)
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
    <SheetGroup title={say('Threads')} right={<StartedSplit counts={counts} />}>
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
    </SheetGroup>
  )
}

function useProjectShip(chat: Chat, open: boolean): ShipProjectStatus | null {
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const [ship, setShip] = useState<ShipProjectStatus | null>(null)
  const online = store.isOnline(chat.computerId)
  const standalone = chat.projectId === STANDALONE
  useEffect(() => {
    if (!open || !online || standalone) return
    let current = true
    // A host that cannot say (an older one, or a viewer it refuses) leaves the path on the lifecycle's own steps.
    runtime.current.invoke(chat.computerId, 'ship.project', chat.projectId).then(
      (value) => current && setShip(value),
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [open, online, standalone, chat.computerId, chat.projectId])
  return standalone ? null : ship
}
