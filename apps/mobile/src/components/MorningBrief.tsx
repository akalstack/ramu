import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Linking, Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { briefEmpty, type BriefAlert, type BriefItem } from '@ramu/shared/morningBrief'
import { briefSummary, combineBriefs, type HostBrief } from '@ramu/shared/combinedBrief'
import type { BriefAccounts, BriefReply } from '@ramu/shared/briefAccounts'
import {
  Activity,
  Bell,
  CalendarClock,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  GitPullRequest,
  Mail,
  MessageCircleQuestion,
  Sunrise,
  Undo2,
  X,
} from '../icons'
import { ago, useSay, useT } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { briefAccountMeta, briefItemMeta, cleanupLine } from '../runtime/briefText'
import { font, radius, space, useTheme } from '../theme'
import { useOpenThread } from './paneContext'
import { BriefReplySheet } from './BriefReplySheet'
import { Card, Divider, IconButton, ROW_INSET, Row, Sheet, T, ToneMark, toneColor, type Icon } from './ui'
import { HeaderButton } from './Screen'
import { ShipActivityList } from './ShipActivity'

/** The brief's one line, as the desktop's: "1 needs you · 3 finished since yesterday · 2 running". */
function briefLine(card: NonNullable<ReturnType<typeof combineBriefs>>, say: ReturnType<typeof useSay>) {
  const summary = briefSummary(card)
    .map((part) => say(part.label, part.values))
    .join(' · ')
  return card.hosts > 1 && summary ? say('{0}, across {1} hosts', { 0: summary, 1: card.hosts }) : summary
}

/** The brief is read again now and then, so a card left open keeps up with what finishes and starts. */
const BRIEF_REFRESH_MS = 60_000

/**
 * Today's morning brief from each of `hosts` that has one: absent before it goes out and once the person puts it away.
 * `read` asks again at once, after an action changed it.
 */
function useMorningBriefs(hosts: readonly string[]) {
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

/**
 * Today's morning brief from every host in `briefs`, as one compact card, as on the desktop: one line of counts, then
 * what needs the person first (threads waiting on them and what needs a fix), the mail and meetings of the accounts the
 * person chose, a few of the newest finished threads each with its outcome, today's routines and one line of what
 * cleanup did. Every fact is the hosts'; only the mail's reasons and reply drafts are written by a model. Putting the card away hides it at once and puts it away on every host; the
 * hosts confirm after.
 */
function MorningBriefCard({ briefs, onChanged }: { briefs: readonly HostBrief[]; onChanged: () => void }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const router = useRouter()
  const openThread = useOpenThread()
  const [busy, setBusy] = useState(false)
  const [hidden, setHidden] = useState<string | null>(null)
  const card = combineBriefs(briefs)
  const days = card ? card.days.map(({ host, day }) => `${host}:${day}`).join(',') : ''
  if (!card || hidden === days) return null
  const writable = (host: string) =>
    store.computers.find((pc) => pc.id === host)?.access !== 'viewer' && store.isOnline(host)
  // Rows name their host only when the card's rows come from more than one.
  const hostName = (host: string) => (card.hosts > 1 ? store.computers.find((pc) => pc.id === host)?.name : undefined)
  const act = (work: () => Promise<unknown>, onFail?: () => void) => {
    setBusy(true)
    void work()
      .then(onChanged, (error: unknown) => {
        onFail?.()
        showError(error instanceof Error ? error.message : String(error))
      })
      .finally(() => setBusy(false))
  }
  const open = (host: string, taskId: string) => {
    openThread(store.resolveChat(host, taskId))
  }
  // Fix it starts or asks a thread on the host, which then opens.
  const fix = (host: string, alert: BriefAlert) =>
    act(async () => {
      const { taskId } = await store.invoke(host, 'notices.fix', alert.id)
      if (taskId) openThread(store.resolveChat(host, taskId))
    })
  const openAlert = (host: string, alert: BriefAlert) => {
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
  const alertAction = (host: string, alert: BriefAlert) =>
    alert.action === 'fix'
      ? writable(host)
        ? { label: say('Fix it'), run: () => fix(host, alert) }
        : null
      : {
          label: alert.action === 'usage' ? say('Open Usage') : alert.action === 'review' ? say('Review') : say('Open'),
          run: () => openAlert(host, alert),
        }
  // The lists themselves are in Work's threads, filtered, rather than repeated here.
  const showThreads = (filter: 'done' | 'running') => {
    router.navigate({ pathname: '/work', params: { tab: 'work', filter } })
  }
  const line = briefLine(card, say)
  const dismissable = card.days.some(({ host }) => writable(host))
  const cleanup = card.cleanup
  const undoHosts = cleanup ? cleanup.undoHosts.filter(writable) : []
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
          {line ? (
            <T size={font.caption} tone="text2" numberOfLines={1}>
              {line}
            </T>
          ) : null}
        </View>
        {dismissable ? (
          <IconButton
            icon={X}
            label={say('Dismiss')}
            disabled={busy}
            onPress={() => {
              setHidden(days)
              act(
                () =>
                  Promise.all(
                    card.days
                      .filter(({ host }) => writable(host))
                      .map(({ host, day }) => store.invoke(host, 'threads.dismissBrief', day)),
                  ),
                () => setHidden(null),
              )
            }}
          />
        ) : null}
      </View>
      {card.waiting.length ? (
        <BriefSection label={say('Needs you')} count={card.waitingCount}>
          {card.waiting.map(({ host, item }) => {
            const mark = ITEM_MARK[item.kind]
            const Glyph = mark.icon
            return (
              <BriefRow
                key={`${host}:${item.taskId}`}
                mark={<Glyph size={16} color={toneColor(c, mark.tone)} />}
                tone={mark.tone}
                title={item.title}
                meta={briefItemMeta(item, say, hostName(host))}
                at={item.at}
                onPress={() => open(host, item.taskId)}
              />
            )
          })}
          {card.waitingCount > card.waiting.length ? (
            <View style={{ paddingHorizontal: space.l, paddingBottom: space.m }}>
              <BriefLink
                label={say('All {0} in Needs you', { 0: card.waitingCount })}
                onPress={() => router.navigate('/needs-you')}
              />
            </View>
          ) : null}
        </BriefSection>
      ) : null}
      {card.alerts.length ? (
        <BriefSection label={say('Needs a fix')} count={card.alerts.length}>
          {card.alerts.map(({ host, alert }) => {
            const action = alertAction(host, alert)
            return (
              <BriefRow
                key={`${host}:${alert.id}`}
                mark={<CircleAlert size={16} color={alert.kind === 'review' ? c.text2 : c.bad} />}
                tone={alert.kind === 'review' ? 'text2' : 'bad'}
                title={alertTitle(alert)}
                meta={[alert.kind === 'check' || alert.kind === 'review' ? '' : alert.body, hostName(host)]
                  .filter(Boolean)
                  .join(' · ')}
                at={alert.at}
                onPress={() => openAlert(host, alert)}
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
        </BriefSection>
      ) : null}
      {card.accounts.map(({ host, accounts }) => (
        // Each host reads its own accounts, so their mail and meetings stay apart, named by host when there are several.
        <BriefAccountsSection
          key={`accounts:${host}`}
          host={host}
          accounts={accounts}
          hostName={hostName(host)}
          busy={busy}
          writable={writable(host)}
          act={act}
          onChanged={onChanged}
          openChat={(taskId) => open(host, taskId)}
        />
      ))}
      {card.finished.length ? (
        <BriefSection label={say('Finished since yesterday')}>
          {card.finished.map(({ host, item }) => {
            const mark = ITEM_MARK[item.kind]
            const Glyph = mark.icon
            return (
              <BriefRow
                key={`${host}:${item.taskId}`}
                mark={<Glyph size={16} color={toneColor(c, mark.tone)} />}
                tone={mark.tone}
                title={item.title}
                meta={briefItemMeta(item, say, hostName(host))}
                at={item.at}
                onPress={() => open(host, item.taskId)}
              />
            )
          })}
        </BriefSection>
      ) : null}
      {card.finishedCount > card.finished.length || card.runningCount > 0 ? (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            columnGap: space.l,
            rowGap: space.xs,
            paddingHorizontal: space.l,
            paddingBottom: space.m,
            paddingTop: card.finished.length ? 0 : space.m,
          }}
        >
          {card.finishedCount > card.finished.length ? (
            <BriefLink
              label={say('All {0} finished in Threads', { 0: card.finishedCount })}
              onPress={() => showThreads('done')}
            />
          ) : null}
          {card.runningCount > 0 ? (
            <BriefLink
              label={say('{0} running in Threads', { 0: card.runningCount })}
              onPress={() => showThreads('running')}
            />
          ) : null}
        </View>
      ) : null}
      {card.routines.length ? (
        <BriefSection label={say('Today’s routines')}>
          {card.routines.map(({ host, routine }) => (
            <BriefRow
              key={`${host}:${routine.routineId}`}
              mark={<CalendarClock size={16} color={c.text2} />}
              tone="text2"
              title={routine.name}
              meta={hostName(host)}
              onPress={() => {
                router.push({ pathname: '/routines/[id]', params: { id: routine.routineId, computer: host } })
              }}
              trailing={
                <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
                  {new Date(routine.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                </T>
              }
            />
          ))}
        </BriefSection>
      ) : null}
      {cleanup ? (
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
            <T size={font.caption} tone="text2" style={{ flex: 1 }}>
              {cleanupLine(cleanup, say)}
            </T>
            {undoHosts.length ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={say('Bring back the threads cleanup archived this week')}
                hitSlop={8}
                disabled={busy}
                onPress={() =>
                  act(() => Promise.all(undoHosts.map((host) => store.invoke(host, 'threads.undoCleanup'))))
                }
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
              mark={<Mail size={16} color={c.need} />}
              tone="need"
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
        const tone = item.reason === 'conflict' ? 'bad' : 'need'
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
        <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>
          {say('+{0} more', { 0: accounts.count - accounts.items.length })}
        </T>
      ) : null}
      {accounts.failed.length ? (
        <T
          size={font.caption}
          tone="text2"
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

/** A link from the card to the list that holds the rest, with room enough to tap. */
function BriefLink({ label, onPress }: { label: string; onPress: () => void }) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="link"
      hitSlop={8}
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 32 }}
    >
      <T size={font.caption} weight="600" tone="accent">
        {label}
      </T>
      <ChevronRight size={12} color={c.accent} />
    </Pressable>
  )
}

/** What each kind of thread on the brief is, as its row's round mark. */
const ITEM_MARK: Record<BriefItem['kind'], { icon: Icon; tone: 'ok' | 'bad' | 'need' | 'accent' }> = {
  finished: { icon: CircleCheck, tone: 'ok' },
  failed: { icon: CircleAlert, tone: 'bad' },
  waiting: { icon: MessageCircleQuestion, tone: 'need' },
  'pull-request': { icon: GitPullRequest, tone: 'accent' },
  running: { icon: Activity, tone: 'accent' },
}

/** One part of the brief under a divider: its name and how many, then its rows. */
function BriefSection({ label, count, children }: { label: string; count?: number; children: ReactNode }) {
  return (
    <View>
      <Divider />
      <T
        size={font.caption}
        weight="600"
        tone="text2"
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
  tone: 'ok' | 'bad' | 'need' | 'accent' | 'text2'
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
        <T weight="500" numberOfLines={2}>
          {title}
        </T>
        {meta ? (
          <T size={font.caption} tone="text2" numberOfLines={2}>
            {meta}
          </T>
        ) : null}
      </View>
      {trailing ??
        (at ? (
          <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
            {ago(at)}
          </T>
        ) : null)}
    </Row>
  )
}

/**
 * The morning brief's place: a sunrise button in the main chat's header, shown once the host has a brief or notices the
 * person missed, so it is in reach wherever the chat is scrolled and leaves the row above the message box to the chat.
 * It opens the brief as a sheet with what Ship did on its own and the missed notices. The brief shows nowhere else;
 * Needs you lists only what waits on the person.
 */
export function useMorningBrief(computerId: string) {
  const store = useStore()
  const online = store.isOnline(computerId)
  const briefs = useMorningBriefs(online ? [computerId] : [])
  // What the brief already shows is not listed again among missed notices.
  const onBrief = new Set(briefs.briefs.flatMap(({ brief }) => brief.alerts.map((alert) => alert.id)))
  // Notices the host keeps for every device until the thread is looked at. Reminders, live apps down and pinned pages
  // wait in Needs you with their own steps.
  const missed = (store.notices[computerId] ?? []).filter(
    (notice) =>
      notice.kind !== 'reminder' &&
      notice.kind !== 'incident' &&
      notice.kind !== 'artifact' &&
      notice.kind !== 'brief' &&
      !onBrief.has(notice.id),
  )
  return { briefs, missed, shown: briefs.briefs.length > 0 || missed.length > 0 }
}

/** The header's sunrise button for the brief, while there is one; a native bar button, so it sits with the others. */
export function morningBriefButton(
  brief: ReturnType<typeof useMorningBrief>,
  say: ReturnType<typeof useSay>,
  onPress: () => void,
) {
  if (!brief.shown) return null
  return (
    <HeaderButton
      actionId="morning-brief"
      icon={Sunrise}
      label={
        brief.missed.length
          ? `${say('Morning brief')}, ${say('{0} missed', { 0: brief.missed.length })}`
          : say('Morning brief')
      }
      systemIcon="sunrise"
      onPress={onPress}
    />
  )
}

/** The brief as a sheet: today's brief, what Ship did on its own and the notices the person missed. */
export function MorningBriefSheet({
  computerId,
  brief,
  open,
  onClose,
}: {
  computerId: string
  brief: ReturnType<typeof useMorningBrief>
  open: boolean
  onClose: () => void
}) {
  const say = useSay()
  const t = useT()
  const { c } = useTheme()
  const store = useStore()
  const openThread = useOpenThread()
  const { briefs, missed } = brief
  return (
    <>
      <Sheet open={open} onClose={onClose} title={say('Morning brief')} scroll>
        <MorningBriefCard briefs={briefs.briefs} onChanged={briefs.reload} />
        {/* What Ship did on its own waits on nobody, so it joins the brief. */}
        <ShipActivityList hostId={computerId} />
        {missed.length ? (
          <View style={{ paddingBottom: space.l }}>
            <T size={font.caption} weight="600" tone="text2" style={{ paddingHorizontal: space.l, paddingBottom: 4 }}>
              {t.missed}
            </T>
            {missed.map((notice, index) => (
              <View key={notice.id}>
                {index ? <Divider inset={ROW_INSET} /> : null}
                <Row
                  onPress={() => {
                    store.dismissNotice(computerId, notice.id)
                    onClose()
                    // A pull request alert is about no thread; it opens the pull request where the person reviews it.
                    if (notice.url && !notice.taskId) void Linking.openURL(notice.url).catch(showError)
                    else openThread(store.resolveChat(computerId, notice.taskId))
                  }}
                >
                  <Bell size={16} color={c.need} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <T weight="500" numberOfLines={1}>
                      {notice.title}
                    </T>
                    {notice.body ? (
                      <T size={font.caption} tone="text2" numberOfLines={1}>
                        {notice.body}
                      </T>
                    ) : null}
                  </View>
                  <IconButton
                    icon={X}
                    label={say('Dismiss')}
                    onPress={() => store.dismissNotice(computerId, notice.id)}
                  />
                </Row>
              </View>
            ))}
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => store.clearNotices(computerId)}
              style={{ alignSelf: 'flex-end', paddingHorizontal: space.l, paddingTop: space.s }}
            >
              <T size={font.caption} weight="600" tone="accent">
                {t.clearAll}
              </T>
            </Pressable>
          </View>
        ) : null}
      </Sheet>
    </>
  )
}
