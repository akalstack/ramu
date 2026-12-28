import { useRouter } from 'expo-router'
import { routineRunsOn } from '@ramu/shared/chat/threadCard'
import type { Routine } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { CalendarClock } from '../icons'
import { routineCardLines } from '../runtime/routineModel'
import { useAppLanguage } from '../runtime/store'
import { useTheme } from '../theme'
import { RowAction, RowActions, RowText, TranscriptRow } from './TranscriptRow'

/** A routine the agent set up from this thread, as on the desktop: what it is, when it next runs, and Edit. A press opens it. */
export function RoutineCard({ routine, computerId }: { routine: Routine; computerId: string }) {
  const say = useSay()
  const { c } = useTheme()
  const router = useRouter()
  const { facts, next } = routineCardLines(routine, useAppLanguage(), say)
  const params = { id: routine.id, computer: computerId }
  return (
    <TranscriptRow
      label={routine.name}
      icon={<CalendarClock size={14} color={c.text2} />}
      state={routine.state === 'paused' ? { text: say('Paused'), tone: 'muted' } : undefined}
      title={routine.name}
      card
      meta={[say('Routine'), next]}
      runs={routineRunsOn(routine, say)}
      hint={say('Open routine')}
      onPress={() => router.push({ pathname: '/routines/[id]', params })}
      ongoing={routine.state !== 'paused'}
      memoryKey={`routine:${routine.id}`}
    >
      {facts.map((fact) => (
        <RowText key={fact}>{fact}</RowText>
      ))}
      <RowActions>
        <RowAction label={say('Edit')} onPress={() => router.push({ pathname: '/routine-edit', params })} />
      </RowActions>
    </TranscriptRow>
  )
}
