import { useEffect, useState } from 'react'
import { Alert, Pressable, ScrollView, View } from 'react-native'
import { memorySize, type ResourceSnapshot } from '@ramu/shared/resources'
import { shortHostName } from '@ramu/shared/hostLabel'
import {
  preselected,
  selectedBytes,
  STORAGE_CATEGORIES,
  STORAGE_CATEGORY_LABEL,
  type StorageSnapshot,
} from '@ramu/shared/storage'
import { failed } from '../runtime/feedback'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { font, radius, space, useTheme } from '../theme'
import { StatusGlyph } from './StatusGlyph'
import { ConnectionDot, T, tap } from './ui'

/** Work reads its hosts less often than the Resources sheet, since the tab can stay open all day. */
const POLL_MS = 15_000

/** One host's figures for Work's host cards, once read. */
interface HostFigures {
  resources?: ResourceSnapshot
  storage?: StorageSnapshot
}

/** Each online host this phone may manage, with its resources and disk, read while `active`. */
function useHostFigures(active: boolean): Record<string, HostFigures> {
  const store = useStore()
  const key = store.computers
    .filter((pc) => pc.status === 'online' && pc.access !== 'viewer')
    .map((pc) => pc.id)
    .join(',')
  const [figures, setFigures] = useState<Record<string, HostFigures>>({})
  useEffect(() => {
    if (!active || !key) return
    const read = () => {
      for (const id of key.split(',')) {
        void store
          .invoke(id, 'resources.snapshot')
          .then((resources) => setFigures((current) => ({ ...current, [id]: { ...current[id], resources } })))
          .catch(() => {})
        void store
          .invoke(id, 'storage.snapshot')
          .then((storage) => setFigures((current) => ({ ...current, [id]: { ...current[id], storage } })))
          .catch(() => {})
      }
    }
    read()
    const timer = setInterval(read, POLL_MS)
    return () => clearInterval(timer)
  }, [active, key, store.invoke]) // eslint-disable-line react-hooks/exhaustive-deps -- `invoke` is the only part of the store read here
  return figures
}

/**
 * Work's strip of host cards above its threads: each host with its room for agents and, when its disk runs low, the
 * space left in amber. A card opens the Hosts segment, which has the full figures and Free up space.
 */
export function HostCards({ active, onOpen }: { active: boolean; onOpen: () => void }) {
  const store = useStore()
  const figures = useHostFigures(active)
  if (!store.computers.length) return null
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: space.l, paddingTop: space.m, gap: space.s }}
    >
      {store.computers.map((pc) => (
        <HostCard key={pc.id} name={pc.name} status={pc.status} figures={figures[pc.id]} onPress={onOpen} />
      ))}
    </ScrollView>
  )
}

function HostCard({
  name,
  status,
  figures,
  onPress,
}: {
  name: string
  status: Parameters<typeof ConnectionDot>[0]['status']
  figures?: HostFigures
  onPress: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const room = figures?.resources?.room
  const memory = figures?.resources?.memory
  const disk = figures?.storage?.disk
  const low = !!figures?.storage?.low
  const line =
    low && disk
      ? say('{0} free · Free up', { 0: memorySize(disk.freeBytes) })
      : memory
        ? say('{0} of {1} memory', {
            0: memorySize(memory.totalBytes - memory.availableBytes),
            1: memorySize(memory.totalBytes),
          })
        : ''
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[shortHostName(name), line].filter(Boolean).join(', ')}
      onPress={() => {
        tap()
        onPress()
      }}
      style={({ pressed }) => ({
        width: 200,
        gap: 6,
        paddingHorizontal: space.m,
        paddingVertical: 10,
        borderRadius: radius.m + 2,
        backgroundColor: c.raised2,
        borderWidth: 0.5,
        borderColor: c.line,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <ConnectionDot status={status} size={6} />
        <T size={font.body - 1} weight="600" numberOfLines={1} style={{ flex: 1 }}>
          {shortHostName(name)}
        </T>
        {low ? <StatusGlyph status="needs-you" label={say('Low disk')} /> : null}
      </View>
      {room ? (
        <>
          <View style={{ flexDirection: 'row' }}>
            <T size={font.caption + 0.5} tone="text2" style={{ flex: 1 }}>
              {say('Agents')}
            </T>
            <T size={font.caption + 0.5} weight="500" style={{ fontVariant: ['tabular-nums'] }}>
              {say('{0} of {1}', { 0: Math.round(room.used * 10) / 10, 1: room.limit })}
            </T>
          </View>
          <Track parts={[{ share: room.used / Math.max(room.limit, room.used, 1), color: c.run }]} />
        </>
      ) : null}
      {line ? (
        <T size={font.caption + 0.5} tone={low ? 'need' : 'text2'} numberOfLines={1}>
          {line}
        </T>
      ) : null}
    </Pressable>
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
 * The host's disk and what Ramu holds on it, as the desktop's Storage shows it: free space with a low-disk warning,
 * Ramu's use by kind, and Free up space, which removes only what is safe to remove: never work that is not pushed.
 */
export function HostStorage({ hostId }: { hostId: string }) {
  const say = useSay()
  const store = useStore()
  const { c } = useTheme()
  const [data, setData] = useState<StorageSnapshot | null>(null)
  const [freeing, setFreeing] = useState(false)
  const [round, setRound] = useState(0)
  useEffect(() => {
    let live = true
    const read = () =>
      void store
        .invoke(hostId, 'storage.snapshot')
        .then((snapshot) => live && setData(snapshot))
        .catch(() => {})
    read()
    const timer = setInterval(read, POLL_MS)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [hostId, round, store.invoke]) // eslint-disable-line react-hooks/exhaustive-deps -- `invoke` is the only part of the store read here
  const disk = data?.disk
  if (!data || !disk) return null
  const used = disk.totalBytes - disk.freeBytes
  const ramu = Math.min(data.ramuBytes, used)
  const safe = preselected(data.items)
  const safeBytes = selectedBytes(data.items, safe)
  const free = () =>
    Alert.alert(
      say('Free up space'),
      say('Removes {0} that Ramu can make again or no longer needs. Work that is not pushed stays.', {
        0: memorySize(safeBytes),
      }),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('Remove {0}', { 0: memorySize(safeBytes) }),
          style: 'destructive',
          onPress: () => {
            setFreeing(true)
            void store
              .invoke(hostId, 'storage.free', safe, [])
              .then(() => setRound((value) => value + 1), failed)
              .finally(() => setFreeing(false))
          },
        },
      ],
    )
  return (
    <View style={{ gap: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
        <T size={font.caption} weight="600" tone="text2" accessibilityRole="header" style={{ flex: 1 }}>
          {say('Storage')}
        </T>
        <T size={font.control} weight="600" tone={data.low ? 'need' : 'text'} style={{ fontVariant: ['tabular-nums'] }}>
          {say('{0} free', { 0: memorySize(disk.freeBytes) })}
        </T>
        <T size={font.caption} tone="text2">
          {say('of {0}', { 0: memorySize(disk.totalBytes) })}
        </T>
      </View>
      <Track
        parts={[
          { share: ramu / disk.totalBytes, color: c.accent },
          { share: (used - ramu) / disk.totalBytes, color: data.low ? c.need : c.line2 },
        ]}
      />
      {STORAGE_CATEGORIES.filter((category) => (data.totals[category] ?? 0) > 0).map((category) => (
        <View key={category} style={{ flexDirection: 'row' }}>
          <T size={font.caption} tone="text2" numberOfLines={1} style={{ flex: 1 }}>
            {say(STORAGE_CATEGORY_LABEL[category])}
          </T>
          <T size={font.caption} style={{ fontVariant: ['tabular-nums'] }}>
            {memorySize(data.totals[category] ?? 0)}
          </T>
        </View>
      ))}
      {data.low || safeBytes > 0 ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          {data.low ? <StatusGlyph status="needs-you" label={null} /> : null}
          <T size={font.caption} tone={data.low ? 'need' : 'text2'} style={{ flex: 1 }}>
            {data.low ? (data.critical ? say('Disk nearly full') : say('Low disk')) : ''}
          </T>
          {safeBytes > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: freeing }}
              disabled={freeing}
              hitSlop={8}
              onPress={() => {
                tap()
                free()
              }}
              style={({ pressed }) => ({
                paddingHorizontal: space.m,
                paddingVertical: 6,
                borderRadius: radius.chip,
                backgroundColor: c.hover,
                opacity: freeing ? 0.5 : pressed ? 0.7 : 1,
              })}
            >
              <T size={font.caption} weight="600">
                {freeing ? say('Removing…') : say('Free up space')}
              </T>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}
