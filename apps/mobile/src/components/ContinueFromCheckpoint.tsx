import { useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import type { CheckpointCopy } from '@ramu/shared/continuation'
import { CloudOff } from '../icons'
import { useSay } from '../i18n'
import { useContinuable } from '../runtime/needsYouWaiting'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import type { Chat } from '../runtime/types'
import { font, space } from '../theme'
import { useOpenThread } from './paneContext'
import { T, tap } from './ui'
import { ActivityPill } from './ActivityPill'

export function useLost() {
  const say = useSay()
  return (copy: CheckpointCopy) =>
    say('Continues from the checkpoint at {0}; work on {1} after it is lost.', {
      0: new Date(copy.checkpointAt).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
      1: copy.hostName,
    })
}

/** Starts the thread again on `host` from its checkpoint, opening the new thread once it starts. */
function useContinueOn(copy: CheckpointCopy, done: () => void) {
  const store = useStore()
  const openThread = useOpenThread()
  const [busy, setBusy] = useState(false)
  const start = (host: string) => {
    tap()
    setBusy(true)
    void store
      .invoke(host, 'threads.continueFromCheckpoint', copy.taskId)
      .then(async (started) => {
        await store.refresh(host).catch(() => {})
        done()
        openThread(store.resolveChat(host, started.taskId))
      })
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false))
  }
  return { busy, start }
}

/** **Continue on ‹host›** for each online host that can, opening the new thread once it starts. */
export function ContinueActions({ copy, hosts, done }: { copy: CheckpointCopy; hosts: string[]; done: () => void }) {
  const say = useSay()
  const store = useStore()
  const { busy, start } = useContinueOn(copy, done)
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.l }}>
      {hosts.map((host) => {
        const pc = store.computers.find((computer) => computer.id === host)
        const disabled = busy || pc?.access === 'viewer'
        return (
          <Pressable
            key={host}
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            disabled={disabled}
            hitSlop={8}
            onPress={() => start(host)}
            style={{ minHeight: 32, justifyContent: 'center', opacity: disabled ? 0.5 : 1 }}
          >
            <T size={font.control} weight="600" tone="accent">
              {say('Continue on {0}', { 0: pc?.name ?? host })}
            </T>
          </Pressable>
        )
      })}
    </View>
  )
}

/**
 * In a thread whose host is offline, a chip in the composer's row: Continue on ‹host›. Tapping it says what continuing
 * loses before it starts, and offers each host that can.
 */
export function CheckpointNotice({ chat }: { chat: Chat }) {
  const store = useStore()
  const offline = !store.isOnline(chat.computerId)
  const { entries, reload } = useContinuable({ taskId: chat.taskId })
  const offer = offline ? entries[0] : undefined
  if (!offer) return null
  return <CheckpointChip copy={offer.copy} hosts={offer.hosts} done={reload} />
}

function CheckpointChip({ copy, hosts, done }: { copy: CheckpointCopy; hosts: string[]; done: () => void }) {
  const say = useSay()
  const store = useStore()
  const lost = useLost()
  const { busy, start } = useContinueOn(copy, done)
  const usable = hosts.filter((host) => store.computers.find((pc) => pc.id === host)?.access !== 'viewer')
  const name = (host: string) => store.computers.find((pc) => pc.id === host)?.name ?? host
  const label = hosts.length === 1 ? say('Continue on {0}', { 0: name(hosts[0]!) }) : say('Continue on another host')
  return (
    <ActivityPill
      icon={CloudOff}
      label={label}
      tone="off"
      onPress={
        busy || !usable.length
          ? undefined
          : () =>
              Alert.alert(label, lost(copy), [
                ...usable.map((host) => ({
                  text: say('Continue on {0}', { 0: name(host) }),
                  onPress: () => start(host),
                })),
                { text: say('Cancel'), style: 'cancel' as const },
              ])
      }
    />
  )
}
