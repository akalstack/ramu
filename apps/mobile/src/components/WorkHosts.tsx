import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { repeat } from '@ramu/shared/repeat'
import { memorySize } from '@ramu/shared/resources'
import { freedSummary, storageBreakdown, type StorageSnapshot } from '@ramu/shared/storage'
import { freeable, type FreeRequest } from '@ramu/shared/freeSpace'
import { ChevronRight } from '../icons'
import { failed } from '../runtime/feedback'
import { showToast } from '../runtime/toast'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { font, space, useTheme } from '../theme'
import { FreeSpace } from './FreeSpace'
import { Button, Sheet, T, tap } from './ui'

/** Hosts reads its disk less often than the Resources sheet, since the tab can stay open all day. */
const POLL_MS = 15_000
/** Kinds of use smaller than this are not worth a line. */
const NAMED = 50 * 1024 * 1024

/** Removes the chosen items on the host, which keeps any that stopped being safe, and says what it did. */
function useFree(hostId: string) {
  const say = useSay()
  const store = useStore()
  return ({ ids, confirmed, safe }: FreeRequest) =>
    store
      .invoke(hostId, 'storage.free', ids, confirmed, ...(safe ? ([safe] as const) : ([] as const)))
      .then((result) => showToast(freedSummary(result, say)), failed)
}

/** Settings → Cleanup's Clean up now: the same preview as Free up space, on the page's host. */
export function CleanUpNow({ hostId, disabled }: { hostId: string; disabled?: boolean }) {
  const say = useSay()
  const remove = useFree(hostId)
  const [open, setOpen] = useState(false)
  const free = (request: FreeRequest) => {
    setOpen(false)
    void remove(request)
  }
  return (
    <View style={{ paddingHorizontal: space.l, paddingTop: space.m, gap: space.s }}>
      <Button kind="secondary" title={say('Clean up now')} disabled={disabled} onPress={() => setOpen(true)} />
      <T size={font.caption} tone="text2">
        {say('Shows what can go and how much it frees.')}
      </T>
      <Sheet open={open} onClose={() => setOpen(false)} title={say('Clean up now')}>
        {open ? <FreeSpace hostId={hostId} onFree={free} /> : null}
      </Sheet>
    </View>
  )
}

/** A thin bar of coloured parts, each a share of the whole. */
function Track({ parts }: { parts: { share: number; color: string }[] }) {
  const { c } = useTheme()
  return (
    <View style={{ height: 4, borderRadius: 2, backgroundColor: c.line, overflow: 'hidden', flexDirection: 'row' }}>
      {parts.map((part, index) => (
        <View
          key={index}
          style={{
            height: '100%',
            width: `${Math.max(0, Math.min(1, part.share)) * 100}%`,
            backgroundColor: part.color,
          }}
        />
      ))}
    </View>
  )
}

/**
 * The host's disk, as the desktop's Storage shows it: how much is free, one bar, what Ramu holds behind a details line,
 * and Free up space.
 */
export function HostStorage({
  hostId,
  canAct = true,
  refreshKey = 0,
}: {
  hostId: string
  canAct?: boolean
  refreshKey?: number
}) {
  const say = useSay()
  const store = useStore()
  const { c } = useTheme()
  const [data, setData] = useState<StorageSnapshot | null>(null)
  const [freeing, setFreeing] = useState(false)
  const [sizing, setSizing] = useState(false)
  const [detailed, setDetailed] = useState(false)
  const remove = useFree(hostId)
  const [round, setRound] = useState(0)
  useEffect(() => {
    let live = true
    const read = () =>
      store.invoke(hostId, 'storage.snapshot').then((snapshot) => {
        if (live) setData(snapshot)
      })
    void read().catch(() => {})
    const stop = repeat(read, POLL_MS)
    return () => {
      live = false
      stop()
    }
  }, [hostId, round, refreshKey, store.invoke]) // eslint-disable-line react-hooks/exhaustive-deps -- `invoke` is the only part of the store read here
  const disk = data?.disk
  if (!data || !disk) return null
  const used = disk.totalBytes - disk.freeBytes
  const ramu = Math.min(data.ramuBytes, used)
  const removable = freeable(data.items).length > 0
  const totals = storageBreakdown(data).filter((row) => row.bytes >= NAMED)
  const free = (request: FreeRequest) => {
    setSizing(false)
    setFreeing(true)
    void remove(request).finally(() => {
      setFreeing(false)
      setRound((value) => value + 1)
    })
  }
  return (
    <View style={{ gap: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
        <T size={font.control} weight="500" accessibilityRole="header" style={{ flexShrink: 1 }}>
          {say('Storage')}
        </T>
        {data.low ? (
          <T size={font.caption} weight="600" tone="need" style={{ flexShrink: 1 }}>
            {data.critical ? say('Disk nearly full') : say('Low disk')}
          </T>
        ) : null}
        <T size={font.control} style={{ flex: 1, textAlign: 'right', fontVariant: ['tabular-nums'] }}>
          {say('{0} free of {1}', { 0: memorySize(disk.freeBytes), 1: memorySize(disk.totalBytes) })}
        </T>
      </View>
      <Track
        parts={[
          { share: ramu / disk.totalBytes, color: c.accent },
          { share: (used - ramu) / disk.totalBytes, color: data.low ? c.need : c.line2 },
        ]}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: detailed }}
          onPress={() => {
            tap()
            setDetailed((value) => !value)
          }}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 }}
        >
          <T size={font.caption} tone="text2" style={{ flexShrink: 1 }}>
            {say('Ramu holds {0}', { 0: memorySize(ramu) })}
          </T>
          <ChevronRight size={12} color={c.text3} style={{ transform: [{ rotate: detailed ? '90deg' : '0deg' }] }} />
        </Pressable>
        {canAct && removable ? (
          <Button
            kind="secondary"
            size="sm"
            title={freeing ? say('Removing…') : say('Free up space')}
            busy={freeing}
            onPress={() => setSizing(true)}
          />
        ) : null}
      </View>
      {detailed
        ? totals.map((row) => (
            <View key={row.key} style={{ flexDirection: 'row', gap: space.s }}>
              <T size={font.caption} tone="text2" style={{ flex: 1 }}>
                {say(row.label)}
              </T>
              <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
                {memorySize(row.bytes)}
              </T>
            </View>
          ))
        : null}
      <Sheet open={sizing} onClose={() => setSizing(false)} title={say('Free up space')}>
        {sizing ? <FreeSpace hostId={hostId} held={data} onFree={free} /> : null}
      </Sheet>
    </View>
  )
}
