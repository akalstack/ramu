import { useCallback, useMemo, useState } from 'react'
import { Platform, RefreshControl, View } from 'react-native'
import { useRouter } from 'expo-router'
import type { NoticeKind } from '@ramu/shared/chat/noticeRouting'
import { shortHostName } from '@ramu/shared/hostLabel'
import { snoozeUntil } from '@ramu/shared/reminders'
import {
  Bell,
  BellOff,
  BellRing,
  Check,
  CircleCheck,
  Clock,
  ExternalLink,
  Info,
  MessageCircleQuestion,
  OctagonX,
  Sparkles,
  Wrench,
  X,
} from '../icons'
import { ago, useSay } from '../i18n'
import { notificationRows, withNoticeKindMuted, type NotificationRow } from '../runtime/notificationList'
import { openPullRequestLink } from '../runtime/openPullRequest'
import { settingsHref } from '../runtime/settingsModel'
import { useStore } from '../runtime/store'
import { showError, showToast } from '../runtime/toast'
import { font, space, useTheme } from '../theme'
import { TopFade } from './Glass'
import { LIST_ROW_DIVIDER, ListRow } from './ListRow'
import { Nothing } from './NeedsYouParts'
import { useOpenThread } from './paneContext'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from './Screen'
import { SheetGroup, SheetOption } from './SheetOptions'
import { SwipeRow } from './SwipeRow'
import { Button, Divider, Sheet, T, tap } from './ui'

const MARKS = {
  question: MessageCircleQuestion,
  reminder: BellRing,
  model: Sparkles,
  error: OctagonX,
  success: CircleCheck,
  info: Info,
} as const

const failure = (error: unknown) => showError(error instanceof Error ? error.message : String(error))

/**
 * More → Notifications: what every paired host is keeping for the person, newest first, worded as the desktop's
 * notification list words it. A tap opens what a notice is about and takes it off every device; a swipe dismisses it;
 * a long press offers its other steps (**Fix it**, a reminder's **Done** and **Snooze 1 hour**, **Don't tell me about
 * this**). **Clear all** empties each host's list.
 */
export function NotificationList() {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const router = useRouter()
  const openThread = useOpenThread()
  const edge = useScrolledUnderBar()
  const [menu, setMenu] = useState<NotificationRow | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const hosts = useMemo(() => store.computers.map((pc) => pc.id), [store.computers])
  const rows = useMemo(() => notificationRows(store.notices, hosts, say), [store.notices, hosts, say])
  const multi = hosts.length > 1
  const hostName = (id: string) => shortHostName(store.computers.find((pc) => pc.id === id)?.name ?? '')
  // A view-only pairing reads a host's notices; dismissing, fixing and muting are the owner's.
  const writable = (host: string) =>
    store.isOnline(host) && store.computers.find((pc) => pc.id === host)?.access !== 'viewer'

  const refresh = useCallback(async () => {
    setRefreshing(true)
    await Promise.all(hosts.filter((host) => store.isOnline(host)).map((host) => store.refresh(host, true))).catch(
      () => {},
    )
    setRefreshing(false)
  }, [hosts, store])

  const open = (row: NotificationRow) => {
    const { target, host, notice } = row
    if (target?.kind === 'pull-request') openPullRequestLink(store, router, host, target.url)
    else if (target?.kind === 'usage') router.push('/usage')
    else if (target?.kind === 'models') {
      store.select(host)
      router.push(settingsHref('models'))
    } else if (target?.kind === 'artifact')
      router.push({ pathname: '/artifact/[computer]/[id]', params: { computer: host, id: target.artifactId } })
    else if (target?.kind === 'thread') openThread(store.resolveChat(host, target.taskId))
    else if (target?.kind === 'routine')
      router.push({ pathname: '/routines/[id]', params: { id: target.routineId, computer: host } })
    store.dismissNotice(host, notice.id)
  }
  const fix = ({ host, notice }: NotificationRow) =>
    void store.invoke(host, 'notices.fix', notice.id).then(({ taskId }) => {
      if (taskId) openThread(store.resolveChat(host, taskId))
    }, failure)
  // Done moves the routine on to its next time and Snooze brings the reminder back; either takes it off every device.
  const settle = ({ host, notice }: NotificationRow, snooze: boolean) => {
    if (!notice.routineId) return
    const work = snooze
      ? store.invoke(host, 'routines.snooze', notice.routineId, snoozeUntil('hour', Date.now()))
      : store.invoke(host, 'routines.markDone', notice.routineId)
    void work.then(() => store.dismissNotice(host, notice.id), failure)
  }
  const setMuted = (host: string, kind: NoticeKind, muted: boolean) =>
    store.invoke(host, 'settings.app.get').then((saved) => {
      const next = withNoticeKindMuted(saved, kind, muted)
      return next ? store.invoke(host, 'settings.app.set', next).then(() => true) : false
    })
  // Muting says where it can be undone, so a kind silenced by mistake is not lost for good.
  const mute = ({ host, notice }: NotificationRow, kind: NoticeKind) => {
    store.dismissNotice(host, notice.id)
    void setMuted(host, kind, true).then((changed) => {
      if (changed)
        showToast(
          `${say('You won’t be told about this kind again')}. ${say('Turn it back on in Settings → Notifications.')}`,
          { label: 'Undo', run: () => void setMuted(host, kind, false).catch(failure) },
        )
    }, failure)
  }
  const clearAll = () => {
    tap()
    for (const host of hosts) if (store.notices[host]?.length && writable(host)) store.clearNotices(host)
  }
  const later = (run: () => void) => {
    setMenu(null)
    // iOS presents what comes next only once this sheet has gone.
    setTimeout(run, 300)
  }
  const clearable = rows.some((row) => writable(row.host))

  return (
    <Screen>
      <Header large scrollEdge collapsed={edge.scrolled} title={say('Notifications')} />
      <PageScrollView
        ref={edge.ref}
        fullWidth
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: Platform.OS === 'android' ? 96 : space.xl * 2 }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={c.text2} />}
      >
        <LargeTitle>{say('Notifications')}</LargeTitle>
        {rows.length ? (
          <>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.s,
                paddingHorizontal: space.l,
                paddingBottom: space.s,
              }}
            >
              <T tone="text2" size={font.control} style={{ flex: 1, fontVariant: ['tabular-nums'] }}>
                {rows.length === 1 ? say('1 notification') : say('{0} notifications', { 0: rows.length })}
              </T>
              {clearable ? <Button kind="secondary" size="sm" title={say('Clear all')} onPress={clearAll} /> : null}
            </View>
            {rows.map((row, index) => {
              const Mark = MARKS[row.mark]
              const owner = writable(row.host)
              return (
                <View key={row.key}>
                  {index ? <Divider {...LIST_ROW_DIVIDER} /> : null}
                  <SwipeRow
                    background={c.window}
                    fullSwipe
                    actions={
                      owner
                        ? [
                            {
                              icon: X,
                              label: say('Dismiss notification'),
                              color: c.need,
                              onPress: () => store.dismissNotice(row.host, row.notice.id),
                              removes: true,
                            },
                          ]
                        : []
                    }
                  >
                    <ListRow
                      lead={
                        <Mark
                          size={18}
                          color={row.mark === 'error' ? c.bad : row.mark === 'success' ? c.ok : c.text2}
                          strokeWidth={1.7}
                        />
                      }
                      title={row.title}
                      reason={row.detail}
                      meta={ago(row.notice.at)}
                      end={multi ? hostName(row.host) : undefined}
                      accessibilityLabel={[row.title, row.detail].filter(Boolean).join('. ')}
                      accessibilityHint={say(row.openLabel)}
                      onPress={() => open(row)}
                      onLongPress={() => {
                        tap()
                        setMenu(row)
                      }}
                    />
                  </SwipeRow>
                </View>
              )
            })}
          </>
        ) : (
          <Nothing
            icon={Bell}
            title={say('You are all caught up')}
            detail={say('Notifications from your hosts will appear here.')}
          />
        )}
      </PageScrollView>
      {Platform.OS === 'ios' ? null : <TopFade visible={edge.scrolled} />}
      <Sheet open={!!menu} onClose={() => setMenu(null)} title={menu?.title}>
        {menu ? (
          <SheetGroup>
            {menu.fix && writable(menu.host) ? (
              <SheetOption icon={Wrench} title={say('Fix it')} onPress={() => later(() => fix(menu))} />
            ) : null}
            {menu.reminder && writable(menu.host) ? (
              <>
                <SheetOption icon={Check} title={say('Done')} onPress={() => later(() => settle(menu, false))} />
                <SheetOption
                  icon={Clock}
                  title={say('Snooze 1 hour')}
                  onPress={() => later(() => settle(menu, true))}
                />
              </>
            ) : null}
            {menu.target ? (
              <SheetOption icon={ExternalLink} title={say(menu.openLabel)} onPress={() => later(() => open(menu))} />
            ) : null}
            {menu.mutes && writable(menu.host) ? (
              <SheetOption
                icon={BellOff}
                title={say("Don't tell me about this")}
                onPress={() => later(() => mute(menu, menu.mutes!))}
              />
            ) : null}
            {writable(menu.host) ? (
              <SheetOption
                icon={X}
                title={say('Dismiss notification')}
                onPress={() => later(() => store.dismissNotice(menu.host, menu.notice.id))}
              />
            ) : null}
          </SheetGroup>
        ) : null}
      </Sheet>
    </Screen>
  )
}
