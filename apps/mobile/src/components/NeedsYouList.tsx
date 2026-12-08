import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Platform, RefreshControl, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocalSearchParams } from 'expo-router'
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
  Inbox,
  Mail,
  MessageCircleQuestion,
  Rocket,
  Sparkles,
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
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from './Screen'
import { TopFade } from './Glass'
import { BriefRowSheet, useBriefRow } from './NeedsYouBrief'
import { WaitingReviewRow } from './LearningReviews'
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
import { Divider, ROW_INSET, Segmented, Sheet, T, type Tone } from './ui'
import { ListPane } from './ListPane'
import { ThreadOrigin } from './paneContext'

/** Needs you's three tabs, as on the desktop. */
type Tab = 'waiting' | 'later' | 'learned'
// A link or notification may still name the older tabs; Learned stays Learned and the rest open Waiting.
const tabOf = (value: unknown): Tab =>
  value === 'later' ? 'later' : needsYouTabOf(value) === 'learned' ? 'learned' : 'waiting'
// Remembered for the session, so coming back to the tab shows the one you left it on.
let lastTab: Tab = 'waiting'

const QUIET_MARKS = { 'pull-request': GitPullRequest, mail: Mail, thread: MessageCircleQuestion } as const

/**
 * Needs you, as on the desktop, as a triage inbox. **Waiting** lists what waits on the person in four groups:
 * **Decide** (questions, approvals and sign-ins, threads held by cleanup, stopped goals and low memory, reminders),
 * **Failed** (failures, threads stuck on an offline host, live apps down), **Ready for review** (pull requests, what
 * pinned pages raised) and **Gone quiet**. Rows are plain; tapping one opens a sheet with its steps and **Later**. The
 * morning brief is the main chat's, not this page's. Its count is the tab bar's badge. **Later** lists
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
  const edge = useScrolledUnderBar(40)
  // A shorter tab after a scrolled list left iOS holding the old offset, with the title tucked under the bar: each tab
  // opens at the top instead.
  const { toTop } = edge
  useEffect(toTop, [tab, toTop])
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
  const actions = useTabActions()
  const lastSeen = briefRows(model.offline)
  const learnedRules = hostsOnScreen.filter((entry) => entry.snapshot.rules.length)
  const laterCount = hostsOnScreen.reduce((sum, entry) => sum + (entry.snapshot.later?.length ?? 0), 0)
  const ruleCount = learnedRules.reduce((sum, entry) => sum + entry.snapshot.rules.length, 0)
  const options = [
    { key: 'waiting' as const, label: say('Waiting'), icon: Inbox, count: items.length },
    // Later holds what the person put away on purpose, so it is not counted as waiting.
    { key: 'later' as const, label: say('Later'), icon: Clock },
    { key: 'learned' as const, label: say('Learned'), icon: Sparkles, count: model.learningReviews.length },
  ]
  const current = selected ? items.find((item) => item.id === selected) : undefined
  const waiting = (
    <>
      {items.length ? null : (
        <Nothing
          icon={CircleCheck}
          title={say('Nothing waits on you')}
          detail={say('Questions, approvals and anything else that needs you show up here.')}
        />
      )}
      {triageGroups(items).map(({ group, items: rows }) => (
        <Section key={group} title={say(TRIAGE_TITLES[group])}>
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
        <Section title={say('Last seen on offline hosts')}>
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
            <Section title={say('Waiting for you')}>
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
      {/* The tabs under the title as Work has them, then the host to show on its own row under them. */}
      <Segmented value={tab} onChange={choose} options={options} style={{ marginHorizontal: space.l }} />
      <View
        style={{
          flexDirection: 'row',
          paddingHorizontal: space.l,
          paddingTop: multi ? space.m : 0,
          paddingBottom: space.m,
        }}
      >
        {multi ? <HostChip all={allHosts} onAll={setAllHosts} /> : null}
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
    </>
  )
  const refreshControl = <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={c.text2} />

  if (pane)
    return (
      <ListPane title={t.needsYou}>
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + space.l }}
          refreshControl={refreshControl}
        >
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
          ref={edge.ref}
          fullWidth
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{ flexGrow: 1, paddingBottom: space.xl * 2 }}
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
              go()
            },
          }
        : {})}
    />
  )
}
