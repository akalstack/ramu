import { useLoadState } from '../runtime/useLoadState'
import { LoadingLine } from './LoadingLine'
import { useCallback, useMemo, useState } from 'react'
import { Platform, View } from 'react-native'
import { useRouter } from 'expo-router'
import { CalendarClock, Plus } from '../icons'
import type { Routine } from '@ramu/shared/types'
import { shortHostName } from '@ramu/shared/hostLabel'
import { font, space } from '../theme'
import { useStore } from '../runtime/store'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { runsOf, sortRoutines, VIEW_ONLY_ROUTINE_NOTICE } from '../runtime/routineModel'
import { useSay, useT } from '../i18n'
import { FloatingActionButton } from './FloatingActionButton'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from './Screen'
import { TopFade } from './Glass'
import { Nothing } from './NeedsYouParts'
import { openNeedComputer, useTabActions } from './Overlays'
import { HostChip } from './HostChip'
import { RoutineRow } from './RoutineRow'
import { OfflineHostsLine, useOfflineEmpty } from './OfflineHosts'
import { useAwayHosts } from '../runtime/awayHosts'
import { Chip, T } from './ui'
import { filterRoutines, isReminder } from '@ramu/shared/routineTriggers'
import { PullRefresh } from './PullRefresh'

/** More → Routines: every host's routines, with New routine. */
export function WorkRoutines() {
  const say = useSay()
  const t = useT()
  const router = useRouter()
  const store = useStore()
  const auto = useBackgroundWork()
  const edge = useScrolledUnderBar(40)
  const pc = store.computers.find((x) => x.id === store.selected)
  // As on Threads: every host's routines in one list by default, or the host picked from the host chip. Each routine
  // still lives on, and is fired by, its own host; the row names it once there is more than one.
  const multi = store.computers.length > 1
  const [allHosts, setAllHosts] = useState(true)
  const [filter, setFilter] = useState<'all' | 'reminders'>('all')
  const merged = multi && allHosts
  const hosts = useMemo(
    () => (merged ? store.computers : store.computers.filter((x) => x.id === store.selected)),
    [merged, store.computers, store.selected],
  )
  const entries = useMemo(() => {
    const owner = new Map<Routine, string>()
    for (const host of hosts) for (const routine of auto.of(host.id).routines) owner.set(routine, host.id)
    return sortRoutines(filterRoutines([...owner.keys()], filter)).map((routine) => ({
      routine,
      computerId: owner.get(routine)!,
    }))
  }, [hosts, auto, filter])
  // Reminders narrow the list only when some routine is one; a filter already on stays until it is turned off.
  const hasReminders =
    filter === 'reminders' || hosts.some((host) => auto.of(host.id).routines.some((routine) => isReminder(routine)))
  const away = useAwayHosts(hosts)
  const offline = {
    hosts,
    away,
    saved: (id: string) => {
      const at = auto.of(id).routinesAt
      return at ? { at } : null
    },
  }
  const offlineEmpty = useOfflineEmpty(offline, CalendarClock)
  // Routines the phone holds show at once; only a first read from a host in reach, with none held, shows that it is loading.
  const load = useLoadState({
    hasData: entries.length > 0,
    loading: !hosts.every((host) => auto.of(host.id).loaded || host.status !== 'online'),
  })
  const errors = hosts.flatMap((host) => {
    const error = auto.of(host.id).error
    return error ? [merged ? `${host.name}: ${error}` : error] : []
  })
  // A view-only pairing cannot create here, but All hosts can still create on another host from the editor.
  const viewOnly = merged ? store.computers.every((x) => x.access === 'viewer') : pc?.access === 'viewer'
  const [refreshing, setRefreshing] = useState(false)
  const refresh = useCallback(async () => {
    setRefreshing(true)
    await Promise.all(hosts.filter((host) => host.status === 'online').map((host) => auto.reload(host.id)))
    setRefreshing(false)
  }, [auto, hosts])
  // With All hosts, a new routine starts on the selected host when it can take one, else on the first that can; the
  // editor's Runs on still moves it.
  const target = merged
    ? ([pc, ...store.computers].find((x) => x?.status === 'online' && x.access !== 'viewer') ?? pc)
    : pc
  const create = () => {
    if (viewOnly) return
    if (!target) openNeedComputer('none')
    else if (target.status === 'revoked') openNeedComputer('revoked')
    else if (target.status !== 'online') openNeedComputer('offline')
    else router.push({ pathname: '/routine-edit', params: { computer: target.id } })
  }
  // Android offers New routine as the floating button instead of a bar button.
  const actions = useTabActions(
    viewOnly || Platform.OS === 'android'
      ? null
      : { icon: Plus, label: t.newRoutine, systemIcon: 'plus', onPress: create },
  )
  return (
    <Screen>
      <Header large scrollEdge collapsed={edge.scrolled} title={say('Routines')} right={actions} />
      <PageScrollView
        ref={edge.ref}
        fullWidth
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: Platform.OS === 'android' ? 96 : space.xl * 2 }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
        refreshControl={<PullRefresh refreshing={refreshing} onRefresh={() => void refresh()} />}
      >
        <LargeTitle>{say('Routines')}</LargeTitle>
        {/* The host chip only once there is a host to choose; Reminders only once there are reminders to narrow to. */}
        {multi || hasReminders ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.l }}>
            {multi ? <HostChip all={merged} onAll={setAllHosts} /> : null}
            {hasReminders ? (
              <Chip
                label={say('Reminders')}
                selected={filter === 'reminders'}
                onPress={() => setFilter((current) => (current === 'reminders' ? 'all' : 'reminders'))}
              />
            ) : null}
          </View>
        ) : null}
        <View style={{ height: space.m }} />
        {viewOnly && (
          <T
            tone="text2"
            size={font.control}
            accessibilityRole="alert"
            style={{ paddingHorizontal: space.l, paddingBottom: space.m }}
          >
            {VIEW_ONLY_ROUTINE_NOTICE[store.language]}
          </T>
        )}
        {errors.map((error) => (
          <T key={error} tone="bad" size={font.control} style={{ paddingHorizontal: space.l, paddingBottom: space.m }}>
            {error}
          </T>
        ))}
        <OfflineHostsLine
          {...offline}
          note={say('Its routines run once it is back, unless another host stands by for them.')}
        />
        {entries.length ? (
          <View>
            {entries.map(({ routine, computerId }) => (
              <RoutineRow
                key={`${computerId}:${routine.id}`}
                computerId={computerId}
                routine={routine}
                offline={away.has(computerId)}
                host={merged ? shortHostName(store.computers.find((x) => x.id === computerId)?.name ?? '') : undefined}
                lastRun={runsOf(auto.of(computerId).runs, routine.id)[0]}
              />
            ))}
          </View>
        ) : offlineEmpty ? (
          offlineEmpty
        ) : load.state === 'empty' ? (
          // New routine is the header's (Android's floating) button; the empty list only says what routines do.
          <Nothing
            icon={CalendarClock}
            title={t.noRoutines}
            detail={viewOnly ? '' : `${t.noRoutinesHint} ${t.routinesHint}`}
          />
        ) : (
          <LoadingLine />
        )}
      </PageScrollView>
      {Platform.OS === 'ios' ? null : <TopFade visible={edge.scrolled} />}
      {viewOnly ? null : <FloatingActionButton icon={Plus} label={t.newRoutine} onPress={create} />}
    </Screen>
  )
}
