import { View } from 'react-native'
import { goalPips } from '@ramu/shared/workCards'
import { useSay } from '../i18n'
import { font, space, useTheme } from '../theme'
import { T } from './ui'

/**
 * How far a goal got, as on the desktop's goal row: pips for its automatic turns against the turn limit, then "turn N".
 * Without a limit only "turn N" shows; a paused goal says so instead of a turn.
 */
export function GoalPips({
  turns,
  limit,
  status,
  paused = false,
}: {
  turns: number
  limit: number | null
  status?: string
  paused?: boolean
}) {
  const say = useSay()
  const { c } = useTheme()
  const pips = goalPips({ turns, limit, status })
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, flexShrink: 0 }}>
      {pips ? (
        <View
          accessible
          accessibilityLabel={limit ? say('{0} of {1} turns', { 0: turns, 1: limit }) : say('turn {0}', { 0: turns })}
          style={{ flexDirection: 'row', gap: 3 }}
        >
          {Array.from({ length: pips.total }, (_, index) => (
            <View
              key={index}
              style={{
                width: 10,
                height: 3,
                borderRadius: 2,
                backgroundColor: index < pips.filled ? (status === 'completed' ? c.ok : c.run) : c.line2,
              }}
            />
          ))}
        </View>
      ) : null}
      <T size={font.caption} tone="text3" style={{ fontVariant: ['tabular-nums'] }}>
        {paused ? say('paused') : say('turn {0}', { 0: turns })}
      </T>
    </View>
  )
}
