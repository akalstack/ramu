import { View } from 'react-native'
import { PLAN_STEPS } from '@ramu/shared/chat/planSteps'
import { useSay } from '../i18n'
import type { TranscriptItem } from '../runtime/types'
import { font, space } from '../theme'
import { StatusGlyph } from './StatusGlyph'
import { T } from './ui'

/** An agent's plan, each step with its status mark, which is read out with it. */
export function PlanSteps({ entries }: { entries: Extract<TranscriptItem, { kind: 'plan' }>['entries'] }) {
  const say = useSay()
  return (
    <View style={{ gap: space.s }}>
      {entries.map((entry, index) => (
        <View key={index} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.s }}>
          <View style={{ paddingTop: 1 }}>
            <StatusGlyph status={PLAN_STEPS[entry.status].glyph} label={null} />
          </View>
          <T
            size={font.control}
            tone="text2"
            style={{ flex: 1 }}
            accessibilityLabel={`${entry.content}, ${say(PLAN_STEPS[entry.status].label)}`}
          >
            {entry.content}
          </T>
        </View>
      ))}
    </View>
  )
}
