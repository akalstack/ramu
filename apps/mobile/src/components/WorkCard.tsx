import { useCallback, useEffect, useRef, useState } from 'react'
import { LifecycleChip } from './LifecycleChip'
import { Linking, Pressable, TextInput, View } from 'react-native'
import { ACCESS_LABELS } from '@ramu/shared/accessLabels'
import { pullRequestRowDetail } from '@ramu/shared/pullRequests'
import { holdStatus } from '@ramu/shared/chat/threadStatus'
import type { QuickOutcome } from '@ramu/shared/chat/goalHistory'
import type { AgentSettings, StartedThread, TaskStatus } from '@ramu/shared/types'
import {
  CHECKS_SHOWN,
  WORK_CHECK_LABELS,
  WORK_GOAL_LABELS,
  WORK_DEPLOY_LABELS,
  THREAD_CARD_LABELS,
  checkSummary,
  claimLine,
  threadCardAction,
  type WorkCard,
  type WorkCardAnswer,
  type WorkCheckVerdict,
} from '@ramu/shared/workCards'
import { ChevronDown, ChevronRight, CircleAlert, GitFork, GitPullRequest, Rocket, Target } from '../icons'
import { ago, useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, radius, space, useTheme } from '../theme'
import { SheetGroup, SheetOption } from './SheetOptions'
import { useOpenThread } from './paneContext'
import { Button, Card, Sheet, T } from './ui'
import { StatusGlyph } from './StatusGlyph'
import type { StatusKind } from '@ramu/shared/tokens'

/** How the goal's latest quick check ended, in the card's few words. */
const QUICK_OUTCOME: Record<QuickOutcome['kind'], string> = {
  passed: 'Passed',
  failed: 'Failed',
  exit: 'Failed',
  'timed-out': 'Timed out',
  unrunnable: 'Could not run',
  skipped: 'Skipped, host busy',
}

const STATE: Record<TaskStatus, string> = {
  idle: 'Idle',
  running: 'Working',
  'needs-input': 'Needs input',
  'ready-for-review': 'Ready for review',
  failed: 'Failed',
  archived: 'Archived',
}
const FILES_SHOWN = 5
const ACCESS: AgentSettings['access'][] = ['edits', 'auto', 'full']
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * The threads Ramu's chat started, as the desktop draws them: each a card read from the thread's own host, with where it
 * runs, what changed, its checks by exit code, what its report claims that the host did not see, and Change, Reply,
 * Stop and Open.
 */
export function WorkCards({ threads, computerId }: { threads: StartedThread[]; computerId: string }) {
  return (
    <View style={{ marginVertical: space.s, gap: space.s }}>
      {threads.map((thread, index) => (
        <StartedCard key={thread.taskId || index} thread={thread} computerId={computerId} />
      ))}
    </View>
  )
}

/** The thread as the phone's thread list has it, kept current by its host; undefined until the list has it. */
function useLiveThread(computerId: string, taskId: string | null) {
  const store = useStore()
  return taskId ? store.chats.find((chat) => chat.computerId === computerId && chat.taskId === taskId) : undefined
}

/** A card read from `host`, again every few seconds while its thread works. */
function useCard(host: string | null, threadId: string | null) {
  const store = useStore()
  const [answer, setAnswer] = useState<WorkCardAnswer | null>(null)
  const [error, setError] = useState<string | null>(null)
  const online = !!host && store.isOnline(host)
  const load = useCallback(() => {
    if (!host || !threadId || !online) return
    void store
      .invoke(host, 'threads.card', threadId)
      .then((next) => {
        setAnswer(next)
        setError(null)
      })
      .catch((reason: unknown) => setError(errorText(reason)))
  }, [store, host, threadId, online])
  const busy =
    !!answer && 'card' in answer && (answer.card.working || answer.card.state === 'needs-input' || !!answer.card.hold)
  useEffect(() => {
    load()
    const timer = setInterval(load, busy ? 4_000 : 30_000)
    return () => clearInterval(timer)
  }, [load, busy])
  return { answer, error, load }
}

function StartedCard({ thread, computerId }: { thread: StartedThread; computerId: string }) {
  const say = useSay()
  const store = useStore()
  const { answer, error, load } = useCard(computerId, thread.taskId || null)
  // The rest of the card is read again as soon as the thread's live state changes, not at the next poll.
  const live = useLiveThread(computerId, thread.taskId || null)
  const liveKey = live ? `${threadCardAction(live)}:${live.status}:${live.executionState ?? ''}` : ''
  const seen = useRef('')
  useEffect(() => {
    const before = seen.current
    seen.current = liveKey
    if (before && liveKey && before !== liveKey) load()
  }, [liveKey, load])
  const elsewhere = answer && 'elsewhere' in answer ? answer.elsewhere : null
  // A thread on another paired host is read from that host when the phone reaches it too.
  const other = elsewhere ? store.computers.find((pc) => pc.name === elsewhere.host) : undefined
  const remote = useCard(other?.id ?? null, elsewhere?.taskId ?? null)
  if (answer && 'card' in answer) return <WorkCardView card={answer.card} computerId={computerId} />
  if (other && remote.answer && 'card' in remote.answer)
    return <WorkCardView card={remote.answer.card} computerId={other.id} />
  const note =
    thread.error ??
    error ??
    (elsewhere
      ? elsewhere.state === 'pending'
        ? say('Waiting for {0}', { 0: elsewhere.host })
        : elsewhere.state === 'failed'
          ? say('Did not start on {0}', { 0: elsewhere.host })
          : say('{0} is not reachable from this device', { 0: elsewhere.host })
      : say('Loading…'))
  return (
    <Card style={{ padding: space.m, gap: space.xs }}>
      <T weight="600" numberOfLines={2}>
        {thread.title}
      </T>
      <T size={font.caption} tone="text2">
        {[thread.projectName, thread.host ? say('on {0}', { 0: thread.host }) : ''].filter(Boolean).join(' · ')}
      </T>
      <T size={font.caption} tone={thread.error ? 'bad' : 'text2'}>
        {note}
      </T>
    </Card>
  )
}

/** A check's verdict as the status glyph; a masked result is unknown, so it stays idle rather than asking. */
const CHECK_STATUS: Record<WorkCheckVerdict, StatusKind> = {
  passed: 'done',
  failed: 'failed',
  running: 'running',
  masked: 'idle',
  stale: 'needs-you',
  'no-tests': 'needs-you',
}

/** One thread's card, acting on the host it runs on. */
function WorkCardView({ card: initial, computerId }: { card: WorkCard; computerId: string }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const openThread = useOpenThread()
  const [card, setCard] = useState(initial)
  useEffect(() => setCard(initial), [initial])
  // Its actions follow the thread's live state, so Start now goes once the thread runs, however it started.
  const live = useLiveThread(computerId, card.taskId)
  const action = threadCardAction(
    live ?? {
      status: card.state,
      hold: card.hold,
      inputSummary: card.waiting,
      executionState: card.working ? 'running' : undefined,
    },
  )
  const working = live ? live.executionState === 'starting' || live.executionState === 'running' : card.working
  const hold = action === 'start' || action === 'waiting' ? (live ?? card).hold : null
  const status = live?.status ?? card.state
  const [sheet, setSheet] = useState<'change' | 'reply' | null>(null)
  const [checksOpen, setChecksOpen] = useState(false)
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const online = store.isOnline(computerId)
  const writable = online && store.computers.find((pc) => pc.id === computerId)?.access !== 'viewer'
  const projects = store.projects.filter((project) => project.computerId === computerId)
  const run = (work: () => Promise<unknown>, after?: () => void) => {
    if (!writable || busy) return
    setBusy(true)
    void work()
      .then(() => after?.())
      .catch((reason: unknown) => showError(errorText(reason)))
      .finally(() => setBusy(false))
  }
  const change = (next: { projectId?: string; settings?: AgentSettings }) =>
    run(
      () => store.invoke(computerId, 'threads.changeCard', card.taskId, next).then(setCard),
      () => setSheet(null),
    )
  const tone = (verdict: WorkCheckVerdict) =>
    verdict === 'passed'
      ? c.ok
      : verdict === 'failed'
        ? c.bad
        : verdict === 'running' || verdict === 'masked'
          ? c.text2
          : c.need
  const owner =
    card.owner.kind === 'routine'
      ? card.owner.name || say('A routine')
      : card.owner.kind === 'channel'
        ? card.owner.name
        : card.owner.kind === 'ramu'
          ? 'Ramu'
          : say('You')
  const settings = card.settings
  return (
    <Card style={{ padding: space.m, gap: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <GitFork size={16} color={c.text} />
        <T weight="600" numberOfLines={2} style={{ flex: 1 }}>
          {card.job}
        </T>
        {live ? (
          <LifecycleChip chat={live} />
        ) : hold ? (
          // Its turn on the screen, or room to start, says more than the stored state.
          <T size={font.caption} tone="text2">
            {say(holdStatus(hold).full, holdStatus(hold).values)}
          </T>
        ) : (
          <T size={font.caption} tone={status === 'failed' ? 'bad' : action === 'answer' ? 'need' : 'text2'}>
            {say(
              action === 'answer' || action === 'running' || action === 'review'
                ? THREAD_CARD_LABELS[action]
                : STATE[status],
            )}
          </T>
        )}
      </View>
      <T size={font.caption} tone="text2">
        {[
          owner,
          card.project.name || say('No project'),
          card.identity?.name ?? '',
          say('on {0}', { 0: card.host }),
          settings ? [settings.model, say(ACCESS_LABELS[settings.access])].filter(Boolean).join(' · ') : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      </T>
      {/* What changed is the turn's outcome: listed once the thread stops, not while files are still changing. */}
      {card.files.length > 0 && !working ? (
        <View>
          <T size={font.caption} tone="text2">
            {card.files.length === 1
              ? say('1 file changed')
              : say('{count} files changed', { count: card.files.length })}
          </T>
          {card.files.slice(0, FILES_SHOWN).map((file) => (
            <T key={`${file.repoName}/${file.path}`} size={font.caption} numberOfLines={1}>
              {file.path}
            </T>
          ))}
          {card.files.length > FILES_SHOWN ? (
            <T size={font.caption} tone="text2">
              {say('+{0} more', { 0: card.files.length - FILES_SHOWN })}
            </T>
          ) : null}
        </View>
      ) : null}
      {card.goal ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <Target
            size={14}
            color={
              card.goal.status === 'blocked' || card.goal.checked === false
                ? c.need
                : card.goal.status === 'completed'
                  ? c.ok
                  : c.text2
            }
          />
          <T size={font.caption} numberOfLines={1} style={{ flex: 1 }}>
            {say(WORK_GOAL_LABELS[card.goal.status])}
            {card.goal.checked !== null ? ` · ${say(card.goal.checked ? 'Check passed' : 'Check failed')}` : ''}
            {card.goal.quick
              ? ` · ${say('Quick check: {0} · {1}', { '0': say(QUICK_OUTCOME[card.goal.quick.outcome.kind]), '1': ago(card.goal.quick.at) })}`
              : ''}
            {' · '}
            {card.goal.objective}
          </T>
        </View>
      ) : null}
      {working && card.step ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <StatusGlyph status="running" label={null} />
          <T size={font.caption} tone="text2">
            {say(card.step.label)}
          </T>
          {card.step.detail ? (
            <T size={font.caption} tone="text2" numberOfLines={1} style={{ flex: 1 }}>
              {card.step.detail}
            </T>
          ) : null}
        </View>
      ) : null}
      {card.checks.length > 0 ? (
        <View style={{ gap: space.xs }}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: checksOpen }}
            onPress={() => setChecksOpen((open) => !open)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' }}
          >
            <T size={font.caption} tone="text2">
              {say('Checks')}
            </T>
            {checkSummary(card.checks).map((part, index) => (
              <T key={part.verdict} size={font.caption} style={{ color: tone(part.verdict) }}>
                {index > 0 ? '· ' : ''}
                {say(part.label, { 0: part.count })}
              </T>
            ))}
            {checksOpen ? <ChevronDown size={14} color={c.text2} /> : <ChevronRight size={14} color={c.text2} />}
          </Pressable>
          {checksOpen ? (
            <>
              {card.checks.slice(-CHECKS_SHOWN).map((check) => (
                <View key={check.command} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  <StatusGlyph status={CHECK_STATUS[check.verdict]} label={null} />
                  <T size={font.caption} style={{ color: tone(check.verdict) }}>
                    {say(WORK_CHECK_LABELS[check.verdict])}
                  </T>
                  <T size={font.caption} tone="text2" numberOfLines={1} style={{ flex: 1 }}>
                    {check.command}
                  </T>
                </View>
              ))}
              {card.checks.length > CHECKS_SHOWN ? (
                <T size={font.caption} tone="text2">
                  {say('+{0} more in the thread', { 0: card.checks.length - CHECKS_SHOWN })}
                </T>
              ) : null}
            </>
          ) : null}
        </View>
      ) : null}
      {card.unobserved.map((claim) => (
        <View key={`${claim.kind}:${claim.text}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <CircleAlert size={14} color={c.need} />
          <T size={font.caption} tone="need" style={{ flex: 1 }}>
            {say(claimLine(claim), { 0: claim.text })}
          </T>
        </View>
      ))}
      {card.pullRequest ? (
        <Button
          kind="ghost"
          icon={GitPullRequest}
          title={pullRequestRowDetail(card.pullRequest, say)}
          onPress={() => void Linking.openURL(card.pullRequest!.url).catch(showError)}
        />
      ) : null}
      {card.deploy ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <Rocket size={14} color={c.text2} />
          <T size={font.caption} tone="text2">
            {say(WORK_DEPLOY_LABELS[card.deploy])}
          </T>
        </View>
      ) : null}
      {card.waiting?.requests.map((request) => (
        <T key={request.requestId} size={font.caption} tone="need" numberOfLines={2}>
          {request.title}
        </T>
      ))}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
        {card.changeable && writable ? (
          <Button kind="secondary" title={say('Change')} disabled={busy} onPress={() => setSheet('change')} />
        ) : null}
        {card.sessionId && card.state !== 'archived' && writable ? (
          <Button kind="secondary" title={say('Reply')} disabled={busy} onPress={() => setSheet('reply')} />
        ) : null}
        {action === 'start' && writable ? (
          <Button
            kind="secondary"
            title={say(hold?.kind === 'room' && hold.next ? 'Continue now' : 'Start now')}
            disabled={busy}
            onPress={() => run(() => store.invoke(computerId, 'threads.startNow', card.taskId))}
          />
        ) : null}
        {working && card.sessionId && writable ? (
          <Button
            kind="secondary"
            title={say('Stop')}
            disabled={busy}
            onPress={() => run(() => store.invoke(computerId, 'agent.interrupt', card.sessionId!))}
          />
        ) : null}
        <Button
          kind="secondary"
          title={say(action === 'answer' ? 'Answer' : action === 'review' ? 'Review' : 'Open')}
          onPress={() => openThread(store.resolveChat(computerId, card.taskId))}
        />
      </View>
      <Sheet open={sheet === 'reply'} onClose={() => setSheet(null)} title={say('Reply to the thread')}>
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          <TextInput
            value={reply}
            multiline
            autoFocus
            accessibilityLabel={say('Reply to the thread')}
            placeholder={say('Reply to the thread')}
            placeholderTextColor={c.text3}
            onChangeText={setReply}
            style={{
              color: c.text,
              backgroundColor: c.raised2,
              borderRadius: radius.m,
              padding: space.m,
              fontSize: font.body,
              minHeight: 46,
            }}
          />
          {!online ? <T tone="need">{say('{0} is offline, so the message was not sent.', { 0: card.host })}</T> : null}
          <Button
            title={say('Send')}
            disabled={busy || !reply.trim() || !online}
            onPress={() =>
              run(
                () => store.invoke(computerId, 'agent.submit', card.sessionId!, reply.trim(), 'queue'),
                () => {
                  setReply('')
                  setSheet(null)
                },
              )
            }
          />
        </View>
      </Sheet>
      <Sheet open={sheet === 'change'} onClose={() => setSheet(null)} title={say('Change')}>
        <SheetGroup title={say('Project')}>
          {projects.map((project) => (
            <SheetOption
              key={project.id}
              title={project.name}
              selected={project.id === card.project.id}
              disabled={busy}
              onPress={() => project.id !== card.project.id && change({ projectId: project.id })}
            />
          ))}
        </SheetGroup>
        {settings ? (
          <SheetGroup title={say('Access')}>
            {ACCESS.map((access) => (
              <SheetOption
                key={access}
                title={say(ACCESS_LABELS[access])}
                selected={access === settings.access}
                disabled={busy}
                onPress={() => access !== settings.access && change({ settings: { ...settings, access } })}
              />
            ))}
          </SheetGroup>
        ) : null}
      </Sheet>
    </Card>
  )
}
