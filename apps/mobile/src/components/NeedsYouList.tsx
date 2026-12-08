import { useCallback, useState, type ReactNode } from 'react'
import { Linking, Platform, Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocalSearchParams } from 'expo-router'
import { combineBriefs } from '@ramu/shared/combinedBrief'
import { quietInput } from '@ramu/shared/goneQuiet'
import { briefRowHost, briefRows, isHostRow, type BriefRow } from '@ramu/shared/needsYou'
import { NEEDS_YOU_PLACE_TITLES, TRIAGE_TITLES } from '@ramu/shared/needsYouOrder'
import type { StatusKind } from '@ramu/shared/tokens'
import {
  AppWindow,
  Bell,
  BellRing,
  CircleCheck,
  Clock,
  CloudOff,
  GitBranch,
  GitPullRequest,
  Mail,
  MessageCircleQuestion,
  Rocket,
  Sparkles,
  Sunrise,
  X,
} from '../icons'
import { ago, useSay, useT } from '../i18n'
import { font, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { quietHosts, useBackgroundWork } from '../runtime/backgroundWork'
import { buildNeedsYou, needsYouTabOf, type NeedsYouChat } from '../runtime/needsYou'
import { connectionPending } from '../runtime/hostConnection'
import { triageGroups, type TriageItem } from '../runtime/needsYouItems'
import { useStranded, useTriageItems } from '../runtime/needsYouWaiting'
import { heldDetail } from '../runtime/briefText'
import { STANDALONE } from '../runtime/types'
import { showError } from '../runtime/toast'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from './Screen'
import { TopFade } from './Glass'
import { BriefRowSheet, useBriefRow } from './NeedsYouBrief'
import { WaitingReviewRow } from './LearningReviews'
import { MorningBriefCard, briefLine, useMorningBriefs } from './MorningBrief'
import { ShipActivityList } from './ShipActivity'
import { ReminderActions } from './Reminders'
import { IncidentActions } from './LiveIncidents'
import { PageActions } from './ArtifactNotices'
import { ContinueActions, useLost } from './ContinueFromCheckpoint'
import { HeldActions } from './HeldThreads'
import { Nothing, Section } from './NeedsYouParts'
import { HostChip } from './HostChip'
import { LearnedRules, QuietActions, quietWhy } from './GoneQuiet'
import { LaterChoices, LaterList } from './NeedsYouLater'
import { ListRow } from './ListRow'
import { useTabActions } from './Overlays'
import { Divider, ROW_INSET, Row, Segmented, Sheet, T, tap, type Tone } from './ui'
import { ListPane } from './ListPane'
import { ThreadOrigin, useOpenThread } from './paneContext'

/** Needs you's three tabs, as on the desktop. */
type Tab = 'waiting' | 'later' | 'learned'
// A link or notification may still name the older tabs; Learned stays Learned and the rest open Waiting.
const tabOf = (value: unknown): Tab =>
  value === 'later' ? 'later' : needsYouTabOf(value) === 'learned' ? 'learned' : 'waiting'
// Remembered for the session, so coming back to the tab shows the one you left it on.
let lastTab: Tab = 'waiting'

const QUIET_MARKS = { 'pull-request': GitPullRequest, mail: Mail, thread: MessageCircleQuestion } as const

/**
 * Needs you, as on the desktop, as a triage inbox. **Waiting** opens on one row for the morning brief (with what Ship
 * did for you and missed notices), then what waits on the person in four groups: **Decide** (questions, approvals and
 * sign-ins, threads held by cleanup, stopped goals and low memory, reminders), **Failed** (failures, threads stuck on an
 * offline host, live apps down), **Ready for review** (pull requests, what pinned pages raised) and **Gone quiet**. Rows
 * are plain; tapping one opens a sheet with its steps and **Later**. Its count is the tab bar's badge. **Later** lists
 * what was put away, with **Bring back**; **Learned** holds learning reviews and learned rules with Undo. As a pane
 * (`pane`) it sits beside a thread opened from it on a wide window.
 */
export function NeedsYouList({ pane }: { pane?: boolean }) {
  const { c } = useTheme()
  const t = useT()
  const say = useSay()
  const store = useStore()
  const auto = useBackgroundWork()
  // As on Threads: every host at once by default, or the host picked from the host chip.
  const [allHosts, setAllHosts] = useState(true)
  const host = allHosts || store.computers.length < 2 ? null : store.selected
  const hostsOnScreen = quietHosts(store.computers, auto.of).filter((entry) => !host || entry.computerId === host)
  const model = buildNeedsYou({
    computerId: host,
    chats: store.chats,
    online: (id) => connectionPending(store.computers.find((pc) => pc.id === id)?.status),
    reviews: store.computers.flatMap((pc) =>
      (auto.of(pc.id).learning?.jobs ?? []).map((job) => ({ computerId: pc.id, job })),
    ),
    failureSeen: auto.failureSeen as (chat: NeedsYouChat) => boolean,
    lowMemory: auto.needsYou.lowMemory,
    ...quietInput(quietHosts(store.computers, auto.of), Date.now()),
  })
  const items = useTriageItems({ host, model })
  const params = useLocalSearchParams<{ tab?: string }>()
  const [tab, setTab] = useState<Tab>(() => (params.tab ? tabOf(params.tab) : lastTab))
  const choose = (next: Tab) => {
    lastTab = next
    setTab(next)
  }
  // A tab or notification can ask for a particular tab.
  const [seenParam, setSeenParam] = useState(params.tab)
  if (params.tab !== seenParam) {
    setSeenParam(params.tab)
    if (params.tab) choose(tabOf(params.tab))
  }
  const [selected, setSelected] = useState<string | null>(null)
  const [briefOpen, setBriefOpen] = useState(false)
  const edge = useScrolledUnderBar(40)
  const insets = useSafeAreaInsets()
  const [refreshing, setRefreshing] = useState(false)
  const refresh = useCallback(async () => {
    setRefreshing(true)
    await Promise.all(
      store.computers
        .filter((pc) => pc.status === 'online')
        .map((pc) => Promise.all([store.refresh(pc.id).catch(() => {}), auto.reload(pc.id)])),
    )
    setRefreshing(false)
  }, [store, auto])

  const multi = store.computers.length > 1
  const computerName = (id: string) => store.computers.find((pc) => pc.id === id)?.name
  const hostName = (id: string) => (multi ? computerName(id) : undefined)
  const projectName = (computerId: string, projectId: string) =>
    projectId === STANDALONE
      ? undefined
      : store.projects.find((p) => p.computerId === computerId && p.id === projectId)?.name
  const place = (computerId: string, projectId: string) =>
    [projectName(computerId, projectId), hostName(computerId)].filter(Boolean).join(' · ')
  const onlineHosts = store.computers
    .filter((pc) => pc.status === 'online' && (!host || pc.id === host))
    .map((pc) => pc.id)
  const briefs = useMorningBriefs(onlineHosts)
  const card = combineBriefs(briefs.briefs)
  // What the brief already shows is not listed again among missed notices.
  const onBrief = new Set(
    briefs.briefs.flatMap(({ host: id, brief }) => brief.alerts.map((alert) => `${id}:${alert.id}`)),
  )
  // Notices a host keeps for every device until the thread is looked at. Reminders, live apps down and pinned pages
  // are on Waiting with their own steps, and the brief is its own row.
  const missed = store.computers
    .filter((pc) => !host || pc.id === host)
    .flatMap((pc) =>
      (store.notices[pc.id] ?? [])
        .filter(
          (notice) =>
            notice.kind !== 'reminder' &&
            notice.kind !== 'incident' &&
            notice.kind !== 'artifact' &&
            notice.kind !== 'brief' &&
            !onBrief.has(`${pc.id}:${notice.id}`),
        )
        .map((notice) => ({ pc, notice })),
    )
  const actions = useTabActions()
  const openThread = useOpenThread()
  const lastSeen = briefRows(model.offline)
  const learnedRules = hostsOnScreen.filter((entry) => entry.snapshot.rules.length)
  const laterCount = hostsOnScreen.reduce((sum, entry) => sum + (entry.snapshot.later?.length ?? 0), 0)
  const ruleCount = learnedRules.reduce((sum, entry) => sum + entry.snapshot.rules.length, 0)
  const options = [
    { key: 'waiting' as const, label: say('Waiting'), count: items.length },
    { key: 'later' as const, label: say('Later'), count: laterCount },
    { key: 'learned' as const, label: say('Learned'), count: model.learningReviews.length },
  ]
  const current = selected ? items.find((item) => item.id === selected) : undefined
  const briefReason = [card ? briefLine(card, say) : '', missed.length ? say('{0} missed', { 0: missed.length }) : '']
    .filter(Boolean)
    .join(' · ')

  const waiting = (
    <>
      <ListRow
        lead={<Sunrise size={18} color={c.ok} />}
        title={say('Morning brief')}
        reason={briefReason || say('What finished, and what Ramu did for you')}
        accessibilityHint={say('Opens the brief')}
        onPress={() => {
          tap()
          setBriefOpen(true)
        }}
      />
      {items.length ? null : (
        <Nothing
          icon={CircleCheck}
          title={say('Nothing waits on you')}
          detail={say('Questions, approvals and anything else that needs you show up here.')}
        />
      )}
      {triageGroups(items).map(({ group, items: rows }) => (
        <Section key={group} title={say(TRIAGE_TITLES[group])} count={rows.length}>
          <View>
            {rows.map((item, index) => (
              <View key={item.id}>
                {index ? <Divider inset={ROW_INSET + space.l} /> : null}
                <TriageRow item={item} hostName={hostName} onPress={() => setSelected(item.id)} />
              </View>
            ))}
          </View>
        </Section>
      ))}
      {lastSeen.length ? (
        // What this phone last saw on hosts it cannot reach: listed apart, counted nowhere, since the host may have
        // dealt with it since.
        <Section title={say('Last seen on offline hosts')} count={lastSeen.length}>
          <View>
            {lastSeen.map((row, index) => (
              <View key={`${row.kind}:${isHostRow(row) ? briefRowHost(row) : row.chat.id}`}>
                {index ? <Divider inset={ROW_INSET + space.l} /> : null}
                <OfflineRow row={row} />
              </View>
            ))}
          </View>
        </Section>
      ) : null}
    </>
  )
  const later = laterCount ? (
    <LaterList hosts={hostsOnScreen} hostName={hostName} />
  ) : (
    <Nothing
      icon={Clock}
      title={say('Nothing in Later')}
      detail={say(
        'Put something in Later from Waiting and it comes back on its own: tomorrow, once it changes, or on a day you pick.',
      )}
    />
  )
  const learned = (
    <>
      {model.learningReviews.length || ruleCount ? (
        <>
          {model.learningReviews.length ? (
            <Section title={say('Waiting for you')} count={model.learningReviews.length}>
              <View>
                {model.learningReviews.map(({ computerId, job }, index) => (
                  <WaitingReviewRow
                    key={`${computerId}:${job.id}`}
                    computerId={computerId}
                    job={job}
                    host={hostName(computerId)}
                    divider={index > 0}
                  />
                ))}
              </View>
            </Section>
          ) : null}
          <LearnedRules hosts={learnedRules} hostName={hostName} />
        </>
      ) : (
        <Nothing
          icon={Sparkles}
          title={say('Nothing learned yet')}
          detail={say(
            'Lessons from threads wait here for Apply, and so does what Ramu learns when you put the same kind of thing in Later twice.',
          )}
        />
      )}
    </>
  )

  const content = (
    <>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          paddingHorizontal: space.l,
          paddingTop: space.xs,
          paddingBottom: space.m,
        }}
      >
        {multi ? <HostChip all={allHosts} onAll={setAllHosts} /> : null}
        <Segmented value={tab} onChange={choose} options={options} style={{ flex: 1 }} />
      </View>
      {{ waiting, later, learned }[tab]}
      <Sheet
        open={!!current}
        onClose={() => setSelected(null)}
        title={current ? say(NEEDS_YOU_PLACE_TITLES[current.place]) : undefined}
        scroll
      >
        {current ? (
          <ItemSheet item={current} place={place} hostName={hostName} close={() => setSelected(null)} />
        ) : null}
      </Sheet>
      <Sheet open={briefOpen} onClose={() => setBriefOpen(false)} title={say('Morning brief')} scroll>
        <MorningBriefCard briefs={briefs.briefs} onChanged={briefs.reload} />
        {/* What Ship did on its own waits on nobody, so it joins the brief rather than Waiting. */}
        <ShipActivityList hostId={host} />
        {missed.length ? (
          <Section title={t.missed} count={missed.length}>
            <View>
              {missed.map(({ pc, notice }, index) => (
                <MissedRow
                  key={`${pc.id}:${notice.id}`}
                  divider={index > 0}
                  title={notice.title}
                  detail={[hostName(pc.id), notice.body].filter(Boolean).join(' · ')}
                  onOpen={() => {
                    tap()
                    store.dismissNotice(pc.id, notice.id)
                    setBriefOpen(false)
                    // A pull request alert is about no thread; it opens the pull request where the person reviews it.
                    if (notice.url && !notice.taskId) void Linking.openURL(notice.url).catch(showError)
                    else openThread(store.resolveChat(pc.id, notice.taskId))
                  }}
                  onDismiss={() => store.dismissNotice(pc.id, notice.id)}
                />
              ))}
            </View>
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              // Only the hosts whose notices are listed: one filtered out keeps its own until it is looked at.
              onPress={() => new Set(missed.map(({ pc }) => pc.id)).forEach((id) => store.clearNotices(id))}
              style={{ alignSelf: 'flex-end', paddingHorizontal: space.l, paddingTop: space.s }}
            >
              <T size={font.caption} weight="600" tone="accent">
                {t.clearAll}
              </T>
            </Pressable>
          </Section>
        ) : null}
      </Sheet>
    </>
  )
  const refreshControl = <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={c.text2} />

  if (pane)
    return (
      <ListPane title={t.needsYou}>
        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + space.l }} refreshControl={refreshControl}>
          {content}
        </ScrollView>
      </ListPane>
    )
  return (
    // Threads opened from here keep Needs you beside them on a wide window.
    <ThreadOrigin value="needs-you">
      <Screen>
        <Header back={false} large scrollEdge collapsed={edge.scrolled} title={t.needsYou} right={actions} />
        <PageScrollView
          fullWidth
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{ paddingBottom: space.xl * 2 }}
          onScroll={edge.onScroll}
          scrollEventThrottle={16}
          refreshControl={refreshControl}
        >
          <LargeTitle>{t.needsYou}</LargeTitle>
          {content}
        </PageScrollView>
        {Platform.OS === 'ios' ? null : <TopFade visible={edge.scrolled} />}
      </Screen>
    </ThreadOrigin>
  )
}

/** One Waiting row: a line icon with the status glyph on its corner, the title, a coloured reason and the time. */
function TriageRow({
  item,
  hostName,
  onPress,
}: {
  item: TriageItem
  hostName: (id: string) => string | undefined
  onPress: () => void
}) {
  if (item.kind === 'row') return <ThreadTriageRow row={item.row} at={item.at} hostName={hostName} onPress={onPress} />
  return <OtherTriageRow item={item} hostName={hostName} onPress={onPress} />
}

/** The host after a row's tinted state word, joined as "word · host"; just the host when there is no word. */
const withHost = (word: string, host: string | undefined) => (host ? (word ? `· ${host}` : host) : undefined)

function ThreadTriageRow({
  row,
  at,
  hostName,
  onPress,
}: {
  row: BriefRow
  at: number
  hostName: (id: string) => string | undefined
  onPress: () => void
}) {
  const { title, detail, look, Mark, toneColor } = useBriefRow(row)
  const host = briefRowHost(row)
  const badge: StatusKind = look.tone === 'bad' ? 'failed' : look.tone === 'warn' ? 'needs-you' : 'idle'
  const tone: Tone | undefined = look.tone === 'bad' ? 'bad' : look.tone === 'warn' ? 'need' : undefined
  return (
    <ListRow
      lead={<Mark size={18} color={toneColor} />}
      badge={badge}
      title={title}
      word={detail || undefined}
      wordTone={tone}
      reason={withHost(detail, hostName(host))}
      meta={at ? ago(at) : undefined}
      onPress={() => {
        tap()
        onPress()
      }}
    />
  )
}

function OtherTriageRow({
  item,
  hostName,
  onPress,
}: {
  item: Exclude<TriageItem, { kind: 'row' }>
  hostName: (id: string) => string | undefined
  onPress: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const look = otherLook(item, say, store.language)
  const Mark = look.mark
  return (
    <ListRow
      lead={<Mark size={18} color={look.tone === 'bad' ? c.bad : look.tone === 'need' ? c.need : c.text2} />}
      badge={look.tone === 'bad' ? 'failed' : look.tone === 'need' ? 'needs-you' : 'idle'}
      title={look.title}
      word={look.detail || undefined}
      wordTone={look.tone === 'text2' ? undefined : look.tone}
      reason={withHost(look.detail, item.kind === 'stranded' ? undefined : hostName(item.host))}
      meta={item.at ? ago(item.at) : undefined}
      onPress={() => {
        tap()
        onPress()
      }}
    />
  )
}

/** What a row that is not a thread's own shows: its mark, title, reason and the reason's tone. */
function otherLook(
  item: Exclude<TriageItem, { kind: 'row' }>,
  say: ReturnType<typeof useSay>,
  language: string,
): { mark: typeof Bell; title: string; detail: string; tone: Tone } {
  switch (item.kind) {
    case 'held':
      return { mark: GitBranch, title: item.held.title, detail: heldDetail(item.held, say), tone: 'need' }
    case 'stranded':
      return {
        mark: CloudOff,
        title: item.copy.title,
        detail: say('{0} is offline', { 0: item.copy.hostName }),
        tone: 'bad',
      }
    case 'quiet':
      return {
        mark: QUIET_MARKS[item.item.kind],
        title: item.item.title || say('(no subject)'),
        detail: quietWhy(item.item, say, language),
        tone: 'text2',
      }
    case 'notice':
      return item.notice.kind === 'incident'
        ? { mark: Rocket, title: item.notice.title, detail: item.notice.body, tone: 'bad' }
        : item.notice.kind === 'artifact'
          ? { mark: AppWindow, title: item.notice.title, detail: item.notice.body, tone: 'text2' }
          : {
              mark: BellRing,
              title: item.notice.title,
              detail: item.notice.body !== item.notice.title ? item.notice.body : '',
              tone: 'need',
            }
  }
}

/** The sheet a Waiting row opens: what it is in full, its steps, and Later. Taking a step closes it. */
function ItemSheet({
  item,
  place,
  hostName,
  close,
}: {
  item: TriageItem
  place: (computerId: string, projectId: string) => string
  hostName: (id: string) => string | undefined
  close: () => void
}) {
  const say = useSay()
  const store = useStore()
  const lost = useLost()
  const { reload } = useStranded()
  const model = useBackgroundWork().needsYou
  const title = itemTitle(item, store, say)
  let body: ReactNode
  let where = ''
  switch (item.kind) {
    case 'row': {
      const quiet = isHostRow(item.row)
        ? undefined
        : model.quietOnRows.get(`${item.row.chat.computerId}:${item.row.chat.taskId}`)
      const chat = isHostRow(item.row) ? undefined : item.row.chat
      const full = chat && store.chats.find((entry) => entry.id === chat.id)
      where = full ? place(full.computerId, full.projectId) : (hostName(item.host) ?? '')
      body = <BriefRowSheet row={item.row} {...(quiet ? { quiet } : {})} acted={close} />
      break
    }
    case 'held':
      where = place(item.host, item.held.projectId)
      body = (
        <SheetText title={item.held.title} detail={heldDetail(item.held, say)}>
          <HeldActions host={item.host} held={item.held} acted={close} />
        </SheetText>
      )
      break
    case 'stranded':
      where = [item.copy.projectName, item.copy.hostName].filter(Boolean).join(' · ')
      body = (
        <SheetText
          title={item.copy.title}
          detail={`${say('{0} is offline', { 0: item.copy.hostName })} · ${lost(item.copy)}`}
        >
          <ContinueActions
            copy={item.copy}
            hosts={item.hosts}
            done={() => {
              reload()
              close()
            }}
          />
        </SheetText>
      )
      break
    case 'quiet':
      where = item.item.projectId
        ? place(item.host, item.item.projectId)
        : [item.item.mailbox, hostName(item.host)].filter(Boolean).join(' · ')
      body = (
        <SheetText title={title} detail={quietWhy(item.item, say, store.language)}>
          <QuietActions host={item.host} item={item.item} acted={close} />
        </SheetText>
      )
      break
    case 'notice':
      where = hostName(item.host) ?? ''
      body = (
        <SheetText title={item.notice.title} detail={item.notice.body !== item.notice.title ? item.notice.body : ''}>
          {item.notice.kind === 'incident' ? (
            <IncidentActions host={item.host} notice={item.notice} acted={close} />
          ) : item.notice.kind === 'artifact' ? (
            <PageActions host={item.host} notice={item.notice} acted={close} />
          ) : (
            <ReminderActions host={item.host} notice={item.notice} acted={close} />
          )}
        </SheetText>
      )
      break
  }
  return (
    <View style={{ gap: space.m }}>
      {where ? (
        <T size={font.control} tone="text2" numberOfLines={1} style={{ paddingHorizontal: space.l }}>
          {where}
        </T>
      ) : null}
      {body}
      <LaterChoices handle={item.later} title={title} acted={close} />
    </View>
  )
}

function itemTitle(item: TriageItem, store: ReturnType<typeof useStore>, say: ReturnType<typeof useSay>) {
  switch (item.kind) {
    case 'row': {
      const row = item.row
      return row.kind === 'low-memory'
        ? say('{0} is low on memory', {
            0: store.computers.find((pc) => pc.id === row.memory.computerId)?.name ?? '',
          })
        : row.kind === 'low-disk'
          ? say('{0} is almost out of disk space', {
              0: store.computers.find((pc) => pc.id === row.disk.computerId)?.name ?? '',
            })
          : (store.chats.find((chat) => chat.id === row.chat.id)?.title ?? '')
    }
    case 'held':
      return item.held.title
    case 'stranded':
      return item.copy.title
    case 'quiet':
      return item.item.title || say('(no subject)')
    case 'notice':
      return item.notice.title
  }
}

/** A sheet's title, reason and steps, for what is not a thread's own row. */
function SheetText({ title, detail, children }: { title: string; detail: string; children: ReactNode }) {
  return (
    <View style={{ paddingHorizontal: space.l, gap: space.m }}>
      <View style={{ gap: space.xs }}>
        <T size={font.heading} weight="600">
          {title}
        </T>
        {detail ? <T tone="text2">{detail}</T> : null}
      </View>
      {children}
    </View>
  )
}

/** A row last seen on an offline host: plain, opening its thread, with nothing to act on until the host is back. */
function OfflineRow({ row }: { row: BriefRow }) {
  const { c, title, detail, chat, go, Mark } = useBriefRow(row)
  return (
    <ListRow
      lead={<Mark size={18} color={c.text3} />}
      badge="idle"
      title={title}
      reason={detail}
      {...(chat
        ? {
            onPress: () => {
              tap()
              go()
            },
          }
        : {})}
    />
  )
}

function MissedRow({
  title,
  detail,
  divider,
  onOpen,
  onDismiss,
}: {
  title: string
  detail: string
  divider: boolean
  onOpen: () => void
  onDismiss: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  return (
    <View>
      {divider ? <Divider inset={ROW_INSET} /> : null}
      <Row onPress={onOpen} style={{ paddingVertical: 11 }}>
        <Bell size={16} color={c.need} />
        <View style={{ flex: 1 }}>
          <T weight="500" numberOfLines={1}>
            {title}
          </T>
          <T size={font.caption} tone="text2" numberOfLines={1}>
            {detail}
          </T>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={say('Dismiss')} hitSlop={8} onPress={onDismiss}>
          <X size={16} color={c.text2} />
        </Pressable>
      </Row>
    </View>
  )
}
