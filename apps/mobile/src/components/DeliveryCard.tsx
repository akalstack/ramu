import { useEffect, useRef, useState } from 'react'
import { Alert, Linking, View } from 'react-native'
import { useRouter } from 'expo-router'
import {
  DELIVERY_TITLES,
  DEPLOY_TITLES,
  checksStage,
  deliveryLines,
  deliveryOutcome,
  deployPhase,
  type DeliveryLine,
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
import { Spinner } from './Spinner'
import { Button, T, Toggle } from './ui'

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
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const outcome = deliveryOutcome(entries)
  const failed = outcome === 'returned' || outcome === 'failed' || outcome === 'blocked'
  const liveChat =
    computerId && taskId
      ? store.chats.find((candidate) => candidate.computerId === computerId && candidate.taskId === taskId)
      : undefined
  const commandHold = outcome === 'running' && liveChat?.hold?.kind === 'command' ? liveChat.hold : null
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!commandHold?.since) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(timer)
  }, [commandHold?.since])
  const checks = checksStage(entries)
  // Once landed, its deploy stages are what the card is doing, as on the desktop.
  const deploying = outcome === 'landed' ? deployPhase(entries) : null
  const title = deploying ? DEPLOY_TITLES[deploying] : DELIVERY_TITLES[outcome]
  const lines = deliveryLines(entries)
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
        <GitMerge size={14} color={failed || deploying === 'failed' ? c.bad : c.text2} />
        <T size={font.caption} weight="600" tone={failed || deploying === 'failed' ? 'bad' : 'text2'}>
          {say(title)}
        </T>
      </View>
      {lines.map((line, index) => (
        <View key={index} style={{ gap: 2 }}>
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
          {line.deploy && computerId && taskId ? (
            <DeployButtons
              line={line}
              busy={busy}
              canRollBack={index === lastLive}
              onDeploy={(control) => act({ action: 'deploy', stage: line.deploy!.stage, do: control })}
            />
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
      ))}
      {commandHold ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <Clock size={12} color={c.text2} />
          <T size={font.caption} tone="text2" style={{ flex: 1 }}>
            {holdWaitText(commandHold, say, now).line}
          </T>
        </View>
      ) : null}
      {computerId && taskId && checks ? (
        <ChecksSetup
          stage={checks}
          act={(action) =>
            store
              .invoke(computerId, 'threads.deliveryAction', taskId, action)
              .then(() => {})
              .catch((error: unknown) => showError(error as string))
          }
        />
      ) : null}
      {computerId && taskId && (outcome === 'failed' || outcome === 'blocked') ? (
        <View style={{ flexDirection: 'row', gap: space.s, marginTop: space.xs }}>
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
        </View>
      ) : null}
      {computerId && taskId && (outcome === 'running' || failed) ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, marginTop: space.xs }}>
          {outcome === 'running' && !checks && entries.at(-1)?.step !== 'fixing' ? (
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
            kind="secondary"
            icon={FileDiff}
            title={say('Preview landing')}
            onPress={() => setPreviewing(true)}
          />
          {projectId ? <ReviewSwitch hostId={computerId} projectId={projectId} /> : null}
        </View>
      ) : null}
      {computerId && taskId ? (
        <LandingPreviewSheet
          hostId={computerId}
          target={{ threadId: taskId }}
          open={previewing}
          onClose={() => setPreviewing(false)}
        />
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
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, marginLeft: 'auto' }}>
      <T size={font.caption} tone="text2">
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
