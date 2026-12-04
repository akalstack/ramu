import { useCallback, useState } from 'react'
import { Linking, Platform, Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter } from 'expo-router'
import {
  Activity,
  Bell,
  CalendarClock,
  ChartColumn,
  ChevronRight,
  Inbox as NeedsYouIcon,
  Loader,
  Sparkles,
  X,
} from '../icons'
import { font, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { ShipActivityList } from './ShipActivity'
import { buildNeedsYou, NEEDS_YOU_TABS, needsYouTabOf, type NeedsYouChat, type NeedsYouTab } from '../runtime/needsYou'
import { STANDALONE, type Chat } from '../runtime/types'
import { useSay, useT, type Strings } from '../i18n'
import { showError } from '../runtime/toast'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from './Screen'
import { TopFade } from './Glass'
import { NeedsYouBrief } from './NeedsYouBrief'
import { WaitingReviewRow } from './LearningReviews'
import { NeedsYouThread } from './InputRequests'
import { Chips, Nothing, Section } from './NeedsYouParts'
import { HostChip } from './HostChip'
import { useTabActions } from './Overlays'
import { Divider, ROW_INSET, Row, T, tap } from './ui'
import { ListPane } from './ListPane'
import { ThreadOrigin, useOpenThread } from './paneContext'

// Remembered for the session, so coming back to the tab shows the chip you left it on.
let lastTab: NeedsYouTab = 'brief'

function tabLabel(tab: NeedsYouTab, t: Strings) {
  return {
    brief: t.tabBrief,
    running: t.tabRunning,
    learned: t.tabLearned,
    completed: t.tabCompleted,
  }[tab]
}

/**
 * The Needs you: what needs you, what is running and what came of it. As a pane (`pane`) it sits beside a thread opened
 * from it on a wide window, and a thread picked there replaces that one in place.
 */
export function NeedsYouList({ pane }: { pane?: boolean }) {
  const { c } = useTheme()
  const t = useT()
  const router = useRouter()
  const openThread = useOpenThread()
  const store = useStore()
  const auto = useBackgroundWork()
  // As on Threads: every host at once by default, or the host picked from the host chip.
  const [allHosts, setAllHosts] = useState(true)
  const host = allHosts || store.computers.length < 2 ? null : store.selected
  const model = buildNeedsYou({
    computerId: host,
    chats: store.chats,
    reviews: store.computers.flatMap((pc) =>
      (auto.of(pc.id).learning?.jobs ?? []).map((job) => ({ computerId: pc.id, job })),
    ),
    failureSeen: auto.failureSeen as (chat: NeedsYouChat) => boolean,
    lowMemory: auto.needsYou.lowMemory,
  })
  const params = useLocalSearchParams<{ tab?: string }>()
  const [tab, setTab] = useState<NeedsYouTab>(() => (params.tab ? needsYouTabOf(params.tab) : lastTab))
  const choose = (next: NeedsYouTab) => {
    lastTab = next
    setTab(next)
  }
  // A tab or notification can ask for a particular chip.
  const [seenParam, setSeenParam] = useState(params.tab)
  if (params.tab !== seenParam) {
    setSeenParam(params.tab)
    if (params.tab) choose(needsYouTabOf(params.tab))
  }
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
  const projectName = (computerId: string, projectId: string) =>
    projectId === STANDALONE
      ? undefined
      : store.projects.find((p) => p.computerId === computerId && p.id === projectId)?.name
  const where = (computerId: string, projectId: string) =>
    [projectName(computerId, projectId), multi ? computerName(computerId) : undefined].filter(Boolean).join(' · ')
  const rows = (list: NeedsYouChat[]) => (
    <View>
      {list.map((chat, i) => {
        const full = chat as Chat
        return <NeedsYouThread key={full.id} chat={full} divider={i > 0} />
      })}
    </View>
  )
  // Notices a computer keeps for every device until the thread is looked at, as the old activity sheet listed them.
  const missed = store.computers
    .filter((pc) => !host || pc.id === host)
    .flatMap((pc) => (store.notices[pc.id] ?? []).map((notice) => ({ pc, notice })))
  const missedSection = missed.length ? (
    <Section title={t.missed} count={missed.length}>
      <View>
        {missed.map(({ pc, notice }, index) => (
          <View key={`${pc.id}:${notice.id}`}>
            {index ? <Divider inset={ROW_INSET} /> : null}
            <Row
              onPress={() => {
                tap()
                store.dismissNotice(pc.id, notice.id)
                // A pull request alert is about no thread; it opens the pull request where the person reviews it.
                if (notice.url && !notice.taskId) void Linking.openURL(notice.url).catch(showError)
                else openThread(store.resolveChat(pc.id, notice.taskId))
              }}
              style={{ paddingVertical: 11 }}
            >
              <Bell size={16} color={c.warn} />
              <View style={{ flex: 1 }}>
                <T weight="500" numberOfLines={1}>
                  {notice.title}
                </T>
                <T size={font.caption} tone="muted" numberOfLines={1}>
                  {[multi ? pc.name : '', notice.body].filter(Boolean).join(' · ')}
                </T>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.dismiss}
                hitSlop={8}
                onPress={() => store.dismissNotice(pc.id, notice.id)}
              >
                <X size={16} color={c.muted} />
              </Pressable>
            </Row>
          </View>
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
  ) : null
  const background = store.computers.flatMap((pc) =>
    (store.activity[pc.id] ?? []).map((item) => ({ computerId: pc.id, computer: pc.name, item })),
  )
  const say = useSay()
  const [stopping, setStopping] = useState<Set<string>>(() => new Set())
  // As on the desktop: only work whose owner can stop it safely offers Stop; the host's list then drops it.
  const stopActivity = (computerId: string, activityId: string) => {
    const key = `${computerId}:${activityId}`
    if (stopping.has(key)) return
    tap()
    setStopping((all) => new Set(all).add(key))
    void store
      .invoke(computerId, 'activity.cancel', activityId)
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() =>
        setStopping((all) => {
          const next = new Set(all)
          next.delete(key)
          return next
        }),
      )
  }
  const actions = useTabActions()

  const chips = NEEDS_YOU_TABS.map((key) => ({
    key,
    label: tabLabel(key, t),
    count:
      key === 'brief'
        ? model.needsYou
        : key === 'running'
          ? model.running.length
          : key === 'learned'
            ? model.learnedCount
            : 0,
  }))

  const body = {
    brief: (
      <>
        <NeedsYouBrief model={model} where={(chat) => where(chat.computerId, chat.projectId)} />
        {missedSection}
      </>
    ),
    running: (
      <>
        {model.running.length ? (
          rows(model.running)
        ) : !background.length ? (
          <Nothing icon={Loader} title={t.noAgentsRunning} detail={t.noAgentsRunningHint} />
        ) : null}
        {background.length ? (
          <Section title={t.onComputer}>
            <View>
              {background.map(({ computerId, computer, item }, index) => (
                <View key={`${computerId}:${item.id}`}>
                  {index ? <Divider inset={ROW_INSET} /> : null}
                  <Row disabled style={{ paddingVertical: 11 }}>
                    <Activity size={16} color={c.soft} />
                    <View style={{ flex: 1 }}>
                      <T weight="500" numberOfLines={1}>
                        {say(item.label)}
                      </T>
                      <T size={font.caption} tone="muted" numberOfLines={1}>
                        {[multi ? computer : '', item.detail].filter(Boolean).join(' · ')}
                      </T>
                    </View>
                    {item.cancellable && store.isOnline(computerId) ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={say('Stop {0}', { 0: say(item.label) })}
                        disabled={stopping.has(`${computerId}:${item.id}`)}
                        hitSlop={8}
                        onPress={() => stopActivity(computerId, item.id)}
                      >
                        <T size={font.caption} weight="600" tone="accent">
                          {stopping.has(`${computerId}:${item.id}`) ? say('Stopping…') : say('Stop')}
                        </T>
                      </Pressable>
                    ) : null}
                  </Row>
                </View>
              ))}
            </View>
          </Section>
        ) : null}
      </>
    ),
    learned: model.learningReviews.length ? (
      <Section title={say('Waiting for you')} count={model.learningReviews.length}>
        <View>
          {model.learningReviews.map(({ computerId, job }, index) => (
            <WaitingReviewRow
              key={`${computerId}:${job.id}`}
              computerId={computerId}
              job={job}
              host={multi ? computerName(computerId) : undefined}
              divider={index > 0}
            />
          ))}
        </View>
      </Section>
    ) : (
      <Nothing icon={Sparkles} title={t.nothingToReview} detail={t.nothingToReviewHint} />
    ),
    completed: model.days.length ? (
      <>
        <ShipActivityList hostId={host} />
        {model.days.map((day) => (
          <Section key={day.label} title={t[day.label]} count={day.items.length}>
            {rows(day.items)}
          </Section>
        ))}
      </>
    ) : (
      <>
        <ShipActivityList hostId={host} />
        <Nothing icon={NeedsYouIcon} title={t.nothingFinished} detail={t.nothingFinishedHint} />
      </>
    ),
  }[tab]

  const content = (
    <>
      <Chips
        value={tab}
        onChange={choose}
        options={chips}
        lead={multi ? <HostChip all={allHosts} onAll={setAllHosts} /> : undefined}
      />
      {tab === 'brief' ? (
        // Routines and Usage open from here, where what they make and spend shows, rather than taking tabs of their own.
        <>
          <Row
            accessibilityLabel={t.routines}
            onPress={() => {
              tap()
              router.push('/routines')
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.l }}
          >
            <CalendarClock size={16} color={c.muted} />
            <T style={{ flex: 1 }}>{t.routines}</T>
            <ChevronRight size={16} color={c.muted} />
          </Row>
          <Row
            accessibilityLabel={say('Usage')}
            onPress={() => {
              tap()
              router.push('/usage')
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.l }}
          >
            <ChartColumn size={16} color={c.muted} />
            <T style={{ flex: 1 }}>{say('Usage')}</T>
            <ChevronRight size={16} color={c.muted} />
          </Row>
        </>
      ) : null}
      {body}
    </>
  )
  const refreshControl = <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={c.muted} />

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
