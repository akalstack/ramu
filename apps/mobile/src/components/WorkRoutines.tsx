import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { Platform, RefreshControl, View } from 'react-native'
import { useRouter } from 'expo-router'
import { CalendarClock, Plus } from '../icons'
import type { Routine } from '@ramu/shared/types'
import { shortHostName } from '@ramu/shared/hostLabel'
import { font, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { runsOf, sortRoutines, VIEW_ONLY_ROUTINE_NOTICE } from '../runtime/routineModel'
import { useSay, useT } from '../i18n'
import { FloatingActionButton } from './FloatingActionButton'
import { GlassButton, Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from './Screen'
import { TopFade } from './Glass'
import { Nothing } from './NeedsYouParts'
import { openNeedComputer, useTabActions } from './Overlays'
import { HostChip } from './HostChip'
import { RoutineRow } from './RoutineRow'
import { Segmented, T } from './ui'
import { filterRoutines } from '@ramu/shared/routineTriggers'

/** Work → Routines: every host's routines, with New routine. */
export function WorkRoutines({ tabs }: { tabs: ReactNode }) {
  const say = useSay()
  const { c } = useTheme()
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
  const anyOnline = hosts.some((host) => host.status === 'online')
  const loaded = hosts.every((host) => auto.of(host.id).loaded || host.status !== 'online')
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
      <Header back={false} large scrollEdge collapsed={edge.scrolled} title={say('Work')} right={actions} />
      <PageScrollView
        fullWidth
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: Platform.OS === 'android' ? 96 : space.xl * 2 }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={c.muted} />}
      >
        <LargeTitle>{say('Work')}</LargeTitle>
        {tabs}
        <View style={{ flexDirection: 'row', paddingHorizontal: space.l }}>
          <HostChip all={merged} onAll={multi ? setAllHosts : undefined} />
        </View>
        <View style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
          <Segmented
            small
            value={filter}
            onChange={setFilter}
            options={[
              { key: 'all', label: say('All') },
              { key: 'reminders', label: say('Reminders') },
            ]}
          />
        </View>
        <T
          tone="muted"
          size={font.control}
          style={{ paddingHorizontal: space.l, paddingTop: space.m, paddingBottom: space.m, lineHeight: 19 }}
        >
          {t.routinesHint}
        </T>
        {viewOnly && (
          <T
            tone="muted"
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
        {entries.length ? (
          <View>
            {entries.map(({ routine, computerId }, i) => (
              <RoutineRow
                key={`${computerId}:${routine.id}`}
                computerId={computerId}
                routine={routine}
                host={merged ? shortHostName(store.computers.find((x) => x.id === computerId)?.name ?? '') : undefined}
                lastRun={runsOf(auto.of(computerId).runs, routine.id)[0]}
                divider={i > 0}
              />
            ))}
          </View>
        ) : loaded || !anyOnline ? (
          <View>
            <Nothing
              icon={CalendarClock}
              title={t.noRoutines}
              detail={viewOnly ? '' : anyOnline ? t.noRoutinesHint : t.offlineNeeded}
            />
            {/* Android's floating button already offers it. */}
            {anyOnline && !viewOnly && Platform.OS !== 'android' ? (
              <View style={{ alignItems: 'center' }}>
                <GlassButton primary title={t.newRoutine} icon={Plus} onPress={create} />
              </View>
            ) : null}
          </View>
        ) : null}
      </PageScrollView>
      {Platform.OS === 'ios' ? null : <TopFade visible={edge.scrolled} />}
      {viewOnly ? null : <FloatingActionButton icon={Plus} label={t.newRoutine} onPress={create} />}
    </Screen>
  )
}
