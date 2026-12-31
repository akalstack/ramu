import { useCallback, useState, type ReactNode } from 'react'
import { Platform, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { briefRowHost, briefRowSubject, briefRows, isHostRow, type BriefRow } from '@ramu/shared/needsYou'
import { heldText } from '@ramu/shared/needsYouReasons'
import { learningCounts, learningLine } from '@ramu/shared/learningReviews'
import { NEEDS_YOU_PLACE_TITLES, TRIAGE_TITLES } from '@ramu/shared/needsYouOrder'
import { Bell, BellRing, CircleCheck, CloudOff, GitBranch, Sparkles } from '../icons'
import { ago, useSay, useT } from '../i18n'
import { font, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { triageGroups, type TriageItem } from '../runtime/needsYouItems'
import { useStranded, useTriageItems } from '../runtime/needsYouWaiting'
import { STANDALONE } from '../runtime/types'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from './Screen'
import { TopFade } from './Glass'
import { BriefRowSheet, useBriefRow } from './NeedsYouBrief'
import { LearningReviewActions } from './LearningReviews'
import { ReminderActions } from './Reminders'
import { RowMark, ThreadMark } from './ThreadMark'
import { ContinueActions, useLost } from './ContinueFromCheckpoint'
import { HeldActions } from './HeldThreads'
import { Nothing, Section } from './NeedsYouParts'
import { HostChip } from './HostChip'
import { ListRow } from './ListRow'
import { useTabActions } from './Overlays'
import { Sheet, T, type Tone } from './ui'
import { ListPane } from './ListPane'
import { ThreadOrigin } from './paneContext'
import { PullRefresh } from './PullRefresh'

/**
 * Needs you: one triage list across every host for things the person must decide or answer, grouped into
 * **Decide**, **Failed** and **Ready for review**. Tapping a row opens a sheet with its steps. Its count is the tab
 * bar's badge. As a pane (`pane`) it sits beside a thread opened from it on a wide window.
 */
export function NeedsYouList({ pane }: { pane?: boolean }) {
  const t = useT()
  const say = useSay()
  const store = useStore()
  const auto = useBackgroundWork()
  // As on Work: every host at once by default, or the host picked from the host chip.
  const [allHosts, setAllHosts] = useState(true)
  const host = allHosts || store.computers.length < 2 ? null : store.selected
  // The same model the tab's badge counts, so the screen lists exactly what the badge says.
  const model = auto.needsYouOf(host)
  const items = useTriageItems(host)
  const [selected, setSelected] = useState<string | null>(null)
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
  const actions = useTabActions()
  const lastSeen = briefRows(model.offline)
  const current = selected ? items.find((item) => item.id === selected) : undefined

  const content = (
    <>
      {multi ? (
        <View
          style={{
            flexDirection: 'row',
            paddingHorizontal: space.l,
            paddingBottom: space.m,
          }}
        >
          <HostChip all={allHosts} onAll={setAllHosts} />
        </View>
      ) : null}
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
            {rows.map((item) => (
              <View key={item.id}>
                <TriageRow item={item} hostName={hostName} place={place} onPress={() => setSelected(item.id)} />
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
            {lastSeen.map((row) => (
              <View
                key={`${row.kind}:${isHostRow(row) ? `${briefRowHost(row)}:${briefRowSubject(row)}` : row.chat.id}`}
              >
                <OfflineRow row={row} />
              </View>
            ))}
          </View>
        </Section>
      ) : null}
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
  const refreshControl = <PullRefresh refreshing={refreshing} onRefresh={() => void refresh()} />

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

/**
 * One Needs you row: a thread's repository icon, or a mark for what else asks, then the title, how it stands (the
 * primary accent for what waits on you, red for what failed) and its age, then one muted line of what it asks with where it is (project · host) at the end.
 */
function TriageRow({
  item,
  hostName,
  place,
  onPress,
}: {
  item: TriageItem
  hostName: (id: string) => string | undefined
  place: (computerId: string, projectId: string) => string
  onPress: () => void
}) {
  if (item.kind === 'row')
    return (
      <ThreadTriageRow
        row={item.row}
        at={item.at}
        where={
          isHostRow(item.row)
            ? (hostName(briefRowHost(item.row)) ?? '')
            : place(item.row.chat.computerId, item.row.chat.projectId ?? STANDALONE)
        }
        onPress={onPress}
      />
    )
  return (
    <OtherTriageRow item={item} where={item.kind === 'stranded' ? '' : (hostName(item.host) ?? '')} onPress={onPress} />
  )
}

function ThreadTriageRow({
  row,
  at,
  where,
  onPress,
}: {
  row: BriefRow
  at: number
  where: string
  onPress: () => void
}) {
  const { title, detail, look, chat, Mark, toneColor } = useBriefRow(row)
  return (
    <ListRow
      // A host's own row has no repository, so its mark leads.
      {...(isHostRow(row)
        ? {
            lead: <Mark size={18} color={toneColor} />,
            ...(look.tone === 'bad' ? { badge: 'failed' as const } : {}),
          }
        : {
            lead: <RowMark chat={chat ?? { projectId: STANDALONE }} computerId={row.chat.computerId} />,
            mark: <Mark size={14} color={toneColor} />,
          })}
      title={title}
      reason={detail}
      {...(where ? { end: where } : {})}
      meta={at ? ago(at) : undefined}
      onPress={onPress}
    />
  )
}

function OtherTriageRow({
  item,
  where,
  onPress,
}: {
  item: Exclude<TriageItem, { kind: 'row' }>
  where: string
  onPress: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const look = otherLook(item, say)
  const Mark = look.mark
  const color = look.tone === 'bad' ? c.bad : look.tone === 'need' ? c.accent : c.text2
  return (
    <ListRow
      {...(item.kind === 'held'
        ? {
            lead: <ThreadMark computerId={item.host} projectId={item.held.projectId} />,
            mark: <Mark size={14} color={color} />,
          }
        : { lead: <Mark size={18} color={color} /> })}
      {...(look.tone === 'bad' ? { badge: 'failed' as const } : {})}
      title={look.title}
      reason={look.detail}
      {...(where ? { end: where } : {})}
      meta={item.at ? ago(item.at) : undefined}
      onPress={onPress}
    />
  )
}

/** What a row that is not a thread's own shows: its mark, title, reason and the reason's tone. */
function otherLook(
  item: Exclude<TriageItem, { kind: 'row' }>,
  say: ReturnType<typeof useSay>,
): { mark: typeof Bell; title: string; detail: string; tone: Tone } {
  switch (item.kind) {
    case 'held':
      return { mark: GitBranch, title: item.held.title, detail: heldText(item.held, say), tone: 'need' }
    case 'learning': {
      const line = learningLine(item.review.job)
      return {
        mark: Sparkles,
        title: item.review.job.sessionTitle ?? say('Thread'),
        detail: line ? learningCounts(line.waiting, say) : '',
        tone: 'need',
      }
    }
    case 'stranded':
      return {
        mark: CloudOff,
        title: item.copy.title,
        detail: say('{0} is offline', { 0: item.copy.hostName }),
        tone: 'bad',
      }
    case 'notice':
      return {
        mark: BellRing,
        title: item.notice.title,
        detail: item.notice.body !== item.notice.title ? item.notice.body : '',
        tone: 'need',
      }
  }
}

/** The sheet a Needs you row opens: what it is in full and its steps. Taking a step closes it. */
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
  let body: ReactNode
  let where = ''
  switch (item.kind) {
    case 'row': {
      const chat = isHostRow(item.row) ? undefined : item.row.chat
      const full = chat && store.chats.find((entry) => entry.id === chat.id)
      where = full ? place(full.computerId, full.projectId) : (hostName(item.host) ?? '')
      body = <BriefRowSheet row={item.row} acted={close} />
      break
    }
    case 'held':
      where = place(item.host, item.held.projectId)
      body = (
        <SheetText title={item.held.title} detail={heldText(item.held, say)}>
          <HeldActions host={item.host} held={item.held} acted={close} />
        </SheetText>
      )
      break
    case 'learning': {
      const line = learningLine(item.review.job)
      where = hostName(item.host) ?? ''
      body = (
        <SheetText
          title={item.review.job.sessionTitle ?? say('Thread')}
          detail={line ? learningCounts(line.waiting, say) : ''}
        >
          <LearningReviewActions computerId={item.host} job={item.review.job} acted={close} />
        </SheetText>
      )
      break
    }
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
    case 'notice':
      where = hostName(item.host) ?? ''
      body = (
        <SheetText title={item.notice.title} detail={item.notice.body !== item.notice.title ? item.notice.body : ''}>
          <ReminderActions host={item.host} notice={item.notice} acted={close} />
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
    </View>
  )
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
      {...(chat
        ? {
            lead: <RowMark chat={chat} computerId={chat.computerId} />,
            mark: <Mark size={14} color={c.text3} />,
          }
        : { lead: <Mark size={18} color={c.text3} />, badge: 'idle' as const })}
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
