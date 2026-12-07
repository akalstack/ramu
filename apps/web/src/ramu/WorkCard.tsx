import { useState, type FormEvent, type ReactNode } from 'react'
import { LifecycleChip } from '../workspace/LifecycleChip'
import { useQuery } from '@tanstack/react-query'
import { pullRequestRowDetail } from '@ramu/shared/pullRequests'
import { holdStatus, roomAction } from '@ramu/shared/chat/threadStatus'
import type { AgentSettings, StartedThread, TaskStatus } from '@ramu/shared/types'
import {
  CHECKS_SHOWN,
  WORK_CHECK_LABELS,
  WORK_GOAL_LABELS,
  WORK_DEPLOY_LABELS,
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
  CircleAlert,
  CircleCheck,
  CircleHelp,
  CircleX,
  ExternalLink,
  GitFork,
  GitPullRequest,
  LoaderCircle,
  MessageSquare,
  Play,
  Rocket,
  Square,
  SquarePen,
  TriangleAlert,
  Target,
} from '@/icons'
import { AgentControls } from '../chat/AgentControls'
import { notifyError } from '../chat/Notifications'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { t, useLanguage } from '../i18n'
import { invoke as openOnThisComputer } from '../ipc'
import { errorText } from '../lib/errors'
import { Menu, timeAgo } from '../Menu'
import { quickOutcomeCopy } from '../chat/goalLabels'
import { PendingInput } from '../needs-you/PendingInput'
import { SettingsChange } from '../views/agent/components/SettingsChange'
import { StartedThreadsActions, ThreadsStartedCard } from '../views/agent/components/StartedThreads'
import { useComputers } from '../workspace/computers'
import { HostContent } from '../workspace/HostContent'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace, useWorkspaceTask } from '../workspace/workspace'

const CHECK_TONE: Record<WorkCheckVerdict, string> = {
  passed: 'text-ok',
  failed: 'text-bad',
  running: 'text-muted-foreground',
  stale: 'text-need',
  masked: 'text-muted-foreground',
  'no-tests': 'text-need',
}

const STATE: Record<TaskStatus, { label: string; tone: string }> = {
  idle: { label: 'Idle', tone: 'text-muted-foreground' },
  running: { label: 'Working', tone: 'text-foreground' },
  'needs-input': { label: 'Needs input', tone: 'text-need' },
  'ready-for-review': { label: 'Ready for review', tone: 'text-ok' },
  failed: { label: 'Failed', tone: 'text-bad' },
  archived: { label: 'Archived', tone: 'text-muted-foreground' },
}

/** The most files a card lists; the rest are counted. */
const FILES_SHOWN = 5

const ownerLabel = (owner: WorkCardOwner) =>
  owner.kind === 'routine'
    ? owner.name || t('A routine')
    : owner.kind === 'channel'
      ? owner.name
      : owner.kind === 'ramu'
        ? 'Ramu'
        : t('You')

function CheckIcon({ verdict }: { verdict: WorkCheckVerdict }) {
  if (verdict === 'passed') return <CircleCheck size={13} aria-hidden="true" />
  if (verdict === 'failed') return <CircleX size={13} aria-hidden="true" />
  if (verdict === 'running') return <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
  if (verdict === 'masked') return <CircleHelp size={13} aria-hidden="true" />
  return <TriangleAlert size={13} aria-hidden="true" />
}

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

/** What the card says before its host answers, or when it cannot be read. */
function CardShell({ thread, note }: { thread: StartedThread; note?: string }) {
  useLanguage()
  const where = [thread.projectName, thread.host ? t('on {0}', { 0: thread.host }) : ''].filter(Boolean).join(' · ')
  return (
    <section
      className="rounded-(--radius-m) bg-fill p-[12px_15px] text-control"
      aria-label={thread.title}
      data-work-card=""
    >
      <div className="flex min-w-0 items-center gap-2">
        <GitFork size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
        <strong className="min-w-0 flex-1 truncate font-medium">{thread.title}</strong>
      </div>
      <div className="mt-1 text-caption text-muted-foreground">{where}</div>
      {(thread.error || note) && (
        <div className={`mt-1 text-caption ${thread.error ? 'text-bad' : 'text-muted-foreground'}`}>
          {thread.error ?? note}
        </div>
      )}
    </section>
  )
}

function useCard(threadId: string | null) {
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
  const card = useCard(thread.taskId || null)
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
  const card = useCard(taskId)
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

/** One thread's card, acting on the host it runs on. */
export function WorkCardView({ card, onChanged }: { card: WorkCard; onChanged: () => void }) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const [panel, setPanel] = useState<'change' | 'reply' | null>(null)
  const [checksOpen, setChecksOpen] = useState(false)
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
  // waits for and whether it works come from the store when it has the thread, so the card never offers to start a
  // thread that already runs.
  const live = useLiveCard(host.id, card)
  const task = useWorkspaceTask(host.id, card.taskId)
  const state = STATE[live.state]
  const action = roomAction({ status: live.state, hold: live.hold })
  // Waiting its turn on the screen, or for room, says more than the thread's stored state; a running thread does not wait.
  const waiting = live.hold && (live.hold.kind !== 'room' || action) ? holdStatus(live.hold) : null
  const where = [ownerLabel(card.owner), card.project.name || t('No project'), t('on {0}', { 0: card.host })].join(
    ' · ',
  )
  const extraFiles = card.files.length - FILES_SHOWN
  const waitingSessions = [...new Set(card.waiting?.requests.map((request) => request.sessionId) ?? [])]
  return (
    <section
      className="rounded-(--radius-m) bg-fill p-[12px_15px] text-control"
      aria-label={card.job}
      data-work-card=""
    >
      <div className="flex min-w-0 items-center gap-2">
        <GitFork size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
        <strong className="min-w-0 flex-1 truncate font-medium">{card.job}</strong>
        {task ? (
          <LifecycleChip task={task} />
        ) : waiting ? (
          <span className="flex-none text-caption text-muted-foreground">{t(waiting.full, waiting.values)}</span>
        ) : (
          <span className={`flex-none text-caption ${state.tone}`}>{t(state.label)}</span>
        )}
      </div>
      <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
        <span>{where}</span>
        {card.identity && (
          <span className="rounded-full bg-hover px-2 py-px text-muted-foreground" title={t('Identity')}>
            {card.identity.name}
          </span>
        )}
        {card.settings && <SettingsChange next={card.settings} />}
      </div>

      {/* What changed is the turn's outcome: listed once the thread stops, not while files are still changing. */}
      {card.files.length > 0 && !live.working && (
        <div className="mt-2">
          <div className="text-caption text-muted-foreground">
            {card.files.length === 1 ? t('1 file changed') : t('{count} files changed', { count: card.files.length })}
          </div>
          <ul className="m-0 list-none p-0 text-caption">
            {card.files.slice(0, FILES_SHOWN).map((file) => (
              <li key={`${file.repoName}/${file.path}`} className="truncate font-mono text-muted-foreground">
                {file.path}
              </li>
            ))}
            {extraFiles > 0 && <li className="text-muted-foreground">{t('+{0} more', { 0: extraFiles })}</li>}
          </ul>
        </div>
      )}

      {card.goal && (
        <p
          className={`m-0 mt-2 flex min-w-0 items-center gap-2 text-caption ${card.goal.status === 'blocked' || card.goal.checked === false ? 'text-need' : card.goal.status === 'completed' ? 'text-ok' : 'text-muted-foreground'}`}
        >
          <Target size={13} className="flex-none" aria-hidden="true" />
          <span className="flex-none">
            {t(WORK_GOAL_LABELS[card.goal.status])}
            {card.goal.checked !== null && ` · ${card.goal.checked ? t('Check passed') : t('Check failed')}`}
            {card.goal.quick &&
              ` · ${t('Quick check: {0} · {1}', { '0': t(...quickOutcomeCopy(card.goal.quick.outcome)), '1': timeAgo(card.goal.quick.at) })}`}
          </span>
          <span className="min-w-0 truncate text-muted-foreground" title={card.goal.objective}>
            {card.goal.objective}
          </span>
        </p>
      )}

      {live.working && card.step && (
        <p className="m-0 mt-2 flex min-w-0 items-center gap-2 text-caption text-muted-foreground" role="status">
          <LoaderCircle size={13} className="flex-none animate-spin" aria-hidden="true" />
          <span className="flex-none">{t(card.step.label)}</span>
          {card.step.detail && (
            <span className="min-w-0 truncate font-mono text-muted-foreground" title={card.step.detail}>
              {card.step.detail}
            </span>
          )}
        </p>
      )}

      {card.checks.length > 0 && (
        <div className="mt-2 text-caption">
          <Button
            variant="ghost"
            size="xs"
            className="-ml-2 text-[length:var(--font-caption)]"
            aria-expanded={checksOpen}
            onClick={() => setChecksOpen((open) => !open)}
          >
            <span className="text-muted-foreground">{t('Checks')}</span>
            {checkSummary(card.checks).map((part, index) => (
              <span key={part.verdict} className={CHECK_TONE[part.verdict]}>
                {index > 0 && <span className="text-muted-foreground">· </span>}
                {t(part.label, { 0: part.count })}
              </span>
            ))}
            {checksOpen ? <ChevronDown data-icon="inline-end" /> : <ChevronRight data-icon="inline-end" />}
          </Button>
          {checksOpen && (
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0" aria-label={t('Checks')}>
              {card.checks.slice(-CHECKS_SHOWN).map((check) => (
                <li key={check.command} className="flex min-w-0 items-center gap-2">
                  <span className={`inline-flex flex-none items-center gap-1 ${CHECK_TONE[check.verdict]}`}>
                    <CheckIcon verdict={check.verdict} />
                    {t(WORK_CHECK_LABELS[check.verdict])}
                  </span>
                  <span className="min-w-0 truncate font-mono text-muted-foreground" title={check.command}>
                    {check.command}
                  </span>
                </li>
              ))}
              {card.checks.length > CHECKS_SHOWN && (
                <li className="text-muted-foreground">
                  {t('+{0} more in the thread', { 0: card.checks.length - CHECKS_SHOWN })}
                </li>
              )}
            </ul>
          )}
        </div>
      )}

      {card.unobserved.length > 0 && (
        <ul className="m-0 mt-2 flex list-none flex-col gap-0.5 p-0 text-caption text-need">
          {card.unobserved.map((claim) => (
            <li key={`${claim.kind}:${claim.text}`} className="flex min-w-0 items-center gap-2">
              <CircleAlert size={13} className="flex-none" aria-hidden="true" />
              <span className="min-w-0 truncate">{t(claimLine(claim), { 0: claim.text })}</span>
            </li>
          ))}
        </ul>
      )}

      {(card.pullRequest || card.deploy) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption">
          {card.pullRequest && (
            <Button
              variant="ghost"
              size="xs"
              className="-ml-2"
              onClick={() => void openOnThisComputer('app.openExternal', card.pullRequest!.url)}
            >
              <GitPullRequest data-icon="inline-start" />
              {pullRequestRowDetail(card.pullRequest, t)}
              <ExternalLink data-icon="inline-end" />
            </Button>
          )}
          {card.deploy && (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <Rocket size={13} aria-hidden="true" />
              {t(WORK_DEPLOY_LABELS[card.deploy])}
            </span>
          )}
        </div>
      )}

      {waitingSessions.length > 0 && (
        <div className="mt-2 flex flex-col gap-2">
          {waitingSessions.map((sessionId) => (
            <PendingInput key={sessionId} sessionId={sessionId} />
          ))}
        </div>
      )}

      {!viewOnly && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {card.changeable && (
            <Button
              variant="ghost"
              size="xs"
              aria-expanded={panel === 'change'}
              onClick={() => setPanel(panel === 'change' ? null : 'change')}
            >
              <SquarePen data-icon="inline-start" />
              {t('Change')}
            </Button>
          )}
          {card.sessionId && card.state !== 'archived' && (
            <Button
              variant="ghost"
              size="xs"
              aria-expanded={panel === 'reply'}
              onClick={() => setPanel(panel === 'reply' ? null : 'reply')}
            >
              <MessageSquare data-icon="inline-start" />
              {t('Reply')}
            </Button>
          )}
          {live.working && card.sessionId && (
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
          {action && (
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
          <Button variant="ghost" size="xs" className="ml-auto" onClick={() => ws.openTask(card.taskId)}>
            {t('Open')}
            <ChevronRight data-icon="inline-end" />
          </Button>
        </div>
      )}

      {panel === 'reply' && card.sessionId && (
        <ReplyForm
          host={card.host}
          online={online}
          busy={busy}
          onSend={(text) =>
            act(() => host.invoke('agent.submit', card.sessionId!, text, 'queue'), t('Reply')).then((sent) => {
              if (sent) setPanel(null)
              return sent
            })
          }
        />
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

function ReplyForm({
  host,
  online,
  busy,
  onSend,
}: {
  host: string
  online: boolean
  busy: boolean
  onSend: (text: string) => Promise<boolean>
}) {
  useLanguage()
  const [text, setText] = useState('')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!text.trim() || !online) return
    void onSend(text.trim()).then((sent) => sent && setText(''))
  }
  return (
    <form className="mt-2 flex flex-col gap-1" onSubmit={submit}>
      <div className="flex items-center gap-2">
        <Input
          value={text}
          autoFocus
          aria-label={t('Reply to the thread')}
          placeholder={t('Reply to the thread')}
          onChange={(event) => setText(event.target.value)}
          disabled={busy || !online}
        />
        <Button type="submit" size="sm" disabled={busy || !online || !text.trim()}>
          {t('Send')}
        </Button>
      </div>
      {!online && (
        <span className="text-caption text-need">{t('{0} is offline, so the message was not sent.', { 0: host })}</span>
      )}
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
    <div className="mt-2 flex flex-col gap-2 rounded-(--radius-s) border border-(--line) p-2">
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
