import { useState, type FormEvent, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { pullRequestRowDetail } from '@ramu/shared/pullRequests'
import { holdStatus, roomAction } from '@ramu/shared/chat/threadStatus'
import type { AgentSettings, StartedThread, ThreadInputRequest } from '@ramu/shared/types'
import {
  CHECKS_SHOWN,
  WORK_CHECK_LABELS,
  WORK_GOAL_LABELS,
  WORK_DEPLOY_LABELS,
  cardGlyph,
  cardProgress,
  checkSummary,
  claimLine,
  type WorkCard,
  type WorkCardOwner,
  type WorkCheckVerdict,
} from '@ramu/shared/workCards'
import { isRamuChat } from '@ramu/shared/workThreads'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import {
  ChevronDown,
  ChevronRight,
  CircleCheck,
  FileDiff,
  MoreHorizontal,
  Play,
  Rocket,
  Square,
  SquareTerminal,
  Target,
} from '@/icons'
import { StatusGlyph } from '@/components/status-glyph'
import { cn } from 'cn'
import { AgentControls } from '../chat/AgentControls'
import { notifyError } from '../chat/Notifications'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { t, useLanguage } from '../i18n'
import { invoke as openOnThisComputer } from '../ipc'
import { errorText } from '../lib/errors'
import { Menu, timeAgo } from '../Menu'
import { PendingApprovals } from '../needs-you/PendingInput'
import { StartedThreadsActions, ThreadsStartedCard } from '../views/agent/components/StartedThreads'
import { useComputers } from '../workspace/computers'
import { HostContent } from '../workspace/HostContent'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace, useWorkspaceTask } from '../workspace/workspace'

export const CHECK_TONE: Record<WorkCheckVerdict, string> = {
  passed: 'text-ok',
  failed: 'text-bad',
  running: 'text-muted-foreground',
  stale: 'text-need',
  masked: 'text-muted-foreground',
  'no-tests': 'text-need',
}

const ownerLabel = (owner: WorkCardOwner) =>
  owner.kind === 'routine'
    ? owner.name || t('A routine')
    : owner.kind === 'channel'
      ? owner.name
      : owner.kind === 'ramu'
        ? 'Ramu'
        : t('You')

/** Threads an agent started: cards in Ramu's chat, which reads them from host state, and a quiet list elsewhere. */
export function StartedThreadsEvent({ threads, taskId }: { threads: StartedThread[]; taskId?: string }) {
  const ws = useWorkspace()
  const task = taskId ? ws.task(taskId) : undefined
  if (!task || !isRamuChat(task)) return <ThreadsStartedCard threads={threads} />
  // A card lives in the chat its thread works in: one moved into another topic leaves a line saying where it went.
  const here = task.topic?.id ?? null
  const moved = (thread: StartedThread) => {
    const topic = thread.host ? undefined : ws.task(thread.taskId)?.topic
    return topic && topic.id !== here ? topic : undefined
  }
  const shown = threads.filter((thread) => !moved(thread))
  return (
    <>
      {threads.map((thread) => {
        const topic = moved(thread)
        return topic ? <MovedCard key={thread.taskId} title={thread.title} topic={topic.title} /> : null
      })}
      {shown.length > 0 && (
        <>
          <div className="flex min-h-7 items-center gap-2 text-caption text-muted-foreground">
            <span className="min-w-0 flex-1 truncate">
              {shown.length === 1 ? t('Started a thread') : t('Started {0} threads', { '0': shown.length })}
            </span>
            <StartedThreadsActions threads={shown} />
          </div>
          <WorkCards threads={shown} />
        </>
      )}
    </>
  )
}

/** Where a card went when its thread moved into a topic. */
function MovedCard({ title, topic }: { title: string; topic: string }) {
  useLanguage()
  return (
    <p className="my-1 text-caption text-muted-foreground">
      {t('“{0}” moved to the topic “{1}”.', { 0: title, 1: topic })}
    </p>
  )
}

/**
 * The threads Ramu's chat started, each as a card read from its host: where it runs and how, what changed, which checks
 * passed by their exit codes, and what its report claims that the host did not see, with Change, Reply, Stop and Open.
 */
export function WorkCards({ threads }: { threads: StartedThread[] }) {
  return (
    <div className="my-2 flex flex-col gap-2">
      {threads.map((thread, index) => (
        <StartedCard key={thread.taskId || index} thread={thread} />
      ))}
    </div>
  )
}

/** What the strip says before its host answers, or when it cannot be read: the header alone, at the strip's height. */
function CardShell({ thread, note }: { thread: StartedThread; note?: string }) {
  useLanguage()
  const where = [thread.host, thread.projectName].filter(Boolean).join(' · ')
  return (
    <section
      className="overflow-hidden rounded-(--radius-m) bg-surface text-control shadow-[inset_0_0_0_1px_var(--line-2)]"
      aria-label={thread.title}
      data-work-card=""
    >
      <header className="flex h-10 min-w-0 items-center gap-2 px-3.5">
        <StatusGlyph status={thread.error ? 'failed' : 'idle'} />
        <strong className="min-w-0 flex-initial truncate font-semibold">{thread.title}</strong>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{where}</span>
      </header>
      {/* The step and checks lines are held here too, so the strip keeps its height when the card arrives. */}
      <p className={cn(STRIP_ROW, 'm-0', thread.error ? 'text-bad' : 'text-muted-foreground')}>
        <span className="min-w-0 flex-1 truncate">{thread.error ?? note}</span>
      </p>
      <EmptyLine />
    </section>
  )
}

/** A thread's card read from the current host, again every few seconds while it works or waits. */
export function useThreadCard(threadId: string | null) {
  const host = useHost()
  return useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'threads.card', threadId),
    queryFn: () => queryInvokerFor(host.id)('threads.card', threadId!),
    enabled: !!threadId && host.status !== 'offline',
    // The host does not announce card changes, so a working thread is read again every few seconds.
    refetchInterval: (query) => {
      const data = query.state.data
      return data && 'card' in data && (data.card.working || data.card.state === 'needs-input' || data.card.hold)
        ? 4_000
        : 30_000
    },
  })
}

function StartedCard({ thread }: { thread: StartedThread }) {
  useLanguage()
  const card = useThreadCard(thread.taskId || null)
  const computers = useComputers()?.computers ?? []
  if (!thread.taskId || thread.error) return <CardShell thread={thread} />
  if (card.error) return <CardShell thread={thread} note={errorText(card.error)} />
  const data = card.data
  if (!data) return <CardShell thread={thread} note={t('Loading…')} />
  if ('card' in data) return <WorkCardView card={data.card} onChanged={() => void card.refetch()} />
  // A thread on another paired host is read from that host when this device reaches it too.
  const { elsewhere } = data
  const computer = computers.find((entry) => entry.name === elsewhere.host)
  const note =
    elsewhere.state === 'pending'
      ? t('Waiting for {0}', { 0: elsewhere.host })
      : elsewhere.state === 'failed'
        ? t('Did not start on {0}', { 0: elsewhere.host })
        : computer?.status === 'connected'
          ? undefined
          : t('{0} is not reachable from this device', { 0: elsewhere.host })
  if (!computer || computer.status !== 'connected' || !elsewhere.taskId)
    return <CardShell thread={thread} note={note} />
  return (
    <HostContent host={computer.id} fallback={<CardShell thread={thread} note={t('Loading…')} />}>
      <HostedCard taskId={elsewhere.taskId} thread={thread} />
    </HostContent>
  )
}

function HostedCard({ taskId, thread }: { taskId: string; thread: StartedThread }) {
  const card = useThreadCard(taskId)
  const data = card.data
  if (card.error) return <CardShell thread={thread} note={errorText(card.error)} />
  if (!data || !('card' in data)) return <CardShell thread={thread} note={t('Loading…')} />
  return <WorkCardView card={data.card} onChanged={() => void card.refetch()} />
}

/** A card's thread state, from the host's store once it has the thread, else from the card's own read. */
function useLiveCard(hostId: string, card: WorkCard): Pick<WorkCard, 'state' | 'hold' | 'working'> {
  const task = useWorkspaceTask(hostId, card.taskId)
  if (!task) return card
  return { state: task.status, hold: task.hold ?? null, working: task.status === 'running' }
}

/** The strip's rows: a fixed 30px each, at most three, so the strip never grows (DIRECTION.md change #5). */
const STRIP_ROW = 'flex h-[30px] min-w-0 items-center gap-2 border-t border-(--line) px-3.5 text-caption'

/**
 * One thread as a fixed live strip in Ramu's chat, acting on the host it runs on: a header with its glyph, title, host
 * and project, time, Reply, Stop and Open; a progress hairline; then at most three lines, the goal, the current step and
 * the checks. A question or approval it waits on takes those lines' place and is answered here, as in the thread.
 */
export function WorkCardView({ card, onChanged }: { card: WorkCard; onChanged: () => void }) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const [panel, setPanel] = useState<'change' | 'reply' | null>(null)
  const [busy, setBusy] = useState(false)
  const online = host.status === null || host.status === 'connected'
  const act = async (work: () => Promise<unknown>, title: string) => {
    if (!canWrite()) return false
    setBusy(true)
    try {
      await work()
      onChanged()
      return true
    } catch (error) {
      notifyError(errorText(error), title)
      return false
    } finally {
      setBusy(false)
    }
  }
  // The sidebar's store hears of every change at once; the card's own read lags by a poll. The thread's state, what it
  // waits for and whether it works come from the store when it has the thread, so the strip never offers to start a
  // thread that already runs.
  const live = useLiveCard(host.id, card)
  const task = useWorkspaceTask(host.id, card.taskId)
  const action = roomAction({ status: live.state, hold: live.hold })
  // Waiting its turn on the screen, or for room, says more than the thread's stored state; a running thread does not wait.
  const waiting = live.hold && (live.hold.kind !== 'room' || action) ? holdStatus(live.hold) : null
  const glyph = cardGlyph({ ...card, state: live.state, working: live.working })
  const progress = cardProgress({ ...card, state: live.state })
  const where = [card.host, card.project.name || t('No project')].join(' · ')
  const who = [ownerLabel(card.owner), card.identity?.name].filter(Boolean).join(' · ')
  const at = task?.lastActiveAt ?? card.lastActiveAt
  const asks = card.waiting?.requests ?? []
  const approvals = [...new Set(asks.filter((ask) => ask.kind === 'approval').map((ask) => ask.sessionId))]
  const questions = asks.filter((ask) => ask.kind !== 'approval')
  const more = [
    ...(card.changeable ? [{ key: 'change', label: t('Change'), onSelect: () => setPanel('change') }] : []),
    ...(card.pullRequest
      ? [
          {
            key: 'pr',
            label: pullRequestRowDetail(card.pullRequest, t),
            onSelect: () => void openOnThisComputer('app.openExternal', card.pullRequest!.url),
          },
        ]
      : []),
  ]
  return (
    <section
      className="overflow-hidden rounded-(--radius-m) bg-surface text-control shadow-[inset_0_0_0_1px_var(--line-2)]"
      aria-label={card.job}
      data-work-card=""
      data-status={glyph}
    >
      <header className="flex h-10 min-w-0 items-center gap-2 pr-1.5 pl-3.5">
        <StatusGlyph status={glyph} label={waiting ? t(waiting.full, waiting.values) : undefined} />
        <strong className="min-w-0 flex-initial truncate font-semibold" title={card.job}>
          {card.job}
        </strong>
        <span className="min-w-0 flex-1 truncate text-muted-foreground" title={who || undefined}>
          {where}
        </span>
        {at !== undefined && (
          <span className="flex-none text-caption text-muted-foreground tabular-nums">{timeAgo(at)}</span>
        )}
        {!viewOnly && card.sessionId && card.state !== 'archived' && (
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={panel === 'reply'}
            onClick={() => setPanel(panel === 'reply' ? null : 'reply')}
          >
            {t('Reply')}
          </Button>
        )}
        {!viewOnly && live.working && card.sessionId && (
          <Button
            variant="ghost"
            size="xs"
            disabled={busy || !online}
            onClick={() => void act(() => host.invoke('agent.interrupt', card.sessionId!), t('Stop'))}
          >
            <Square data-icon="inline-start" />
            {t('Stop')}
          </Button>
        )}
        {!viewOnly && action && (
          <Button
            variant="ghost"
            size="xs"
            disabled={busy || !online}
            title={t('Starts it now, even though this host is busy.')}
            onClick={() =>
              void act(
                () => host.invoke('threads.startNow', card.taskId),
                action === 'continue' ? t('Continue now') : t('Start now'),
              )
            }
          >
            <Play data-icon="inline-start" />
            {action === 'continue' ? t('Continue now') : t('Start now')}
          </Button>
        )}
        {!viewOnly && more.length > 0 && (
          <Menu label={t('More actions')} align="end" icon={<MoreHorizontal size={14} />} items={more} />
        )}
        <Button variant="outline" size="xs" onClick={() => ws.openTask(card.taskId)}>
          {t('Open')}
          <ChevronRight data-icon="inline-end" />
        </Button>
      </header>
      {/* The hairline only says what something measured: turns against the goal's limit, or the checks that passed. */}
      <div className="h-0.5 bg-(--line)" aria-hidden="true">
        {progress !== null && <div className="h-full bg-(--run)" style={{ width: `${Math.round(progress * 100)}%` }} />}
      </div>
      {panel === 'reply' && card.sessionId ? (
        <ReplyForm
          host={card.host}
          online={online}
          busy={busy}
          onCancel={() => setPanel(null)}
          onSend={(text) =>
            act(() => host.invoke('agent.submit', card.sessionId!, text, 'queue'), t('Reply')).then((sent) => {
              if (sent) setPanel(null)
              return sent
            })
          }
        />
      ) : asks.length > 0 && !viewOnly ? (
        <>
          {questions.slice(0, approvals.length ? 1 : 2).map((ask) => (
            <AskRow
              key={ask.requestId}
              ask={ask}
              busy={busy || !online}
              onAnswer={(key, option) =>
                void act(
                  () => host.invoke('agent.replyQuestion', ask.sessionId, ask.requestId, { [key]: option }),
                  t('Answer'),
                )
              }
              onReply={() => setPanel('reply')}
              onOpen={() => ws.openTask(card.taskId)}
            />
          ))}
          {approvals.map((sessionId) => (
            <div key={sessionId} className="border-t border-(--line) p-2">
              <PendingApprovals sessionId={sessionId} elsewhere />
            </div>
          ))}
        </>
      ) : (
        <StripLines card={card} working={live.working} waiting={waiting ? t(waiting.full, waiting.values) : null} />
      )}
      {panel === 'change' && card.changeable && (
        <ChangePanel
          card={card}
          busy={busy}
          onCancel={() => setPanel(null)}
          onApply={(change) =>
            void act(() => host.invoke('threads.changeCard', card.taskId, change), t('Change')).then((done) => {
              if (done) setPanel(null)
            })
          }
        />
      )}
    </section>
  )
}

/** A held line: the strip keeps its step and checks lines while they have nothing to say, so it never changes height. */
function EmptyLine() {
  return <p className={cn(STRIP_ROW, 'm-0')} aria-hidden="true" />
}

/**
 * The strip's three lines: the goal, what the thread does now (or what it left), and its checks. The step and checks
 * lines are always drawn, empty when there is nothing to say, so a turn ending or the first check arriving moves
 * nothing beneath the strip.
 */
function StripLines({ card, working, waiting }: { card: WorkCard; working: boolean; waiting: string | null }) {
  useLanguage()
  const goal = card.goal
  const quickFailed = !!goal?.quick && goal.quick.outcome.kind !== 'passed' && goal.quick.outcome.kind !== 'skipped'
  const unseen = card.unobserved.length
  const model = card.settings ? [card.settings.model, card.settings.access].filter(Boolean).join(' · ') : ''
  return (
    <>
      {goal && (
        <p
          className={cn(
            STRIP_ROW,
            'm-0',
            goal.status === 'blocked' || goal.checked === false ? 'text-need' : 'text-muted-foreground',
          )}
        >
          <Target size={13} className="flex-none" aria-hidden="true" />
          <span className="flex-none text-foreground">{t('Goal')}</span>
          <span className="min-w-0 flex-1 truncate" title={goal.objective}>
            {goal.objective}
          </span>
          <span className="flex-none">
            {goal.status === 'active' ? '' : t(WORK_GOAL_LABELS[goal.status])}
            {quickFailed && <span className="text-need"> · {t('Quick check failed')}</span>}
          </span>
        </p>
      )}
      {working && card.step ? (
        <p className={cn(STRIP_ROW, 'm-0 text-muted-foreground')} role="status">
          <SquareTerminal size={13} className="flex-none" aria-hidden="true" />
          <span className="flex-none">{t(card.step.label)}</span>
          {card.step.detail && (
            <span className="min-w-0 flex-1 truncate font-mono text-foreground" title={card.step.detail}>
              {card.step.detail}
            </span>
          )}
        </p>
      ) : waiting ? (
        <p className={cn(STRIP_ROW, 'm-0 text-muted-foreground')} role="status">
          <span className="min-w-0 flex-1 truncate">{waiting}</span>
        </p>
      ) : (
        // What a stopped thread left, held until the turn ends: its files, or the deploy it asked about.
        !working &&
        (card.files.length > 0 || card.deploy) && (
          <p className={cn(STRIP_ROW, 'm-0 text-muted-foreground')}>
            {card.files.length > 0 ? (
              <>
                <FileDiff size={13} className="flex-none" aria-hidden="true" />
                <span className="flex-none">
                  {card.files.length === 1
                    ? t('1 file changed')
                    : t('{count} files changed', { count: card.files.length })}
                </span>
                <span
                  className="min-w-0 flex-1 truncate font-mono"
                  title={card.files.map((file) => file.path).join('\n')}
                >
                  {card.files
                    .slice(0, 3)
                    .map((file) => file.path)
                    .join(', ')}
                </span>
              </>
            ) : (
              <>
                <Rocket size={13} className="flex-none" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{t(WORK_DEPLOY_LABELS[card.deploy!])}</span>
              </>
            )}
          </p>
        )
      )}
      {!(working && card.step) && !waiting && (working || (card.files.length === 0 && !card.deploy)) && <EmptyLine />}
      {card.checks.length === 0 && unseen === 0 && <EmptyLine />}
      {(card.checks.length > 0 || unseen > 0) && (
        <p className={cn(STRIP_ROW, 'm-0')}>
          <CircleCheck size={13} className="flex-none text-muted-foreground" aria-hidden="true" />
          <span className="flex-none text-muted-foreground">{t('Checks')}</span>
          <span
            className="flex min-w-0 flex-1 items-center gap-2 truncate"
            title={card.checks
              .slice(-CHECKS_SHOWN)
              .map((check) => `${t(WORK_CHECK_LABELS[check.verdict])}: ${check.command}`)
              .join('\n')}
          >
            {checkSummary(card.checks).map((part) => (
              <span key={part.verdict} className={cn('min-w-0 shrink truncate', CHECK_TONE[part.verdict])}>
                {t(part.label, { 0: part.count })}
              </span>
            ))}
            {unseen > 0 && (
              <span
                className="min-w-0 shrink truncate text-need"
                title={card.unobserved.map((claim) => t(claimLine(claim), { 0: claim.text })).join('\n')}
              >
                {unseen === 1 ? t('1 claim not seen') : t('{0} claims not seen', { 0: unseen })}
              </span>
            )}
          </span>
          {model && <span className="min-w-0 max-w-[35%] truncate text-muted-foreground">{model}</span>}
        </p>
      )}
    </>
  )
}

/** A question the thread asks, answered from the strip: one button per choice, else Reply or Open. */
function AskRow({
  ask,
  busy,
  onAnswer,
  onReply,
  onOpen,
}: {
  ask: ThreadInputRequest
  busy: boolean
  onAnswer: (key: string, option: string) => void
  onReply: () => void
  onOpen: () => void
}) {
  useLanguage()
  return (
    <div className="flex min-h-[38px] min-w-0 items-center gap-2 border-t border-(--line) bg-(--need-wash) px-3.5 py-1 text-control">
      <span className="flex-none font-medium text-need">{t('Asks')}</span>
      <span className="min-w-0 flex-1 truncate" title={ask.title}>
        {ask.title}
      </span>
      {ask.choices ? (
        <>
          {/* Two answers fit beside the question; the rest wait under More, so Reply stays in view. */}
          {ask.choices.options.slice(0, 2).map((option) => (
            <Button
              key={option}
              variant="secondary"
              size="xs"
              className="max-w-40 min-w-0 flex-none"
              title={option}
              disabled={busy}
              onClick={() => onAnswer(ask.choices!.key, option)}
            >
              <span className="truncate">{option}</span>
            </Button>
          ))}
          {ask.choices.options.length > 2 && (
            <Menu
              label={t('More answers')}
              disabled={busy}
              className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover flex-none h-6 gap-1 px-1.5 text-caption font-normal"
              align="end"
              icon={
                <>
                  <span>{t('More')}</span>
                  <ChevronDown size={12} aria-hidden="true" />
                </>
              }
              items={ask.choices.options.slice(2).map((option) => ({
                key: option,
                label: option,
                onSelect: () => onAnswer(ask.choices!.key, option),
              }))}
            />
          )}
          <Button variant="ghost" size="xs" onClick={onReply}>
            {t('Reply')}
          </Button>
        </>
      ) : (
        <Button variant="ghost" size="xs" onClick={onOpen}>
          {t('Answer in the thread')}
        </Button>
      )}
    </div>
  )
}

function ReplyForm({
  host,
  online,
  busy,
  onSend,
  onCancel,
}: {
  host: string
  online: boolean
  busy: boolean
  onSend: (text: string) => Promise<boolean>
  onCancel: () => void
}) {
  useLanguage()
  const [text, setText] = useState('')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!text.trim() || !online) return
    void onSend(text.trim()).then((sent) => sent && setText(''))
  }
  return (
    <form className="flex flex-col gap-1 border-t border-(--line) p-2" onSubmit={submit}>
      <div className="flex items-center gap-2">
        <Input
          value={text}
          autoFocus
          aria-label={t('Reply to the thread')}
          placeholder={
            online ? t('Reply to the thread') : t('{0} is offline, so the message was not sent.', { 0: host })
          }
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') onCancel()
          }}
          disabled={busy || !online}
        />
        <Button type="submit" size="sm" disabled={busy || !online || !text.trim()}>
          {t('Send')}
        </Button>
      </div>
    </form>
  )
}

function ChangePanel({
  card,
  busy,
  onCancel,
  onApply,
}: {
  card: WorkCard
  busy: boolean
  onCancel: () => void
  onApply: (change: { projectId?: string; settings?: AgentSettings }) => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const [projectId, setProjectId] = useState(card.project.id)
  const [settings, setSettings] = useState<AgentSettings | null>(card.settings)
  const project = ws.projects.find((entry) => entry.id === projectId)
  const moved = projectId !== card.project.id
  const reconfigured = !!settings && JSON.stringify(settings) !== JSON.stringify(card.settings)
  const row = (label: string, control: ReactNode) => (
    <div className="flex min-w-0 items-center gap-2">
      <span className="w-16 flex-none text-caption text-muted-foreground">{label}</span>
      <div className="min-w-0 flex-1">{control}</div>
    </div>
  )
  return (
    <div className="flex flex-col gap-2 border-t border-(--line) p-2.5">
      {row(
        t('Project'),
        <Menu
          standard
          label={t('Project')}
          items={ws.projects.map((entry) => ({
            key: entry.id,
            selected: entry.id === projectId,
            label: entry.name,
            onSelect: () => setProjectId(entry.id),
          }))}
          className="flex min-h-7 items-center gap-1.5 rounded-(--radius-s) px-2 text-control hover:bg-hover"
          icon={<>{project?.name ?? card.project.name}</>}
        />,
      )}
      {settings &&
        row(
          t('Model'),
          <AgentControls settings={settings} current={card.settings ?? undefined} onChange={setSettings} />,
        )}
      <div className="flex items-center justify-end gap-1">
        <span className="mr-auto text-caption text-muted-foreground">
          {moved ? t('Starts the work again there and stops it here.') : ''}
        </span>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button
          size="sm"
          disabled={busy || (!moved && !reconfigured)}
          onClick={() =>
            onApply({
              ...(moved ? { projectId } : {}),
              ...(settings && (moved || reconfigured) ? { settings } : {}),
            })
          }
        >
          {moved ? t('Move') : t('Apply')}
        </Button>
      </div>
    </div>
  )
}
