import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, TextInput, View } from 'react-native'
import { ACCESS_LABELS } from '@ramu/shared/accessLabels'
import { holdStatus } from '@ramu/shared/chat/threadStatus'
import type { QuickOutcome } from '@ramu/shared/chat/goalHistory'
import type { AgentSettings, StartedThread, TaskStatus, ThreadInputRequest } from '@ramu/shared/types'
import {
  WORK_GOAL_LABELS,
  cardGlyph,
  cardProgress,
  checkSummary,
  threadCardAction,
  type WorkCard,
  type WorkCardAnswer,
  type WorkCheckVerdict,
} from '@ramu/shared/workCards'
import { ChevronRight, Ellipsis, ListChecks, MessageSquare, Play, Square, SquareTerminal, Target } from '../icons'
import { ago, useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import type { Chat } from '../runtime/types'
import { choiceReply, stripAskMode } from '../runtime/stripAsk'
import { font, radius, space, useTheme } from '../theme'
import { InputRequests } from './InputRequests'
import { SheetGroup, SheetOption } from './SheetOptions'
import { useOpenThread } from './paneContext'
import { Button, Card, IconButton, Sheet, T } from './ui'
import { StatusGlyph } from './StatusGlyph'

/** The strip's lines are one fixed height, so the strip never grows (DIRECTION.md change #5). */
const STRIP_LINE = 30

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
  const { c } = useTheme()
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
    <Card style={{ borderWidth: StyleSheet.hairlineWidth, borderColor: c.line2 }}>
      <View
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.m, minHeight: 48 }}
      >
        <StatusGlyph status={thread.error ? 'failed' : 'idle'} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T size={font.control} weight="600" numberOfLines={1}>
            {thread.title}
          </T>
          <T size={font.caption} tone="text2" numberOfLines={1}>
            {[thread.host, thread.projectName].filter(Boolean).join(' · ')}
          </T>
        </View>
      </View>
      <View style={{ height: 2, backgroundColor: c.line }} />
      <StripLine>
        <T size={font.caption} tone={thread.error ? 'bad' : 'text2'} numberOfLines={1} style={{ flex: 1 }}>
          {note}
        </T>
      </StripLine>
    </Card>
  )
}

/** One thread's live strip, acting on the host it runs on. */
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
  const settings = card.settings
  const glyph = cardGlyph({
    state: status,
    working,
    waiting: live ? (live.inputSummary ?? null) : card.waiting,
    goal: card.goal,
  })
  const progress = cardProgress(card)
  const where = [card.host, card.project.name || say('No project')].join(' · ')
  // Waiting its turn on the screen or for room says more than the stored state, in the line the step would use.
  const waitLine = hold ? say(holdStatus(hold).full, holdStatus(hold).values) : null
  const requests = card.waiting?.requests ?? []
  const open = () => openThread(store.resolveChat(computerId, card.taskId))
  return (
    <Card style={{ borderWidth: StyleSheet.hairlineWidth, borderColor: c.line2 }}>
      <View
        accessibilityLabel={`${card.job}, ${say(STATE[status])}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingLeft: space.m, minHeight: 48 }}
      >
        <StatusGlyph status={glyph} />
        <Pressable accessibilityRole="button" onPress={open} style={{ flex: 1, minWidth: 0, paddingVertical: space.s }}>
          <T size={font.control} weight="600" numberOfLines={1}>
            {card.job}
          </T>
          <T size={font.caption} tone="text2" numberOfLines={1}>
            {card.lastActiveAt ? `${where} · ${ago(card.lastActiveAt)}` : where}
          </T>
        </Pressable>
        {card.sessionId && card.state !== 'archived' && writable ? (
          <IconButton
            icon={MessageSquare}
            label={say('Reply')}
            size={32}
            disabled={busy}
            onPress={() => setSheet('reply')}
          />
        ) : null}
        {action === 'start' && writable ? (
          <IconButton
            icon={Play}
            label={say(hold?.kind === 'room' && hold.next ? 'Continue now' : 'Start now')}
            size={32}
            disabled={busy}
            onPress={() => run(() => store.invoke(computerId, 'threads.startNow', card.taskId))}
          />
        ) : working && card.sessionId && writable ? (
          <IconButton
            icon={Square}
            label={say('Stop')}
            size={32}
            disabled={busy}
            onPress={() => run(() => store.invoke(computerId, 'agent.interrupt', card.sessionId!))}
          />
        ) : null}
        {card.changeable && writable ? (
          <IconButton
            icon={Ellipsis}
            label={say('Change')}
            size={32}
            disabled={busy}
            onPress={() => setSheet('change')}
          />
        ) : null}
        <IconButton
          icon={ChevronRight}
          label={say('Open')}
          size={32}
          onPress={open}
          style={{ marginRight: space.xs }}
        />
      </View>
      {/* The hairline only says what something measured: the goal's turns, or the checks that passed. It never moves on its own. */}
      <View style={{ height: 2, backgroundColor: c.line }}>
        {progress !== null ? (
          <View
            style={{
              height: 2,
              width: `${Math.round(progress * 100)}%`,
              backgroundColor: glyph === 'done' ? c.ok : c.run,
            }}
          />
        ) : null}
      </View>
      {card.goal ? (
        <StripLine>
          <Target
            size={13}
            color={
              card.goal.status === 'blocked' || card.goal.status === 'turn-limit' || card.goal.checked === false
                ? c.need
                : card.goal.status === 'completed'
                  ? c.ok
                  : c.text2
            }
          />
          <T size={font.caption} weight="500">
            {say('Goal')}
          </T>
          <T size={font.caption} tone="text2" numberOfLines={1} style={{ flex: 1 }}>
            {card.goal.objective}
          </T>
          {card.goal.status !== 'active' || (card.goal.turns !== undefined && card.goal.turns > 0) ? (
            <T
              size={font.caption}
              tone={card.goal.status === 'blocked' || card.goal.status === 'turn-limit' ? 'need' : 'text3'}
              style={{ fontVariant: ['tabular-nums'] }}
            >
              {card.goal.status === 'active'
                ? say('turn {0}', { 0: card.goal.turns! })
                : say(WORK_GOAL_LABELS[card.goal.status])}
            </T>
          ) : null}
        </StripLine>
      ) : null}
      {working && card.step ? (
        <StripLine>
          <SquareTerminal size={13} color={c.text2} />
          <T size={font.caption} weight="500">
            {say(card.step.label)}
          </T>
          {card.step.detail ? (
            <T size={font.caption} mono tone="text2" numberOfLines={1} style={{ flex: 1 }}>
              {card.step.detail}
            </T>
          ) : null}
        </StripLine>
      ) : waitLine ? (
        <StripLine>
          <StatusGlyph status="idle" size={13} label={null} />
          <T size={font.caption} tone="text2" numberOfLines={1} style={{ flex: 1 }}>
            {waitLine}
          </T>
        </StripLine>
      ) : null}
      {card.checks.length > 0 || card.goal?.quick || card.unobserved.length ? (
        <StripLine>
          <ListChecks size={13} color={c.text2} />
          <T size={font.caption} weight="500">
            {say('Checks')}
          </T>
          <T size={font.caption} numberOfLines={1} style={{ flex: 1 }}>
            {checkSummary(card.checks).map((part, index) => (
              <T key={part.verdict} size={font.caption} style={{ color: tone(part.verdict) }}>
                {index > 0 ? '  ' : ''}
                {say(part.label, { 0: part.count })}
              </T>
            ))}
            {card.goal?.quick ? (
              <T size={font.caption} tone="text2">
                {card.checks.length ? '  ' : ''}
                {say('Quick check: {0} · {1}', {
                  '0': say(QUICK_OUTCOME[card.goal.quick.outcome.kind]),
                  '1': ago(card.goal.quick.at),
                })}
              </T>
            ) : null}
            {card.unobserved.length ? (
              <T size={font.caption} tone="need">
                {'  '}
                {say('{0} not seen by the host', { 0: card.unobserved.length })}
              </T>
            ) : null}
          </T>
          {settings?.model ? (
            <T size={font.caption} tone="text3" numberOfLines={1} style={{ flexShrink: 1, maxWidth: '35%' }}>
              {[settings.model, say(ACCESS_LABELS[settings.access])].join(' · ')}
            </T>
          ) : null}
        </StripLine>
      ) : null}
      {requests.length ? (
        <StripAsk
          requests={requests}
          computerId={computerId}
          live={live}
          writable={writable}
          onOpen={open}
          onReply={() => setSheet('reply')}
        />
      ) : null}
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

/** One of the strip's fixed lines: one row tall, whatever it says. */
function StripLine({ children }: { children: ReactNode }) {
  const { c } = useTheme()
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.s,
        height: STRIP_LINE,
        paddingHorizontal: space.m,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: c.line,
      }}
    >
      {children}
    </View>
  )
}

/**
 * What the thread waits on, answered from the strip as the thread answers it (DIRECTION.md change #4): a single question
 * with a few choices gets one button per choice, sending the same reply the thread view sends. An approval or a fuller
 * form shows the thread's own request card, once the phone has the thread; until then it opens the thread.
 */
function StripAsk({
  requests,
  computerId,
  live,
  writable,
  onOpen,
  onReply,
}: {
  requests: ThreadInputRequest[]
  computerId: string
  live: Chat | undefined
  writable: boolean
  onOpen: () => void
  onReply: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const [busy, setBusy] = useState<string | null>(null)
  const mode = stripAskMode(requests, { haveThread: !!live, writable })
  const first = requests[0]!
  if (mode === 'card' && live) return <InputRequests chat={live} />
  const answer = (request: ThreadInputRequest, option: string) => {
    const reply = choiceReply(request, option)
    if (!reply || busy) return
    setBusy(request.requestId)
    void store
      .invoke(computerId, 'agent.replyQuestion', ...reply)
      .catch((reason: unknown) => showError(errorText(reason)))
      .finally(() => setBusy(null))
  }
  return (
    <View
      style={{
        paddingHorizontal: space.m,
        paddingVertical: space.s,
        gap: space.s,
        backgroundColor: c.needWash,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: c.line,
      }}
    >
      <T size={font.caption} numberOfLines={2}>
        <T size={font.caption} weight="600" tone="need">
          {say(first.kind === 'approval' ? 'Approve' : 'Asks')}
        </T>
        {'  '}
        {first.title}
      </T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
        {mode === 'choices'
          ? first.choices!.options.map((option) => (
              <Button
                key={option}
                kind="secondary"
                title={option}
                disabled={busy !== null}
                onPress={() => answer(first, option)}
              />
            ))
          : null}
        {mode === 'choices' ? <Button kind="ghost" title={say('Reply')} onPress={onReply} /> : null}
        {mode === 'open' ? <Button kind="secondary" title={say('Open thread to answer')} onPress={onOpen} /> : null}
        {requests.length > 1 ? (
          <Button kind="ghost" title={say('+{0} more', { 0: requests.length - 1 })} onPress={onOpen} />
        ) : null}
      </View>
    </View>
  )
}
