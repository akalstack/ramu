import { Alert, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Pause, Play, Trash2, Zap } from '../icons'
import type { Routine, RoutineRun } from '@ramu/shared/types'
import { font, space, useTheme } from '../theme'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { useStore } from '../runtime/store'
import { RUN_LABELS, describeRule, nextRunText, runTone, routineWriteProblem } from '../runtime/routineModel'
import { ago, useSay, useT } from '../i18n'
import { Divider, ROW_INSET, Row, T, paletteTone, tap } from './ui'
import { SwipeRow } from './SwipeRow'

export function useRoutineCommands(computerId: string, routine: Routine) {
  const auto = useBackgroundWork()
  const t = useT()
  const store = useStore()
  const computer = store.computers.find((pc) => pc.id === computerId)
  const run = async (action: () => Promise<unknown>) => {
    try {
      await action()
    } catch (e) {
      Alert.alert(routine.name, e instanceof Error ? e.message : String(e))
    }
  }
  return {
    paused: routine.state === 'paused',
    disabled: routineWriteProblem(computer, store.language) !== null,
    viewOnly: computer?.access === 'viewer',
    toggle: () => run(() => auto.pauseRoutine(computerId, routine.id, routine.state !== 'paused')),
    runNow: () => run(() => auto.runRoutineNow(computerId, routine.id)),
    remove: (after?: () => void) =>
      Alert.alert(routine.name, undefined, [
        { text: t.cancel, style: 'cancel' },
        {
          text: t.delete,
          style: 'destructive',
          onPress: () =>
            void run(async () => {
              await auto.deleteRoutine(computerId, routine.id)
              after?.()
            }),
        },
      ]),
  }
}

/** A routine in the list: its name, when it repeats, when it runs next, and how the last run went. */
export function RoutineRow({
  computerId,
  routine,
  lastRun,
  divider,
  host,
}: {
  computerId: string
  routine: Routine
  lastRun?: RoutineRun
  divider?: boolean
  /** The host that fires it, named when the list mixes hosts. */
  host?: string
}) {
  const { c } = useTheme()
  const t = useT()
  const say = useSay()
  const router = useRouter()
  const { language } = useStore()
  const commands = useRoutineCommands(computerId, routine)
  const dot = routine.state === 'active' ? c.ok : c.text3
  const upcoming = routine.state === 'active' && routine.nextRunAt !== null
  const next =
    upcoming && routine.rule.kind === 'once'
      ? null
      : upcoming
        ? say('Next {0}', { 0: nextRunText(routine, language) })
        : nextRunText(routine, language)
  return (
    <>
      {divider ? <Divider inset={ROW_INSET} /> : null}
      <SwipeRow
        background={c.window}
        fullSwipe
        actions={
          commands.disabled
            ? []
            : [
                {
                  icon: commands.paused ? Play : Pause,
                  label: commands.paused ? t.resume : t.pause,
                  color: c.primary,
                  onPress: () => void commands.toggle(),
                },
                { icon: Zap, label: t.runNow, color: c.need, onPress: () => void commands.runNow() },
                { icon: Trash2, label: t.delete, color: c.bad, onPress: () => commands.remove() },
              ]
        }
      >
        <Row
          onPress={() => {
            tap()
            router.push({ pathname: '/routines/[id]', params: { id: routine.id, computer: computerId } })
          }}
          style={{
            alignItems: 'flex-start',
            paddingVertical: 11,
          }}
        >
          <View style={{ width: 16, height: 20, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            {/* How the last run went sits on the name's line, where the other lists keep a row's age. */}
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
              <T
                weight="500"
                numberOfLines={1}
                tone={routine.state === 'active' ? 'text' : 'text2'}
                style={{ flex: 1 }}
              >
                {routine.name}
              </T>
              {lastRun ? (
                <T
                  size={font.caption}
                  tone={paletteTone(runTone(lastRun.status))}
                  style={{ fontVariant: ['tabular-nums'] }}
                >
                  {`${RUN_LABELS[lastRun.status][language]} ${ago(lastRun.dueAt)}`}
                </T>
              ) : null}
            </View>
            <T size={font.control} tone="text2" numberOfLines={1}>
              {[host, describeRule(routine.rule, language, routine.timezone, say)].filter(Boolean).join(' · ')}
            </T>
            {/* A one-time routine already names its moment in the line above. */}
            {next ? (
              <T size={font.control} tone="text2" numberOfLines={1}>
                {next}
              </T>
            ) : null}
          </View>
        </Row>
      </SwipeRow>
    </>
  )
}
