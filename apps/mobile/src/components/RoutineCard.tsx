import { useRouter } from 'expo-router'
import type { Routine } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { CalendarClock } from '../icons'
import { routineCardLines } from '../runtime/routineModel'
import { useAppLanguage } from '../runtime/store'
import { font, useTheme } from '../theme'
import { CardActions, CardAction, CardBody, CardHeader, CardLine, TranscriptCard } from './TranscriptCard'
import { T } from './ui'

/** A routine the agent set up from this thread, as on the desktop: what it is, when it next runs, Open and Edit. */
export function RoutineCard({ routine, computerId }: { routine: Routine; computerId: string }) {
  const say = useSay()
  const { c } = useTheme()
  const router = useRouter()
  const { facts, next } = routineCardLines(routine, useAppLanguage(), say)
  const params = { id: routine.id, computer: computerId }
  return (
    <TranscriptCard label={routine.name}>
      <CardHeader
        icon={<CalendarClock size={16} color={c.text2} />}
        title={routine.name}
        trailing={
          routine.state === 'paused' ? (
            <T size={font.caption} tone="text2">
              {say('Paused')}
            </T>
          ) : undefined
        }
      />
      <CardBody>
        {facts.map((fact) => (
          <CardLine key={fact}>{fact}</CardLine>
        ))}
        <CardLine tone="text">{next}</CardLine>
      </CardBody>
      <CardActions>
        <CardAction label={say('Open routine')} onPress={() => router.push({ pathname: '/routines/[id]', params })} />
        <CardAction label={say('Edit')} onPress={() => router.push({ pathname: '/routine-edit', params })} />
      </CardActions>
    </TranscriptCard>
  )
}
