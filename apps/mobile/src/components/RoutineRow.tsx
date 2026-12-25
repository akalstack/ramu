import { Alert, View } from 'react-native'
import { useRouter } from 'expo-router'
import { routineAgent } from '@ramu/shared/chat/threadProviders'
import { ProviderIcon } from './Logos'
import { Pause, Play, Trash2, X, Zap } from '../icons'
import type { Routine, RoutineRun } from '@ramu/shared/types'
import { font, space, useTheme } from '../theme'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { useStore } from '../runtime/store'
import { showProgress } from '../runtime/toast'
import { RUN_LABELS, describeRule, nextRunText, runTone, routineWriteProblem } from '../runtime/routineModel'
import { ago, useSay, useT } from '../i18n'
import { KIND_TAGS, routineKind } from '@ramu/shared/routineKind'
import { isWait, waitLabel } from '@ramu/shared/routineWaits'
import { destinationFlag } from '@ramu/shared/routineDestination'
import { Row, T, paletteTone } from './ui'
import { SwipeRow } from './SwipeRow'
import { OfflineMark } from './OfflineHosts'
import { ROW_HEIGHT, ROW_LINE_GAP } from '@ramu/shared/tokens'

export function useRoutineCommands(computerId: string, routine: Routine) {
  const auto = useBackgroundWork()
  const t = useT()
  const say = useSay()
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
    runNow: () => run(() => showProgress(say('Starting…'), auto.runRoutineNow(computerId, routine.id))),
    /** A wait is called off at once: it is cheap to ask for again and leaves no threads behind. */
    cancel: (after?: () => void) =>
      run(() => {
        const gone = auto.deleteRoutine(computerId, routine.id)
        after?.()
        return gone
      }),
    remove: (after?: () => void) =>
      Alert.alert(routine.name, undefined, [
        { text: t.cancel, style: 'cancel' },
        {
          text: t.delete,
          style: 'destructive',
          onPress: () =>
            void run(() => {
              const gone = auto.deleteRoutine(computerId, routine.id)
              after?.()
              return gone
            }),
        },
      ]),
  }
}

/** A routine in the list, as a two-line row: its name and how the last run went, then when it runs next. */
export function RoutineRow({
  computerId,
  routine,
  lastRun,
  host,
  offline = false,
}: {
  computerId: string
  routine: Routine
  lastRun?: RoutineRun
  /** The host that fires it, named when the list mixes hosts. */
  host?: string
  /** What this phone last read of a host that is offline now. */
  offline?: boolean
}) {
  const { c } = useTheme()
  const t = useT()
  const say = useSay()
  const router = useRouter()
  const { language } = useStore()
  const commands = useRoutineCommands(computerId, routine)
  const dot = routine.state === 'active' ? c.ok : c.text3
  const upcoming = routine.state === 'active' && routine.nextRunAt !== null
  // Its next run is on the routine's own page; the list says only when it is not coming (paused or none due).
  const state = upcoming ? null : nextRunText(routine, language)
  const wait = isWait(routine)
  // Where it runs leads the line; a destination that is gone says so there, in red.
  const destination = routine.destination ?? null
  const flag = destinationFlag(destination)
  const place = flag
    ? say(flag)
    : destination?.title
      ? say(destination.kind === 'chat' ? 'In project {0}' : 'In thread {0}', { 0: destination.title })
      : null
  const agent = routineAgent(routine)
  return (
    <>
      <SwipeRow
        background={c.window}
        // A full swipe on a wait would call it off with no way back.
        fullSwipe={!wait}
        actions={
          commands.disabled
            ? []
            : wait
              ? [{ icon: X, label: say('Cancel'), color: c.bad, onPress: () => void commands.cancel() }]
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
            router.push({ pathname: '/routines/[id]', params: { id: routine.id, computer: computerId } })
          }}
          style={{ minHeight: ROW_HEIGHT.phone }}
        >
          <View style={{ width: 16, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: ROW_LINE_GAP }}>
            {/* How the last run went sits on the name's line, where the other lists keep a row's age. */}
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
              <T
                weight="500"
                numberOfLines={1}
                tone={routine.state === 'active' && !offline ? 'text' : 'text2'}
                style={{ flex: 1 }}
              >
                {routine.name}
              </T>
              {offline ? (
                <View style={{ alignSelf: 'center' }}>
                  <OfflineMark />
                </View>
              ) : null}
              {agent ? (
                <View accessible accessibilityLabel={agent.label} style={{ alignSelf: 'center' }}>
                  <ProviderIcon provider={agent.provider} size={12} />
                </View>
              ) : null}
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
            {/* Under the name: the host once the list mixes hosts, when it repeats, and whether it is held. */}
            <T size={font.control} tone={flag ? 'bad' : 'text2'} numberOfLines={2}>
              {[
                // What it does and costs, unless where it ran is gone and says so instead.
                flag ? null : say(KIND_TAGS[routineKind(routine)]),
                place,
                host,
                wait
                  ? waitLabel(routine, say, language === 'id' ? 'id-ID' : 'en-US')
                  : describeRule(routine.rule, language, routine.timezone, say),
                wait ? null : state,
              ]
                .filter(Boolean)
                .join(' · ')}
            </T>
          </View>
        </Row>
      </SwipeRow>
    </>
  )
}
