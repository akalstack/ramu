import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { continuable, type CheckpointCopy } from '@ramu/shared/continuation'
import { CloudOff } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import type { Chat } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import { Section } from './NeedsYouParts'
import { useOpenThread } from './paneContext'
import { Divider, ROW_INSET, Row, T, tap } from './ui'

/**
 * Threads whose host is offline that an online host can continue from their last checkpoint, asked of every online
 * host each minute. `stuck` keeps only those that were working when their host went away.
 */
function useContinuable(options: { taskId?: string; stuck?: boolean }) {
  const store = useStore()
  const online = store.computers.filter((pc) => pc.status === 'online').map((pc) => pc.id)
  const key = online.join(',')
  const [held, setHeld] = useState<{ host: string; copies: CheckpointCopy[] }[]>([])
  const [round, setRound] = useState(0)
  useEffect(() => {
    let live = true
    const hosts = key ? key.split(',') : []
    void Promise.all(
      hosts.map(async (host) => ({
        host,
        copies: await store.invoke(host, 'threads.checkpoints').catch((): CheckpointCopy[] => []),
      })),
    ).then((next) => live && setHeld(next))
    const timer = setTimeout(() => setRound((value) => value + 1), 60_000)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [store, key, round])
  // Only a host this phone can see is offline is called that.
  const offline = (hostId: string) => store.computers.some((pc) => pc.hostId === hostId && pc.status !== 'online')
  return {
    entries: continuable(held, offline, options),
    reload: () => setRound((value) => value + 1),
  }
}

function useLost() {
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

/** **Continue on ‹host›** for each online host that can, opening the new thread once it starts. */
function ContinueActions({ copy, hosts, done }: { copy: CheckpointCopy; hosts: string[]; done: () => void }) {
  const say = useSay()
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

/** In a thread whose host is offline: what continuing loses, and where it can continue. */
export function CheckpointNotice({ chat }: { chat: Chat }) {
  const store = useStore()
  const { c } = useTheme()
  const lost = useLost()
  const offline = !store.isOnline(chat.computerId)
  const { entries, reload } = useContinuable({ taskId: chat.taskId })
  const offer = offline ? entries[0] : undefined
  if (!offer) return null
  return (
    <View style={{ gap: space.xs, paddingHorizontal: space.l, paddingVertical: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <CloudOff size={14} color={c.muted} />
        <T size={font.caption} tone="muted" style={{ flex: 1 }}>
          {lost(offer.copy)}
        </T>
      </View>
      <ContinueActions copy={offer.copy} hosts={offer.hosts} done={reload} />
    </View>
  )
}

/** Needs you: threads that were working when their host went offline, each with Continue on every host that can. */
export function StrandedThreads() {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const openThread = useOpenThread()
  const lost = useLost()
  const { entries, reload } = useContinuable({ stuck: true })
  if (!entries.length) return null
  return (
    <Section title={say('Stuck on an offline host')} count={entries.length}>
      <View>
        {entries.map(({ copy, hosts }, index) => {
          const home = store.computers.find((pc) => pc.hostId === copy.hostId)
          return (
            <View key={copy.taskId}>
              {index ? <Divider inset={ROW_INSET} /> : null}
              <Row
                onPress={home ? () => openThread(store.resolveChat(home.id, copy.taskId)) : undefined}
                style={{ paddingVertical: 11 }}
              >
                <CloudOff size={16} color={c.warn} />
                <View style={{ flex: 1 }}>
                  <T weight="500" numberOfLines={2}>
                    {copy.title}
                  </T>
                  <T size={font.caption} tone="muted" numberOfLines={3}>
                    {[say('{0} is offline', { 0: copy.hostName }), copy.projectName, lost(copy)].join(' · ')}
                  </T>
                </View>
              </Row>
              <View style={{ paddingHorizontal: space.l, paddingBottom: space.m }}>
                <ContinueActions copy={copy} hosts={hosts} done={reload} />
              </View>
            </View>
          )
        })}
      </View>
    </Section>
  )
}
