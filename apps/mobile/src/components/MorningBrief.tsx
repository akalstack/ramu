import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Linking, Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import {
  briefAlerts,
  briefEmpty,
  type BriefAlert,
  type BriefItem,
  type BriefPart,
  type MorningBrief,
} from '@ramu/shared/morningBrief'
import type { BriefAccounts, BriefReply } from '@ramu/shared/briefAccounts'
import {
  Activity,
  CalendarClock,
  CircleAlert,
  CircleCheck,
  GitPullRequest,
  Mail,
  MessageCircleQuestion,
  Sunrise,
  Undo2,
  X,
} from '../icons'
import { ago, useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { briefAccountMeta, briefItemDetail, cleanupLine } from '../runtime/briefText'
import { font, radius, space, useTheme } from '../theme'
import { useOpenThread } from './paneContext'
import { BriefReplySheet } from './BriefReplySheet'
import { Card, Divider, IconButton, Row, T, ToneMark, tap, toneColor, type Icon } from './ui'

/** The brief is read again now and then, so a card left open keeps up with what finishes and starts. */
const BRIEF_REFRESH_MS = 60_000

export type HostBrief = { host: string; brief: MorningBrief }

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
export function MorningBriefCards({
  briefs,
  hosts,
  onChanged,
}: {
  briefs: readonly HostBrief[]
  hosts: readonly string[]
  onChanged: () => void
}) {
  if (!briefs.length) return null
  return (
    <>
      {briefs.map(({ host, brief }) => (
        <MorningBriefCard
          key={`${host}:${brief.day}`}
          host={host}
          brief={brief}
          named={hosts.length > 1}
          onChanged={onChanged}
        />
      ))}
    </>
  )
}

/** What each kind of thread on the brief is, as its row's round mark. */
const ITEM_MARK: Record<BriefItem['kind'], { icon: Icon; tone: 'ok' | 'bad' | 'warn' | 'accent' }> = {
  finished: { icon: CircleCheck, tone: 'ok' },
  failed: { icon: CircleAlert, tone: 'bad' },
  waiting: { icon: MessageCircleQuestion, tone: 'warn' },
  'pull-request': { icon: GitPullRequest, tone: 'accent' },
  running: { icon: Activity, tone: 'accent' },
}

/**
 * One host's brief as one card, as on the desktop: what needs a fix, the mail and meetings of the accounts the person
 * chose, what finished since the brief before, what is running, today's routines and, once a week, what cleanup did.
 * Every fact is the host's; only the mail's reasons and reply drafts are written by a model. What waits on the person is listed live below it, so the card leaves that out. Each row opens what it is about; putting the card away hides it at once and the host confirms after.
 */
function MorningBriefCard({
  host,
  brief,
  named,
  onChanged,
}: {
  host: string
  brief: MorningBrief
  named: boolean
  onChanged: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const router = useRouter()
  const openThread = useOpenThread()
  const computer = store.computers.find((pc) => pc.id === host)
  const writable = computer?.access !== 'viewer' && store.isOnline(host)
  const [busy, setBusy] = useState(false)
  const [hidden, setHidden] = useState(false)
  const act = (work: () => Promise<unknown>, onFail?: () => void) => {
    setBusy(true)
    void work()
      .then(onChanged, (error: unknown) => {
        onFail?.()
        showError(error instanceof Error ? error.message : String(error))
      })
      .finally(() => setBusy(false))
  }
  const open = (taskId: string) => {
    tap()
    openThread(store.resolveChat(host, taskId))
  }
  // Fix it starts or asks a thread on the host, which then opens.
  const fix = (alert: BriefAlert) =>
    act(async () => {
      const { taskId } = await store.invoke(host, 'notices.fix', alert.id)
      if (taskId) openThread(store.resolveChat(host, taskId))
    })
  const openAlert = (alert: BriefAlert) => {
    tap()
    if (alert.kind === 'usage') router.push('/usage')
    else if (alert.taskId) openThread(store.resolveChat(host, alert.taskId))
    else if (alert.url) void Linking.openURL(alert.url).catch(showError)
  }
  const alertTitle = (alert: BriefAlert) =>
    alert.kind === 'check'
      ? say('Checks failed: {0}', { 0: alert.title })
      : alert.kind === 'review'
        ? say('Review requested: {0}', { 0: alert.title })
        : alert.title
  const alertAction = (alert: BriefAlert) =>
    alert.action === 'fix'
      ? writable
        ? { label: say('Fix it'), run: () => fix(alert) }
        : null
      : {
          label: alert.action === 'usage' ? say('Open Usage') : alert.action === 'review' ? say('Review') : say('Open'),
          run: () => openAlert(alert),
        }
  const hostName = named ? computer?.name : undefined
  if (hidden) return null
  const sections: ReactNode[] = []
  const alerts = briefAlerts(brief)
  if (alerts.length)
    sections.push(
      <BriefSection key="alerts" label={say('Needs a fix')} count={alerts.length}>
        {alerts.map((alert) => {
          const action = alertAction(alert)
          return (
            <BriefRow
              key={alert.id}
              mark={<CircleAlert size={16} color={alert.kind === 'review' ? c.muted : c.bad} />}
              tone={alert.kind === 'review' ? 'muted' : 'bad'}
              title={alertTitle(alert)}
              meta={alert.kind === 'check' || alert.kind === 'review' ? undefined : alert.body}
              at={alert.at}
              onPress={() => openAlert(alert)}
              trailing={
                action ? (
                  <BriefPill
                    label={action.label}
                    primary={alert.action === 'fix'}
                    disabled={busy}
                    onPress={action.run}
                  />
                ) : null
              }
            />
          )
        })}
      </BriefSection>,
    )
  if (brief.accounts && (brief.accounts.items.length || brief.accounts.failed.length))
    sections.push(
      <BriefAccountsSection
        key="accounts"
        host={host}
        accounts={brief.accounts}
        hostName={hostName}
        busy={busy}
        writable={writable}
        act={act}
        onChanged={onChanged}
        openChat={open}
      />,
    )
  const part = (key: string, label: string, entry: BriefPart) => {
    if (entry.count <= 0) return
    sections.push(
      <BriefSection key={key} label={label} count={entry.count}>
        {entry.items.map((item) => {
          const mark = ITEM_MARK[item.kind]
          const Glyph = mark.icon
          return (
            <BriefRow
              key={item.taskId}
              mark={<Glyph size={16} color={toneColor(c, mark.tone)} />}
              tone={mark.tone}
              title={item.title}
              meta={[briefItemDetail(item, say), item.project].filter(Boolean).join(' · ')}
              at={item.at}
              onPress={() => open(item.taskId)}
            />
          )
        })}
        {entry.count > entry.items.length ? (
          <T size={font.caption} tone="muted" style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>
            {say('+{0} more', { 0: entry.count - entry.items.length })}
          </T>
        ) : null}
      </BriefSection>,
    )
  }
  part('finished', say('Finished since the last brief'), brief.finished)
  part('running', say('Running now'), brief.running)
  if (brief.routines.length)
    sections.push(
      <BriefSection key="routines" label={say('Today’s routines')}>
        {brief.routines.map((routine) => (
          <BriefRow
            key={routine.routineId}
            mark={<CalendarClock size={16} color={c.muted} />}
            tone="muted"
            title={routine.name}
            onPress={() => {
              tap()
              router.push({ pathname: '/routines/[id]', params: { id: routine.routineId, computer: host } })
            }}
            trailing={
              <T size={font.caption} tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
                {new Date(routine.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
              </T>
            }
          />
        ))}
      </BriefSection>,
    )
  return (
    <Card style={{ marginHorizontal: space.l, marginBottom: space.l }}>
      <View
        accessibilityLabel={say('Morning brief')}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.m,
          paddingLeft: space.l,
          paddingRight: space.m,
          paddingVertical: space.m,
        }}
      >
        <ToneMark tone="ok">
          <Sunrise size={16} color={c.ok} />
        </ToneMark>
        <View style={{ flex: 1 }}>
          <T weight="600" numberOfLines={1}>
            {say('Morning brief')}
          </T>
          <T size={font.caption} tone="muted" numberOfLines={1}>
            {[
              named && computer ? computer.name : '',
              new Date(brief.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </T>
        </View>
        {writable ? (
          <IconButton
            icon={X}
            label={say('Dismiss')}
            disabled={busy}
            onPress={() => {
              setHidden(true)
              act(
                () => store.invoke(host, 'threads.dismissBrief', brief.day),
                () => setHidden(false),
              )
            }}
          />
        ) : null}
      </View>
      {sections}
      {brief.cleanup ? (
        <View>
          <Divider />
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.m,
              paddingHorizontal: space.l,
              paddingVertical: space.m,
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
        </View>
      ) : null}
    </Card>
  )
}

/**
 * The brief's mail and calendar, as the desktop lists it: replies waiting on the person, each drafted and never sent,
 * and today's meetings that clash or have nothing to prepare from. Every row says in one line why it is here, and names
 * its account and, with several hosts, its host. Review reply opens the draft in a sheet; Done puts a row away for the day.
 */
function BriefAccountsSection({
  host,
  accounts,
  hostName,
  busy,
  writable,
  act,
  onChanged,
  openChat,
}: {
  host: string
  accounts: BriefAccounts
  hostName: string | undefined
  busy: boolean
  writable: boolean
  act: (work: () => Promise<unknown>, onFail?: () => void) => void
  onChanged: () => void
  openChat: (taskId: string) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const [now] = useState(Date.now)
  const [reviewing, setReviewing] = useState<BriefReply | null>(null)
  // A row put away leaves at once; the host confirms on the next read, and brings it back if it fails.
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set())
  const done = (id: string) => {
    setGone((before) => new Set(before).add(id))
    act(
      () => store.invoke(host, 'threads.briefDone', id),
      () =>
        setGone((before) => {
          const next = new Set(before)
          next.delete(id)
          return next
        }),
    )
  }
  const items = accounts.items.filter((item) => !gone.has(item.id))
  const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return (
    <BriefSection label={say('Mail and calendar')} count={accounts.count - (accounts.items.length - items.length)}>
      {items.map((item) => {
        const meta = briefAccountMeta(item, now, say, hostName)
        if (item.kind === 'reply')
          return (
            <BriefRow
              key={item.id}
              mark={<Mail size={16} color={c.warn} />}
              tone="warn"
              title={item.subject || say('(no subject)')}
              meta={meta}
              at={item.at}
              onPress={() => setReviewing(item)}
              trailing={
                <BriefActions>
                  <BriefPill label={say('Review reply')} onPress={() => setReviewing(item)} />
                  {writable ? <BriefPill label={say('Done')} disabled={busy} onPress={() => done(item.id)} /> : null}
                </BriefActions>
              }
            />
          )
        const tone = item.reason === 'conflict' ? 'bad' : 'warn'
        const link = item.link
        const join = link ? () => void Linking.openURL(link).catch(showError) : undefined
        return (
          <BriefRow
            key={item.id}
            mark={<CalendarClock size={16} color={toneColor(c, tone)} />}
            tone={tone}
            title={item.title}
            meta={`${time(item.start)} · ${meta}`}
            onPress={() => {
              tap()
              join?.()
            }}
            trailing={
              <BriefActions>
                {join ? <BriefPill label={say('Open')} onPress={join} /> : null}
                {writable ? <BriefPill label={say('Done')} disabled={busy} onPress={() => done(item.id)} /> : null}
              </BriefActions>
            }
          />
        )
      })}
      {accounts.count > accounts.items.length ? (
        <T size={font.caption} tone="muted" style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>
          {say('+{0} more', { 0: accounts.count - accounts.items.length })}
        </T>
      ) : null}
      {accounts.failed.length ? (
        <T
          size={font.caption}
          tone="muted"
          accessibilityRole="alert"
          style={{ paddingHorizontal: space.l, paddingBottom: space.s }}
        >
          {say('Could not read {0} this morning.', { 0: accounts.failed.join(', ') })}
        </T>
      ) : null}
      {reviewing ? (
        <BriefReplySheet
          key={reviewing.id}
          host={host}
          reply={reviewing}
          writable={writable}
          onClose={() => setReviewing(null)}
          onChanged={onChanged}
          openChat={openChat}
        />
      ) : null}
    </BriefSection>
  )
}

function BriefActions({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>{children}</View>
}

/** A row's one step, as a small pill at its end: filled for the step that fixes something. */
function BriefPill({
  label,
  primary,
  disabled,
  onPress,
}: {
  label: string
  primary?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      disabled={disabled}
      onPress={onPress}
      style={{
        paddingHorizontal: space.m,
        paddingVertical: 5,
        borderRadius: radius.full,
        backgroundColor: primary ? c.primary : c.fill,
        opacity: disabled ? 0.45 : 1,
      }}
    >
      <T size={font.caption} weight="600" style={{ color: primary ? c.primaryInk : c.text }}>
        {label}
      </T>
    </Pressable>
  )
}

/** One part of the brief under a divider: its name and how many, then its rows. */
function BriefSection({ label, count, children }: { label: string; count?: number; children: ReactNode }) {
  return (
    <View>
      <Divider />
      <T
        size={font.caption}
        weight="600"
        tone="muted"
        style={{ paddingHorizontal: space.l, paddingTop: space.m, paddingBottom: space.xs }}
      >
        {count ? `${label} · ${count}` : label}
      </T>
      {children}
    </View>
  )
}

/** A row on the brief: its round mark, what it is, a line of detail, and when or what to do. */
function BriefRow({
  mark,
  tone,
  title,
  meta,
  at,
  trailing,
  onPress,
}: {
  mark: ReactNode
  tone: 'ok' | 'bad' | 'warn' | 'accent' | 'muted'
  title: string
  meta?: string | undefined
  at?: number
  trailing?: ReactNode
  onPress: () => void
}) {
  return (
    <Row accessibilityLabel={title} onPress={onPress} style={{ paddingVertical: space.s }}>
      <ToneMark tone={tone}>{mark}</ToneMark>
      <View style={{ flex: 1 }}>
        <T weight="500" numberOfLines={1}>
          {title}
        </T>
        {meta ? (
          <T size={font.caption} tone="muted" numberOfLines={2}>
            {meta}
          </T>
        ) : null}
      </View>
      {trailing ??
        (at ? (
          <T size={font.caption} tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
            {ago(at)}
          </T>
        ) : null)}
    </Row>
  )
}
