import { useEffect, useState } from 'react'
import { Alert, View } from 'react-native'
import { memorySize } from '@ramu/shared/resources'
import {
  freedSummary,
  preselected,
  selectedBytes,
  scratchpadItemName,
  STORAGE_UNDO_GROUP,
  storageBreakdown,
  type StorageSnapshot,
} from '@ramu/shared/storage'
import { failed } from '../runtime/feedback'
import { showToast } from '../runtime/toast'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { font, space, useTheme } from '../theme'
import { StatusGlyph } from './StatusGlyph'
import { Button, Sheet, T } from './ui'
import { Spinner } from './Spinner'
import { safeToFree, showable, watchStorage } from '../runtime/storageFree'
import { unknownCall } from '../runtime/mediaCopy'

/** Hosts reads its disk less often than the Resources sheet, since the tab can stay open all day. */
const POLL_MS = 15_000

type Say = ReturnType<typeof useSay>

/** Removing cannot be taken back, so it asks once with how much goes. */
function confirmFree(say: Say, bytes: number, onConfirm: () => void) {
  Alert.alert(
    say('Free up space'),
    say('Removes {0} that Ramu can make again or no longer needs. Work that is not pushed stays.', {
      0: memorySize(bytes),
    }),
    [
      { text: say('Cancel'), style: 'cancel' },
      { text: say('Remove {0}', { 0: memorySize(bytes) }), style: 'destructive', onPress: onConfirm },
    ],
  )
}

/** Removes the offered items on the host, which keeps any that stopped being safe, and says what it did. */
function useFree(hostId: string) {
  const say = useSay()
  const store = useStore()
  return (ids: string[], checksOnFree: boolean) =>
    store
      // An older host takes no third argument; its figures were measured just now.
      .invoke(hostId, 'storage.free', ids, [], ...(checksOnFree ? ([ids] as const) : ([] as const)))
      .then((result) => showToast(freedSummary(result, say)), failed)
}

/** Settings → Cleanup's Clean up now: the same preview as Free up space, on the page's host. */
export function CleanUpNow({ hostId, disabled }: { hostId: string; disabled?: boolean }) {
  const say = useSay()
  const remove = useFree(hostId)
  const [open, setOpen] = useState(false)
  const free = (ids: string[], bytes: number, checksOnFree: boolean) =>
    confirmFree(say, bytes, () => {
      setOpen(false)
      void remove(ids, checksOnFree)
    })
  return (
    <View style={{ paddingHorizontal: space.l, paddingTop: space.m, gap: space.s }}>
      <Button kind="secondary" title={say('Clean up now')} disabled={disabled} onPress={() => setOpen(true)} />
      <T size={font.caption} tone="text2">
        {say('Shows what is safe to remove and the space freed, then asks first.')}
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
 * The host's disk and what Ramu holds on it, as the desktop's Storage shows it: free space with a low-disk warning,
 * Ramu's use by kind, and Free up space, which removes only what is safe to remove: never work that is not pushed.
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
  const remove = useFree(hostId)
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
  }, [hostId, round, refreshKey, store.invoke]) // eslint-disable-line react-hooks/exhaustive-deps -- `invoke` is the only part of the store read here
  const disk = data?.disk
  if (!data || !disk) return null
  const used = disk.totalBytes - disk.freeBytes
  const ramu = Math.min(data.ramuBytes, used)
  const safe = preselected(data.items)
  const safeBytes = selectedBytes(data.items, safe)
  const free = (ids: string[], bytes: number, checksOnFree: boolean) =>
    confirmFree(say, bytes, () => {
      setSizing(false)
      setFreeing(true)
      void remove(ids, checksOnFree).finally(() => {
        setFreeing(false)
        setRound((value) => value + 1)
      })
    })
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
      {storageBreakdown(data).map((row) => (
        <View key={row.key} style={{ flexDirection: 'row' }}>
          <T size={font.caption} tone="text2" numberOfLines={1} style={{ flex: 1 }}>
            {say(row.label)}
          </T>
          <T size={font.caption} style={{ fontVariant: ['tabular-nums'] }}>
            {memorySize(row.bytes)}
          </T>
        </View>
      ))}
      {data.low || (canAct && safeBytes > 0) ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          {data.low ? <StatusGlyph status="needs-you" label={null} /> : null}
          <T size={font.caption} tone={data.low ? 'need' : 'text2'} style={{ flex: 1 }}>
            {data.low ? (data.critical ? say('Disk nearly full') : say('Low disk')) : ''}
          </T>
          {canAct && (safeBytes > 0 || data.low) ? (
            <Button
              kind="secondary"
              size="sm"
              title={freeing ? say('Removing…') : say('Free up space')}
              busy={freeing}
              onPress={() => setSizing(true)}
            />
          ) : null}
        </View>
      ) : null}
      <Sheet open={sizing} onClose={() => setSizing(false)} title={say('Free up space')}>
        {sizing ? <FreeSpace hostId={hostId} held={data} onFree={free} /> : null}
      </Sheet>
    </View>
  )
}

/**
 * Free up space's sheet: the host's last figures at once, measured again behind them when old, listing only what is
 * safe to remove, grouped by what removing it does. Anything holding work not committed or pushed is never offered here,
 * and the host checks each item again before it removes it.
 */
function FreeSpace({
  hostId,
  held,
  onFree,
}: {
  hostId: string
  held?: StorageSnapshot
  onFree: (ids: string[], bytes: number, checksOnFree: boolean) => void
}) {
  const say = useSay()
  const store = useStore()
  // With the figures goes the order their rows are in, which newer figures keep.
  const [shown, setShown] = useState(() => {
    const snapshot = showable(held)
    return snapshot ? { snapshot, order: rowOrder(snapshot, []) } : null
  })
  const [problem, setProblem] = useState('')
  useEffect(
    () =>
      watchStorage(
        (method) => store.invoke(hostId, method),
        !!showable(held),
        (snapshot) => {
          setProblem('')
          setShown((current) => ({ snapshot, order: rowOrder(snapshot, current?.order ?? []) }))
        },
        (reason) =>
          setProblem(
            unknownCall(reason)
              ? say('Update Ramu on that computer to free up space.')
              : reason instanceof Error
                ? reason.message
                : String(reason),
          ),
      ),
    [hostId, store.invoke], // eslint-disable-line react-hooks/exhaustive-deps -- `held` only seeds the first draw, and `invoke` is the only part of the store read here
  )
  const measured = shown?.snapshot
  if (!measured?.measuredAt) {
    // A host whose measurement failed answers with no figures.
    const failure = problem || (measured ? say('This host cannot measure its disk use.') : '')
    return failure ? (
      <T tone="bad" style={{ paddingHorizontal: space.l, paddingBottom: space.l }} accessibilityLiveRegion="polite">
        {failure}
      </T>
    ) : (
      <View style={{ alignItems: 'center', gap: space.s, padding: space.l }}>
        <Spinner />
        <T tone="text2" accessibilityLiveRegion="polite">
          {say('Measuring…')}
        </T>
      </View>
    )
  }
  const plan = safeToFree(measured.items, shown!.order)
  return (
    <View style={{ paddingHorizontal: space.l, paddingBottom: space.l, gap: space.m }}>
      {/* One line that changes in place, so the list below does not move when the measurement ends. */}
      <T size={font.caption} tone={problem ? 'bad' : 'text2'} numberOfLines={1} accessibilityLiveRegion="polite">
        {problem || (measured.measuring ? say('Measuring again…') : say('Up to date'))}
      </T>
      {plan.ids.length ? (
        plan.groups.map((group) => (
          <View key={group.undo} style={{ gap: space.xs }}>
            <View style={{ flexDirection: 'row', gap: space.s }}>
              <T size={font.caption} weight="600" tone="text2" style={{ flex: 1 }}>
                {say(STORAGE_UNDO_GROUP[group.undo])}
              </T>
              <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
                {memorySize(group.bytes)}
              </T>
            </View>
            {group.items.slice(0, FREE_ITEMS_SHOWN).map((item) => (
              <View key={item.id} style={{ flexDirection: 'row', gap: space.s }}>
                <T size={font.control} numberOfLines={1} style={{ flex: 1 }}>
                  {(({ text, values }) =>
                    item.projectName ? `${say(text, values)} · ${item.projectName}` : say(text, values))(
                    scratchpadItemName(item) ?? { text: item.label, values: {} },
                  )}
                </T>
                <T size={font.control} style={{ fontVariant: ['tabular-nums'] }}>
                  {memorySize(item.bytes)}
                </T>
              </View>
            ))}
            {group.items.length > FREE_ITEMS_SHOWN ? (
              <T size={font.caption} tone="text2">
                {say('and {0} more', { 0: group.items.length - FREE_ITEMS_SHOWN })}
              </T>
            ) : null}
          </View>
        ))
      ) : (
        <T tone="text2">{say('Nothing is safe to remove right now.')}</T>
      )}
      {plan.asking ? (
        <T size={font.caption} tone="text2">
          {say('{0} more may hold work or be in use. Storage on the desktop asks about each.', {
            0: plan.asking,
          })}
        </T>
      ) : null}
      {plan.ids.length ? (
        <Button
          kind="destructive"
          size="lg"
          title={say('Remove {0}', { 0: memorySize(plan.bytes) })}
          onPress={() => onFree(plan.ids, plan.bytes, !!measured.checksOnFree)}
        />
      ) : null}
    </View>
  )
}

const rowOrder = (snapshot: StorageSnapshot, order: string[]) =>
  safeToFree(snapshot.items, order).groups.flatMap((group) => group.items.map((item) => item.id))

/** Items listed per group before "and N more", so a host with hundreds of caches keeps a short sheet. */
const FREE_ITEMS_SHOWN = 6
