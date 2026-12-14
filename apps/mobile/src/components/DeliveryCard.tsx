import { useEffect, useRef, useState } from 'react'
import { Alert, Linking, Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { deliveryAttempts, type DeliveryAttemptView } from '@ramu/shared/chat/deliveryAttempts'
import {
  DELIVERY_PHASES,
  DELIVERY_TITLES,
  DEPLOY_TITLES,
  checksStage,
  deliveryFailure,
  deliveryOutcome,
  deliveryPhases,
  deployPhase,
  landedSummary,
  stepDuration,
  type DeliveryFailure,
  type DeliveryLine,
  type DeliveryPhase,
} from '@ramu/shared/chat/deliveryTimeline'
import { holdWaitText } from '@ramu/shared/chat/threadStatus'
import type { DeliveryEntry } from '@ramu/shared/ship'
import type { DeliveryAction, DeployControl } from '@ramu/shared/ship'
import { PRE_LAND_REVIEW_TITLE } from '@ramu/shared/landingReview'
import {
  Check,
  CirclePause,
  CircleX,
  Clock,
  ExternalLink,
  FileDiff,
  GitMerge,
  RotateCcw,
  Square,
  TriangleAlert,
  Undo2,
  Wrench,
} from '../icons'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { useSay } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { ChecksSetup } from './ChecksSetup'
import { LandingPreviewSheet } from './LandingPreviewSheet'
import { Disclosure } from './Motion'
import { Spinner } from './Spinner'
import { Button, T, Toggle, tap } from './ui'

/**
 * A thread's delivery through its repository's line, as on the desktop: one card where it started, each finished step a
 * line and the step under way last, so the history still reads once it has landed or gone back to the thread.
 */
export function DeliveryCard({
  entries,
  computerId,
  taskId,
  projectId,
}: {
  entries: DeliveryEntry[]
  /** Where the thread runs, for Fix with agent and Retry on a failed delivery; without it the card only reads. */
  computerId?: string
  taskId?: string
  /** The thread's project on its host, for the pre-land review switch. */
  projectId?: string
}) {
  const { c } = useTheme()
  const say = useSay()
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const outcome = deliveryOutcome(entries)
  const failed = outcome === 'returned' || outcome === 'failed' || outcome === 'blocked'
  const liveChat =
    computerId && taskId
      ? store.chats.find((candidate) => candidate.computerId === computerId && candidate.taskId === taskId)
      : undefined
  const commandHold = outcome === 'running' && liveChat?.hold?.kind === 'command' ? liveChat.hold : null
  const checks = checksStage(entries)
  // Once landed, its deploy stages are what the card is doing, as on the desktop.
  const deploying = outcome === 'landed' ? deployPhase(entries) : null
  const title = deploying ? DEPLOY_TITLES[deploying] : DELIVERY_TITLES[outcome]
  // Earlier tries at landing collapse to one line each, as on the desktop, so the newest try's steps stay in view.
  const attempts = deliveryAttempts(entries)
  const latest = attempts.at(-1)
  const lines = latest?.lines ?? []
  // Only the newest live stage can be rolled back, as on the desktop.
  const lastLive = lines.findLastIndex((line) => line.deploy?.state === 'live')
  const act = (action: DeliveryAction) => {
    if (!computerId || !taskId) return
    setBusy(true)
    void store
      .invoke(computerId, 'threads.deliveryAction', taskId, action)
      .catch((error: unknown) => showError(error as string))
      .finally(() => setBusy(false))
  }
  const phases = deliveryPhases(lines)
  const summary = outcome === 'landed' ? landedSummary(entries) : null
  const failure = failed ? deliveryFailure(lines) : null
  // A delivered card reads as one line until the person opens it, as on the desktop.
  const [expanded, setExpanded] = useState<boolean | null>(null)
  const open = expanded ?? !(summary && !summary.failed && deploying !== 'approval')
  const now = useNow(outcome === 'running')
  const started = entries.findLast((entry) => entry.step === 'requested' || entry.step === 'retried') ?? entries[0]
  const elapsed =
    outcome === 'running' && started
      ? now - started.at
      : (summary?.ms ?? (started && entries.length > 1 ? entries.at(-1)!.at - started.at : undefined))
  const fixing = entries.at(-1)?.step === 'fixing'
  const controls = !!computerId && !!taskId
  const tone = failed || deploying === 'failed' || summary?.failed ? 'bad' : outcome === 'landed' ? 'ok' : 'text2'
  return (
    <View
      style={{
        gap: space.xs,
        marginVertical: space.s,
        paddingHorizontal: space.m,
        paddingVertical: space.s,
        borderRadius: radius.m,
        borderWidth: 0.5,
        borderColor: c.line,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        {outcome === 'running' ? (
          <Spinner size={14} color={c.text2} />
        ) : failed ? (
          <CircleX size={14} color={c.bad} />
        ) : (
          <GitMerge size={14} color={tone === 'bad' ? c.bad : tone === 'ok' ? c.ok : c.text2} />
        )}
        <T size={font.caption} weight="600" tone={tone} style={{ flex: 1, minWidth: 0 }} numberOfLines={2}>
          {say(title)}
        </T>
        {phases.length ? <PhaseDots phases={phases} /> : null}
        {elapsed !== undefined && elapsed > 0 ? (
          <T size={font.caption} tone="text3" style={{ fontVariant: ['tabular-nums'] }}>
            {stepDuration(elapsed)}
          </T>
        ) : null}
      </View>
      {failure ? <FailureDigest failure={failure} /> : null}
      {summary ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityHint={open ? say('Hide steps') : say('Show steps')}
          hitSlop={6}
          onPress={() => {
            tap()
            setExpanded(!open)
          }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 24 }}
        >
          <T size={font.caption} tone="text2" style={{ flex: 1, minWidth: 0 }} numberOfLines={2}>
            {[
              say(summary.label, summary.values),
              ...(summary.ms ? [stepDuration(summary.ms)] : []),
              ...(summary.after ? [say(summary.after.label, summary.after.values)] : []),
            ].join(' · ')}
          </T>
          <Disclosure open={open} size={13} color={c.text2} />
        </Pressable>
      ) : null}
      {open ? (
        <>
          {attempts.slice(0, -1).map((attempt, index) => (
            <EarlierAttempt key={index} attempt={attempt} computerId={computerId} />
          ))}
          {latest?.label ? (
            <T size={font.caption} weight="600" tone="text2">
              {say(latest.label.label, latest.label.values)}
            </T>
          ) : null}
          {phases.map((phase) => (
            <PhaseRow key={phase.key} phase={phase} now={now}>
              {phase.lines.map((line) => {
                const index = lines.indexOf(line)
                return (
                  <Step
                    key={index}
                    line={line}
                    computerId={computerId}
                    deploy={
                      line.deploy && controls
                        ? {
                            busy,
                            canRollBack: index === lastLive,
                            onDeploy: (control) => act({ action: 'deploy', stage: line.deploy!.stage, do: control }),
                          }
                        : undefined
                    }
                  />
                )
              })}
            </PhaseRow>
          ))}
        </>
      ) : null}
      {commandHold ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <Clock size={12} color={c.text2} />
          <T size={font.caption} tone="text2" style={{ flex: 1 }}>
            {holdWaitText(commandHold, say, now).line}
          </T>
        </View>
      ) : null}
      {controls && checks ? (
        <ChecksSetup
          stage={checks}
          act={(action) =>
            store
              .invoke(computerId!, 'threads.deliveryAction', taskId!, action)
              .then(() => {})
              .catch((error: unknown) => showError(error as string))
          }
        />
      ) : null}
      {controls && (outcome === 'running' || failed) ? (
        // The buttons wrap and the review switch takes a line of its own, so nothing passes the card's edge on a narrow
        // phone or with large text. The first button is the card's main action.
        <View style={{ gap: space.s, marginTop: space.xs }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s }}>
            {outcome === 'failed' || outcome === 'blocked' ? (
              <>
                <Button
                  size="sm"
                  icon={Wrench}
                  title={say('Fix with agent')}
                  busy={busy}
                  onPress={() => act({ action: 'fix' })}
                />
                <Button
                  size="sm"
                  kind="secondary"
                  icon={RotateCcw}
                  title={say('Retry')}
                  disabled={busy}
                  onPress={() => act({ action: 'retry' })}
                />
              </>
            ) : null}
            {outcome === 'running' && !checks && !fixing ? (
              <Button
                size="sm"
                kind="secondary"
                icon={Square}
                title={say('Stop')}
                busy={busy}
                onPress={() => act({ action: 'stop' })}
              />
            ) : null}
            <Button
              size="sm"
              kind="ghost"
              icon={FileDiff}
              title={say('Preview landing')}
              onPress={() => setPreviewing(true)}
            />
          </View>
          {projectId ? <ReviewSwitch hostId={computerId!} projectId={projectId} /> : null}
        </View>
      ) : null}
      {controls ? (
        <LandingPreviewSheet
          hostId={computerId!}
          target={{ threadId: taskId! }}
          open={previewing}
          onClose={() => setPreviewing(false)}
        />
      ) : null}
    </View>
  )
}

/** The time now, ticking each second while `live`, for the card's elapsed time. */
function useNow(live: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!live) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [live])
  return now
}

/** Each part of the delivery as a dot, as on the desktop; parts not reached yet stay hollow. */
function PhaseDots({ phases }: { phases: DeliveryPhase[] }) {
  const { c } = useTheme()
  const say = useSay()
  const done = phases.filter((phase) => phase.state === 'done' || phase.state === 'warning').length
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={say('{0} of {1} parts done', { 0: done, 1: DELIVERY_PHASES.length })}
      style={{ flexDirection: 'row', gap: 3, flexShrink: 0 }}
    >
      {DELIVERY_PHASES.map((key) => {
        const state = phases.find((phase) => phase.key === key)?.state
        const fill =
          state === 'failed'
            ? c.bad
            : state === 'live'
              ? c.text
              : state === 'warning'
                ? c.need
                : state === 'done'
                  ? c.ok
                  : 'transparent'
        return (
          <View
            key={key}
            style={{
              width: 6,
              height: 6,
              borderRadius: 3,
              backgroundColor: fill,
              borderWidth: state ? 0 : 1,
              borderColor: c.line,
            }}
          />
        )
      })}
    </View>
  )
}

/** One part of the delivery as one line with how long it took; the part under way, or one that failed, opens. */
function PhaseRow({ phase, now, children }: { phase: DeliveryPhase; now: number; children: React.ReactNode }) {
  const { c } = useTheme()
  const say = useSay()
  const [shown, setShown] = useState<boolean | null>(null)
  const open = shown ?? (phase.state === 'live' || phase.state === 'failed')
  const live = phase.lines.findLast((line) => line.state === 'live')
  const ms = phase.end !== undefined ? phase.end - phase.at : phase.state === 'live' ? now - phase.at : undefined
  const tone =
    phase.state === 'failed' ? 'bad' : phase.state === 'warning' ? 'need' : phase.state === 'live' ? 'text' : 'text2'
  return (
    <View style={{ gap: space.xs }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        hitSlop={6}
        onPress={() => {
          tap()
          setShown(!open)
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 24 }}
      >
        {phase.state === 'live' ? (
          <Spinner size={13} color={c.text} />
        ) : phase.state === 'failed' ? (
          <CircleX size={13} color={c.bad} />
        ) : phase.state === 'warning' ? (
          <TriangleAlert size={13} color={c.need} />
        ) : (
          <Check size={13} color={c.text2} />
        )}
        <T size={font.caption} weight="600" tone={tone} style={{ flexShrink: 0, maxWidth: '60%' }} numberOfLines={1}>
          {say(phase.title)}
        </T>
        <T size={font.caption} tone="text3" style={{ flex: 1, minWidth: 0 }} numberOfLines={1}>
          {live && !open ? say(live.label, live.values) : ''}
        </T>
        {ms !== undefined && ms > 0 ? (
          <T size={font.caption} tone="text3" style={{ fontVariant: ['tabular-nums'] }}>
            {stepDuration(ms)}
          </T>
        ) : null}
        <Disclosure open={open} size={13} color={c.text2} />
      </Pressable>
      {open ? (
        <View style={{ gap: space.xs, marginLeft: 13 + space.s }}>
          {children}
          {phase.notes.map((note) => (
            <T key={note} size={font.caption} tone="text3">
              {say(note)}
            </T>
          ))}
        </View>
      ) : null}
    </View>
  )
}

/** A failure, first on the card: which step failed, the end of its log, and the files it names. */
function FailureDigest({ failure }: { failure: DeliveryFailure }) {
  const { c } = useTheme()
  const say = useSay()
  return (
    <View
      accessibilityRole="alert"
      style={{ gap: space.xs, padding: space.s, borderRadius: radius.s, backgroundColor: c.badWash }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <CircleX size={13} color={c.bad} />
        <T size={font.caption} tone="bad" style={{ flex: 1, minWidth: 0 }}>
          {say(failure.line.label, failure.line.values)}
          {failure.line.qualifier ? ` · ${failure.line.qualifier}` : ''}
        </T>
      </View>
      {failure.files.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
          {failure.files.map((file) => (
            <View
              key={file}
              style={{
                maxWidth: '100%',
                paddingHorizontal: space.s,
                paddingVertical: 2,
                borderRadius: 999,
                backgroundColor: c.fill,
              }}
            >
              <T size={font.caption} mono numberOfLines={1} ellipsizeMode="middle">
                {file}
              </T>
            </View>
          ))}
        </View>
      ) : null}
      {failure.excerpt ? (
        <T size={font.caption} tone="text3" mono numberOfLines={12} copyable>
          {failure.excerpt}
        </T>
      ) : null}
    </View>
  )
}

/** One step of the card: its words, its link, its deploy controls and the threads or files it names. */
function Step({
  line,
  computerId,
  deploy,
}: {
  line: DeliveryLine
  /** Where the thread runs, so the threads a step names open; without it they only read. */
  computerId?: string
  deploy?: { busy: boolean; canRollBack: boolean; onDeploy: (control: DeployControl) => void }
}) {
  const { c } = useTheme()
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  return (
    <View style={{ gap: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        {line.deploy?.state === 'approval' ? (
          <CirclePause size={13} color={c.text} />
        ) : line.state === 'live' ? (
          <Spinner size={13} color={c.text} />
        ) : line.state === 'failed' ? (
          <CircleX size={13} color={c.bad} />
        ) : line.state === 'warning' ? (
          <TriangleAlert size={13} color={c.need} />
        ) : (
          <Check size={13} color={c.text2} />
        )}
        <T
          size={font.caption}
          tone={
            line.state === 'failed'
              ? 'bad'
              : line.state === 'warning'
                ? 'need'
                : line.state === 'live'
                  ? 'text'
                  : 'text2'
          }
          style={{ flex: 1 }}
          numberOfLines={1}
        >
          {say(line.label, line.values)}
          {line.qualifier ? ` · ${line.qualifier}` : ''}
        </T>
        {line.cost ? (
          <T size={font.caption} tone="text3" accessibilityLabel={say('What the review cost')}>
            {line.cost}
          </T>
        ) : null}
        {line.url ? (
          <T
            size={font.caption}
            tone="accent"
            accessibilityRole="link"
            onPress={() =>
              void Linking.openURL(line.url!).catch(() => showError(say('Could not open {0}', { 0: line.url! })))
            }
          >
            {say(line.urlLabel ?? 'CI run')} <ExternalLink size={11} color={c.accent} />
          </T>
        ) : null}
      </View>
      {deploy ? (
        <DeployButtons line={line} busy={deploy.busy} canRollBack={deploy.canRollBack} onDeploy={deploy.onDeploy} />
      ) : null}
      {line.links?.length && computerId ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, marginLeft: 13 + space.s }}>
          {line.links.map((link) => (
            <T
              key={link.taskId}
              size={font.caption}
              tone="accent"
              numberOfLines={1}
              accessibilityRole="link"
              accessibilityHint={say('Open thread')}
              onPress={() =>
                router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(computerId, link.taskId) } })
              }
            >
              {link.title}
            </T>
          ))}
        </View>
      ) : line.links?.length ? (
        <T size={font.caption} tone="text3" numberOfLines={3} style={{ marginLeft: 13 + space.s }}>
          {line.links.map((link) => link.title).join('\n')}
        </T>
      ) : null}
      {line.detail ? (
        <T size={font.caption} tone="text3" mono numberOfLines={12} style={{ marginLeft: 13 + space.s }} copyable>
          {line.detail
            .split('\n')
            .map((part) => say(part))
            .join('\n')}
        </T>
      ) : null}
    </View>
  )
}

/** A try a later one replaced, as one line saying how it ended; tapping it shows its steps. */
function EarlierAttempt({ attempt, computerId }: { attempt: DeliveryAttemptView; computerId?: string }) {
  const { c } = useTheme()
  const say = useSay()
  const [open, setOpen] = useState(false)
  const label = attempt.label ? say(attempt.label.label, attempt.label.values) : ''
  const failed = attempt.outcome?.state === 'failed'
  return (
    <View style={{ gap: space.xs }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityHint={open ? say('Hide steps') : say('Show steps')}
        hitSlop={6}
        onPress={() => {
          tap()
          setOpen((value) => !value)
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 24 }}
      >
        {failed ? <CircleX size={13} color={c.bad} /> : <Check size={13} color={c.text2} />}
        <T size={font.caption} tone={failed ? 'bad' : 'text2'} style={{ flex: 1 }} numberOfLines={1}>
          {attempt.outcome
            ? say('{0}: {1}', { 0: label, 1: say(attempt.outcome.label, attempt.outcome.values) })
            : label}
        </T>
        <Disclosure open={open} size={13} color={c.text2} />
      </Pressable>
      {open ? (
        <View style={{ gap: space.xs, marginLeft: 13 + space.s }}>
          {attempt.lines.map((line, index) => (
            <Step key={index} line={line} computerId={computerId} />
          ))}
        </View>
      ) : null}
    </View>
  )
}

/** The project's pre-land review, switched on the card; hidden on a host too old to review. */
function ReviewSwitch({ hostId, projectId }: { hostId: string; projectId: string }) {
  const say = useSay()
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const [on, setOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let current = true
    runtime.current.invoke(hostId, 'ship.project', projectId).then(
      (status) => current && setOn(status.preLandReview ?? null),
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [hostId, projectId])
  if (on === null) return null
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
      <T size={font.caption} tone="text2" style={{ flex: 1, minWidth: 0 }}>
        {say(PRE_LAND_REVIEW_TITLE)}
      </T>
      <Toggle
        accessibilityLabel={say(PRE_LAND_REVIEW_TITLE)}
        value={on}
        disabled={busy}
        onValueChange={(next) => {
          setBusy(true)
          setOn(next)
          void runtime.current
            .invoke(hostId, 'ship.setPreLandReview', projectId, next)
            .then((status) => setOn(status.preLandReview ?? next))
            .catch((error: unknown) => {
              setOn(!next)
              showError(error as string)
            })
            .finally(() => setBusy(false))
        }}
      />
    </View>
  )
}

/** A deploy stage's controls on the phone: approve production, fix or retry a failure, roll back a live one. */
function DeployButtons({
  line,
  busy,
  canRollBack,
  onDeploy,
}: {
  line: DeliveryLine
  busy: boolean
  canRollBack: boolean
  onDeploy: (control: DeployControl) => void
}) {
  const say = useSay()
  const state = line.deploy?.state
  const row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: space.s, marginLeft: 13 + space.s }
  const logs = line.deploy?.logs
  const log = logs ? (
    <Button
      size="sm"
      kind="ghost"
      icon={ExternalLink}
      title={say('Provider log')}
      onPress={() => void Linking.openURL(logs).catch(() => showError(say('Could not open {0}', { 0: logs })))}
    />
  ) : null
  if (state === 'approval')
    return (
      <View style={row}>
        <Button size="sm" title={say('Deploy')} busy={busy} onPress={() => onDeploy('approve')} />
        <Button size="sm" kind="ghost" title={say('Skip')} disabled={busy} onPress={() => onDeploy('skip')} />
      </View>
    )
  if (state === 'failed')
    return (
      <View style={row}>
        <Button size="sm" icon={Wrench} title={say('Fix with agent')} busy={busy} onPress={() => onDeploy('fix')} />
        <Button
          size="sm"
          kind="secondary"
          icon={RotateCcw}
          title={say('Retry')}
          disabled={busy}
          onPress={() => onDeploy('retry')}
        />
        {log}
      </View>
    )
  if (state === 'live' && canRollBack)
    return (
      <View style={row}>
        <Button
          size="sm"
          kind="ghost"
          icon={Undo2}
          title={say('Roll back')}
          disabled={busy}
          onPress={() =>
            Alert.alert(
              say('Roll back this deploy?'),
              say(
                'The provider goes back to the deployment that was live before this one. Main keeps the landed commits.',
              ),
              [
                { text: say('Cancel'), style: 'cancel' },
                { text: say('Roll back'), style: 'destructive', onPress: () => onDeploy('rollback') },
              ],
            )
          }
        />
        {log}
      </View>
    )
  return log ? <View style={row}>{log}</View> : null
}
