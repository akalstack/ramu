import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import type { ChoreStep, RamuChatInfo } from '@ramu/shared/types'
import { RotateCcw, Undo2 } from '../icons'
import { ago, useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space, useTheme } from '../theme'
import { ChatView } from '../app/chat/[id]/index'
import { HostChipButton, HostSheet } from './HostChip'
import { MorningBriefLine } from './MorningBrief'
import { Header, HeaderButton, Screen } from './Screen'
import { T, tap } from './ui'

/** Undo offers the newest few steps; older ones stay recoverable from the Ramu folder's trash. */
const RECENT_STEPS = 3
/** The host does not announce new chore steps, so one the chat just took shows within a few seconds. */
const STEPS_REFRESH_MS = 5_000

/**
 * Ramu's chat on one host, as the desktop's Ramu page: the host makes it on first ask (and again if it was deleted), and
 * it is a thread like any other, drawn by the thread screen with Ramu's header and the morning brief and chore steps
 * above its message box.
 */
export function RamuChat({ computerId }: { computerId: string }) {
  const say = useSay()
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const online = store.isOnline(computerId)
  const [info, setInfo] = useState<RamuChatInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [hostsOpen, setHostsOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  // The chat is read once the host answers; its thread then streams in with the host's other threads.
  const take = useCallback(
    (chat: RamuChatInfo) =>
      runtime.current
        .refresh(computerId, new Set([chat.taskId]))
        .catch(() => {})
        .then(() => setInfo(chat)),
    [computerId],
  )
  useEffect(() => {
    if (!online) return
    let alive = true
    void runtime.current
      .invoke(computerId, 'ramuChat.get')
      .then((chat) => (alive ? take(chat) : undefined))
      .catch((reason: unknown) => alive && setError(reason instanceof Error ? reason.message : String(reason)))
    return () => {
      alive = false
    }
  }, [computerId, online, take])
  const viewer = store.computers.find((pc) => pc.id === computerId)?.access === 'viewer'
  const startFresh = () => {
    if (viewer || busy) return
    tap()
    setBusy(true)
    void store
      .invoke(computerId, 'ramuChat.startFresh')
      .then(take)
      .catch((reason: unknown) => showError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setBusy(false))
  }
  const reachable = store.computers.filter((pc) => pc.status === 'online').length
  const right = (
    <>
      {viewer ? null : (
        <HeaderButton
          actionId="ramu-start-fresh"
          icon={RotateCcw}
          label={say('Start fresh')}
          systemIcon="arrow.counterclockwise"
          onPress={startFresh}
        />
      )}
      {/* A host picker only when there is a choice, as on the desktop. */}
      {reachable > 1 ? <HostChipButton compact onOpen={() => setHostsOpen(true)} /> : null}
    </>
  )
  const id = info ? store.resolveChat(computerId, info.taskId) : null
  const known = !!id && store.chats.some((chat) => chat.id === id)
  return (
    <>
      {known && info ? (
        <ChatView
          key={id}
          id={id}
          ramu={{
            right,
            above: (
              <>
                <MorningBriefLine host={computerId} />
                {viewer ? null : <ChoreSteps computerId={computerId} taskId={info.taskId} />}
              </>
            ),
          }}
        />
      ) : (
        <Screen>
          <Header back={false} align="left" title={say('Ramu')} right={right} />
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl }}>
            <T tone="muted" accessibilityRole="text" style={{ textAlign: 'center' }}>
              {!online ? say('Host is offline') : error ? error : say('Loading…')}
            </T>
          </View>
        </Screen>
      )}
      <HostSheet open={hostsOpen} onClose={() => setHostsOpen(false)} />
    </>
  )
}

/** The chat's newest chore steps not undone yet, each with Undo, so a tidy-up is one tap from reversed. */
function ChoreSteps({ computerId, taskId }: { computerId: string; taskId: string }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const [steps, setSteps] = useState<ChoreStep[]>([])
  const [undoing, setUndoing] = useState<string | null>(null)
  const read = useCallback(
    () =>
      runtime.current
        .invoke(computerId, 'chores.steps', taskId)
        .then(setSteps)
        .catch(() => {}),
    [computerId, taskId],
  )
  // Read only while the chat is on screen.
  useFocusEffect(
    useCallback(() => {
      void read()
      const timer = setInterval(() => void read(), STEPS_REFRESH_MS)
      return () => clearInterval(timer)
    }, [read]),
  )
  const recent = steps.filter((step) => !step.undone).slice(0, RECENT_STEPS)
  if (!recent.length) return null
  const undo = (step: ChoreStep) => {
    tap()
    setUndoing(step.id)
    void store
      .invoke(computerId, 'chores.undo', step.id)
      .then(read)
      .catch((reason: unknown) => showError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setUndoing(null))
  }
  return (
    <View accessibilityLabel={say('Recent chores')} style={{ paddingHorizontal: space.l, paddingBottom: space.xs }}>
      {recent.map((step) => (
        <View key={step.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 32 }}>
          <T size={font.caption} tone="soft" numberOfLines={1} style={{ flex: 1 }}>
            {step.why}
          </T>
          <T size={font.caption} tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
            {`${
              step.kind === 'trash'
                ? step.count === 1
                  ? say('1 item to the trash')
                  : say('{0} items to the trash', { 0: step.count })
                : step.count === 1
                  ? say('1 file backed up')
                  : say('{0} files backed up', { 0: step.count })
            } · ${ago(step.at)}`}
          </T>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${say('Undo')}: ${step.why}`}
            disabled={undoing !== null || !store.isOnline(computerId)}
            hitSlop={8}
            onPress={() => undo(step)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 }}
          >
            <Undo2 size={14} color={c.accent} />
            <T size={font.caption} weight="600" tone="accent">
              {say('Undo')}
            </T>
          </Pressable>
        </View>
      ))}
    </View>
  )
}
