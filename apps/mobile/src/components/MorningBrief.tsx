import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import {
  briefEmpty,
  type BriefAlert,
  type BriefItem,
  type BriefPart,
  type MorningBrief,
} from '@ramu/shared/morningBrief'
import { CalendarClock, ChevronRight, CircleAlert, Sparkles, Undo2, X } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { briefItemDetail, cleanupLine } from '../runtime/briefText'
import { font, space, useTheme } from '../theme'
import { useOpenThread } from './paneContext'
import { Card, Divider, ROW_INSET, Row, SectionLabel, Sheet, T, tap } from './ui'

/** The brief is read again now and then, so a card left open keeps up with what finishes and starts. */
const BRIEF_REFRESH_MS = 60_000

type HostBrief = { host: string; brief: MorningBrief }

/**
 * Today's morning brief from each of `hosts` that has one: absent before it goes out and once the person puts it away.
 * `read` asks again at once, after an action changed it.
 */
export function useMorningBriefs(hosts: readonly string[]) {
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const key = hosts.join(',')
  const [briefs, setBriefs] = useState<HostBrief[]>([])
  const read = useCallback(async () => {
    const ids = key.split(',').filter(Boolean)
    const lists = await Promise.all(
      ids.map((host) =>
        runtime.current
          .invoke(host, 'threads.brief')
          .then((brief) => (brief && !briefEmpty(brief) ? [{ host, brief }] : []))
          .catch(() => [] as HostBrief[]),
      ),
    )
    return lists.flat()
  }, [key])
  useEffect(() => {
    let alive = true
    const load = () => void read().then((next) => alive && setBriefs(next))
    load()
    const timer = setInterval(load, BRIEF_REFRESH_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [read])
  const reload = useCallback(() => void read().then(setBriefs), [read])
  return { briefs, reload }
}

/** Every host's brief as cards, as the desktop's Needs you leads with them. */
export function MorningBriefCards({ hosts }: { hosts: readonly string[] }) {
  const { briefs, reload } = useMorningBriefs(hosts)
  if (!briefs.length) return null
  return (
    <>
      {briefs.map(({ host, brief }) => (
        <MorningBriefCard
          key={`${host}:${brief.day}`}
          host={host}
          brief={brief}
          named={hosts.length > 1}
          onChanged={reload}
        />
      ))}
    </>
  )
}

/**
 * Ramu's chat keeps the brief one tap away above its message box: a line naming the brief and what it holds, which opens
 * the whole card.
 */
export function MorningBriefLine({ host }: { host: string }) {
  const say = useSay()
  const { c } = useTheme()
  const { briefs, reload } = useMorningBriefs([host])
  const [open, setOpen] = useState(false)
  const shown = briefs[0]
  if (!shown) return null
  const { brief } = shown
  const first = (
    [
      ['Needs a fix', brief.alerts.length],
      ['Waiting on you', brief.waiting.count],
      ['Finished since the last brief', brief.finished.count],
      ['Running now', brief.running.count],
      ['Today’s routines', brief.routines.length],
    ] as const
  ).find(([, count]) => count > 0)
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={say('Morning brief')}
        onPress={() => {
          tap()
          setOpen(true)
        }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          minHeight: 36,
          paddingHorizontal: space.l,
        }}
      >
        <Sparkles size={14} color={c.accent} />
        <T size={font.caption} weight="600">
          {say('Morning brief')}
        </T>
        <T size={font.caption} tone="muted" numberOfLines={1} style={{ flex: 1 }}>
          {first ? `${say(first[0])} · ${first[1]}` : ''}
        </T>
        <ChevronRight size={14} color={c.muted} />
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={say('Morning brief')}>
        <MorningBriefCard
          host={shown.host}
          brief={brief}
          named={false}
          onChanged={reload}
          onLeave={() => setOpen(false)}
        />
      </Sheet>
    </>
  )
}

/**
 * One host's brief: what waits on the person, what finished since the brief before, what is running, today's routines
 * and, once a week, what cleanup did. Every fact is the host's; nothing is written by a model.
 */
function MorningBriefCard({
  host,
  brief,
  named,
  onChanged,
  onLeave,
}: {
  host: string
  brief: MorningBrief
  named: boolean
  onChanged: () => void
  /** The card is in a sheet that closes when a row opens something. */
  onLeave?: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const router = useRouter()
  const openThread = useOpenThread()
  const computer = store.computers.find((pc) => pc.id === host)
  const writable = computer?.access !== 'viewer' && store.isOnline(host)
  const [busy, setBusy] = useState(false)
  const act = (work: () => Promise<unknown>) => {
    setBusy(true)
    void work()
      .then(onChanged, (error: unknown) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false))
  }
  const open = (item: BriefItem) => {
    onLeave?.()
    openThread(store.resolveChat(host, item.taskId))
  }
  // Fix it starts or asks a thread on the host, which then opens.
  const fix = (alert: BriefAlert) =>
    act(async () => {
      const { taskId } = await store.invoke(host, 'notices.fix', alert.id)
      if (!taskId) return
      onLeave?.()
      openThread(store.resolveChat(host, taskId))
    })
  const alertTitle = (alert: BriefAlert) =>
    alert.kind === 'check'
      ? say('Checks failed: {0}', { 0: alert.title })
      : alert.kind === 'review'
        ? say('Review requested: {0}', { 0: alert.title })
        : alert.title
  const alerts = brief.alerts.length ? (
    <View>
      <SectionLabel
        right={
          <T size={font.caption} tone="muted">
            {String(brief.alerts.length)}
          </T>
        }
      >
        {say('Needs a fix')}
      </SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {brief.alerts.map((alert, index) => (
          <View key={alert.id}>
            {index ? <Divider inset={ROW_INSET} /> : null}
            <Row accessibilityLabel={alertTitle(alert)} style={{ paddingVertical: 11 }}>
              <CircleAlert size={16} color={c.bad} />
              <View style={{ flex: 1 }}>
                <T weight="500" numberOfLines={2}>
                  {alertTitle(alert)}
                </T>
                {alert.kind === 'usage' || alert.kind === 'incident' ? (
                  <T size={font.caption} tone="muted" numberOfLines={2}>
                    {alert.body}
                  </T>
                ) : null}
              </View>
              {alert.action === 'fix' && writable ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={say('Fix it')}
                  hitSlop={8}
                  disabled={busy}
                  onPress={() => fix(alert)}
                >
                  <T size={font.caption} weight="600" tone="accent">
                    {say('Fix it')}
                  </T>
                </Pressable>
              ) : null}
            </Row>
          </View>
        ))}
      </Card>
    </View>
  ) : null
  const part = (label: string, entry: BriefPart) =>
    entry.count > 0 ? (
      <View>
        <SectionLabel
          right={
            <T size={font.caption} tone="muted">
              {String(entry.count)}
            </T>
          }
        >
          {label}
        </SectionLabel>
        <Card style={{ marginHorizontal: space.l }}>
          {entry.items.map((item, index) => (
            <View key={item.taskId}>
              {index ? <Divider inset={space.l} /> : null}
              <Row accessibilityLabel={item.title} onPress={() => open(item)} style={{ paddingVertical: 11 }}>
                <View style={{ flex: 1 }}>
                  <T weight="500" numberOfLines={1}>
                    {item.title}
                  </T>
                  <T size={font.caption} tone="muted" numberOfLines={1}>
                    {[briefItemDetail(item, say), item.project].filter(Boolean).join(' · ')}
                  </T>
                </View>
                <ChevronRight size={16} color={c.muted} />
              </Row>
            </View>
          ))}
        </Card>
        {entry.count > entry.items.length ? (
          <T size={font.caption} tone="muted" style={{ paddingHorizontal: space.xl, paddingTop: space.xs }}>
            {say('+{0} more', { 0: entry.count - entry.items.length })}
          </T>
        ) : null}
      </View>
    ) : null
  return (
    <View accessibilityLabel={say('Morning brief')} style={{ gap: space.xs, paddingBottom: space.m }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.l }}>
        <Sparkles size={16} color={c.accent} />
        <T weight="600" numberOfLines={1} style={{ flex: 1 }}>
          {named && computer ? `${say('Morning brief')} · ${computer.name}` : say('Morning brief')}
        </T>
        {writable ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={say('Dismiss')}
            hitSlop={8}
            disabled={busy}
            onPress={() => act(() => store.invoke(host, 'threads.dismissBrief', brief.day))}
          >
            <X size={16} color={c.muted} />
          </Pressable>
        ) : null}
      </View>
      {alerts}
      {part(say('Waiting on you'), brief.waiting)}
      {part(say('Finished since the last brief'), brief.finished)}
      {part(say('Running now'), brief.running)}
      {brief.routines.length ? (
        <View>
          <SectionLabel>{say('Today’s routines')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            {brief.routines.map((routine, index) => (
              <View key={routine.routineId}>
                {index ? <Divider inset={ROW_INSET} /> : null}
                <Row
                  accessibilityLabel={routine.name}
                  onPress={() => {
                    onLeave?.()
                    router.push({ pathname: '/routines/[id]', params: { id: routine.routineId, computer: host } })
                  }}
                  style={{ paddingVertical: 11 }}
                >
                  <CalendarClock size={16} color={c.soft} />
                  <T weight="500" numberOfLines={1} style={{ flex: 1 }}>
                    {routine.name}
                  </T>
                  <T size={font.caption} tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
                    {new Date(routine.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                  </T>
                </Row>
              </View>
            ))}
          </Card>
        </View>
      ) : null}
      {brief.cleanup ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.m,
            paddingHorizontal: space.xl,
            paddingTop: space.s,
          }}
        >
          <T size={font.caption} tone="muted" style={{ flex: 1 }}>
            {cleanupLine(brief.cleanup, say)}
          </T>
          {brief.cleanup.undoable > 0 && writable ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={say('Bring back the threads cleanup archived this week')}
              hitSlop={8}
              disabled={busy}
              onPress={() => act(() => store.invoke(host, 'threads.undoCleanup'))}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
            >
              <Undo2 size={14} color={c.accent} />
              <T size={font.caption} weight="600" tone="accent">
                {say('Undo')}
              </T>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}
