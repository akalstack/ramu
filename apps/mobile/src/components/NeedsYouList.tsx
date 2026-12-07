import { ArtifactNotices } from './ArtifactNotices'
import { useCallback, useState } from 'react'
import { Linking, Platform, Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocalSearchParams } from 'expo-router'
import { Activity, Bell, CircleCheck, Sparkles, X } from '../icons'
import { font, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { quietHosts, useBackgroundWork } from '../runtime/backgroundWork'
import { quietInput } from '@ramu/shared/goneQuiet'
import { ShipActivityList } from './ShipActivity'
import { buildNeedsYou, needsYouTabOf, type NeedsYouChat } from '../runtime/needsYou'
import { connectionPending } from '../runtime/hostConnection'
import { useNeedsYouCount } from '../runtime/needsYouWaiting'
import { STANDALONE } from '../runtime/types'
import { useSay, useT, type Strings } from '../i18n'
import { showError } from '../runtime/toast'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from './Screen'
import { TopFade } from './Glass'
import { NeedsYouBrief, NeedsYouLastSeen } from './NeedsYouBrief'
import { WaitingReviewRow } from './LearningReviews'
import { MorningBriefCard, useMorningBriefs } from './MorningBrief'
import { Reminders } from './Reminders'
import { LiveIncidents } from './LiveIncidents'
import { StrandedThreads } from './ContinueFromCheckpoint'
import { HeldThreads } from './HeldThreads'
import { Chips, Nothing, Section } from './NeedsYouParts'
import { HostChip } from './HostChip'
import { GoneQuietSection, NotUrgentRules } from './GoneQuiet'
import { useTabActions } from './Overlays'
import { Divider, ROW_INSET, Row, T, tap } from './ui'
import { ListPane } from './ListPane'
import { ThreadOrigin, useOpenThread } from './paneContext'

// Remembered for the session, so coming back to the tab shows the chip you left it on.
let lastTab: PhoneNeedsYouTab = 'brief'

/** The desktop's two: what waits on you, and what was learned. Running and finished threads are in Work. */
const PHONE_TABS = ['brief', 'learned'] as const
type PhoneNeedsYouTab = (typeof PHONE_TABS)[number]
const phoneTabOf = (value: unknown): PhoneNeedsYouTab => (needsYouTabOf(value) === 'learned' ? 'learned' : 'brief')

function tabLabel(tab: PhoneNeedsYouTab, t: Strings) {
  return { brief: t.tabBrief, learned: t.tabLearned }[tab]
}

/**
 * Needs you, as on the desktop. **Needs you** lists what waits on the person, most urgent first (questions, approvals,
 * threads held by cleanup, threads stuck on an offline host, live apps down, failures, pull requests waiting, the rest, reminders, what has gone
 * quiet), then one morning brief card for every host; its count is the tab bar's badge. **Learned** holds learning
 * reviews waiting for Apply, Not urgent rules and what Ship did on its own. As a pane (`pane`) it sits beside a thread
 * opened from it on a wide window, and a thread picked there replaces that one in place.
 */
export function NeedsYouList({ pane }: { pane?: boolean }) {
  const { c } = useTheme()
  const t = useT()
  const openThread = useOpenThread()
  const store = useStore()
  const auto = useBackgroundWork()
  // As on Threads: every host at once by default, or the host picked from the host chip.
  const [allHosts, setAllHosts] = useState(true)
  const host = allHosts || store.computers.length < 2 ? null : store.selected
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
  const waiting = useNeedsYouCount({ host, model })
  const params = useLocalSearchParams<{ tab?: string }>()
  const [tab, setTab] = useState<PhoneNeedsYouTab>(() => (params.tab ? phoneTabOf(params.tab) : lastTab))
  const choose = (next: PhoneNeedsYouTab) => {
    lastTab = next
    setTab(next)
  }
  // A tab or notification can ask for a particular chip.
  const [seenParam, setSeenParam] = useState(params.tab)
  if (params.tab !== seenParam) {
    setSeenParam(params.tab)
    if (params.tab) choose(phoneTabOf(params.tab))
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
  const place = (computerId: string, projectId: string) =>
    [projectName(computerId, projectId), multi ? computerName(computerId) : undefined].filter(Boolean).join(' · ')
  const onlineHosts = store.computers
    .filter((pc) => pc.status === 'online' && (!host || pc.id === host))
    .map((pc) => pc.id)
  const briefs = useMorningBriefs(onlineHosts)
  // What a brief card already shows is not listed again below it.
  const onBrief = new Set(
    briefs.briefs.flatMap(({ host: id, brief }) => brief.alerts.map((alert) => `${id}:${alert.id}`)),
  )
  // Notices a computer keeps for every device until the thread is looked at, as the old activity sheet listed them.
  const missed = store.computers
    .filter((pc) => !host || pc.id === host)
    // Reminders, live apps that went down and the morning brief have their own sections, with their own actions.
    .flatMap((pc) =>
      (store.notices[pc.id] ?? [])
        .filter(
          (notice) =>
            notice.kind !== 'reminder' &&
            notice.kind !== 'incident' &&
            notice.kind !== 'brief' &&
            !onBrief.has(`${pc.id}:${notice.id}`),
        )
        .map((notice) => ({ pc, notice })),
    )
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
              <Bell size={16} color={c.need} />
              <View style={{ flex: 1 }}>
                <T weight="500" numberOfLines={1}>
                  {notice.title}
                </T>
                <T size={font.caption} tone="text2" numberOfLines={1}>
                  {[multi ? pc.name : '', notice.body].filter(Boolean).join(' · ')}
                </T>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.dismiss}
                hitSlop={8}
                onPress={() => store.dismissNotice(pc.id, notice.id)}
              >
                <X size={16} color={c.text2} />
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

  const quietRules = quietHosts(store.computers, auto.of).filter(
    (entry) => (!host || entry.computerId === host) && entry.snapshot.rules.length,
  )
  const where = (chat: { computerId: string; projectId: string }) => place(chat.computerId, chat.projectId)
  const chips = PHONE_TABS.map((key) => ({
    key,
    label: tabLabel(key, t),
    count: key === 'brief' ? waiting : model.learnedCount,
  }))

  const body = {
    brief: (
      <>
        {waiting ||
        model.offline.waiting.length ||
        model.offline.failed.length ||
        model.offline.pullRequests.length ? null : (
          <Nothing
            icon={CircleCheck}
            title={say('Nothing waits on you')}
            detail={say('Questions, approvals and anything else that needs you show up here.')}
          />
        )}
        <NeedsYouBrief model={model} where={where} places={['questions', 'approvals']} lead />
        <HeldThreads host={host} />
        <StrandedThreads />
        <LiveIncidents host={host} />
        <ArtifactNotices host={host} />
        <NeedsYouBrief model={model} where={where} places={['failed', 'reviews', 'other']} />
        <Reminders host={host} />
        <GoneQuietSection
          items={model.quiet}
          where={(computerId, item) =>
            item.projectId
              ? place(computerId, item.projectId)
              : [item.mailbox, multi ? computerName(computerId) : undefined].filter(Boolean).join(' · ')
          }
        />
        <NeedsYouLastSeen model={model} where={where} />
        {missedSection}
        {background.length ? (
          <Section title={t.onComputer}>
            <View>
              {background.map(({ computerId, computer, item }, index) => (
                <View key={`${computerId}:${item.id}`}>
                  {index ? <Divider inset={ROW_INSET} /> : null}
                  <Row disabled style={{ paddingVertical: 11 }}>
                    <Activity size={16} color={c.text2} />
                    <View style={{ flex: 1 }}>
                      <T weight="500" numberOfLines={1}>
                        {say(item.label)}
                      </T>
                      <T size={font.caption} tone="text2" numberOfLines={1}>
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
        <MorningBriefCard briefs={briefs.briefs} onChanged={briefs.reload} />
      </>
    ),
    learned: (
      <>
        {model.learningReviews.length || quietRules.length ? (
          <>
            {model.learningReviews.length ? (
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
            ) : null}
            <NotUrgentRules hosts={quietRules} hostName={(id) => (multi ? computerName(id) : undefined)} />
          </>
        ) : (
          <Nothing icon={Sparkles} title={t.nothingToReview} detail={t.nothingToReviewHint} />
        )}
        {/* What Ship did on its own waits on nobody, so it sits with what was learned rather than under Needs you. */}
        <ShipActivityList hostId={host} />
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
      {body}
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
