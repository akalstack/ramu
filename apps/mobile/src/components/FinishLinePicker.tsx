import { View } from 'react-native'
import { FINISH_LINES, FINISH_LINE_LABEL, type FinishLine } from '@ramu/shared/ship'
import { Check } from '../icons'
import { useSay } from '../i18n'
import { font, space, useTheme } from '../theme'
import { Row, T } from './ui'

/**
 * Where a project's shipping stops, the same in its Delivery sheet and when it is added: each finish line the
 * repository allows once, as a row, the one Ramu suggests marked inline, and under them what Ramu does and what is left
 * for the person with the line picked.
 */
export function FinishLinePicker({
  value,
  marked,
  markLabel,
  allowed,
  description,
  disabled,
  onChange,
}: {
  value: FinishLine
  /** The finish line Ramu suggests or recommends, tagged inline with `markLabel`. */
  marked: FinishLine
  markLabel: string
  allowed: readonly FinishLine[]
  /** What the picked finish line does, from `shipExplanation` or `finishLineHelp`. */
  description: readonly string[]
  disabled?: boolean
  onChange: (line: FinishLine) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  return (
    <View style={{ gap: space.xs }}>
      <T size={font.caption} tone="text2" weight="600">
        {say('Finish line')}
      </T>
      <View accessibilityRole="radiogroup" accessibilityLabel={say('Finish line')}>
        {FINISH_LINES.filter((line) => allowed.includes(line)).map((line) => (
          <Row
            key={line}
            accessibilityRole="radio"
            accessibilityState={{ selected: value === line, disabled: !!disabled }}
            disabled={disabled}
            onPress={() => onChange(line)}
          >
            <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.s }}>
              <T size={font.control} weight={value === line ? '600' : undefined} style={{ flexShrink: 1 }}>
                {say(FINISH_LINE_LABEL[line])}
              </T>
              {line === marked ? (
                <T size={font.caption} tone="text2">
                  {markLabel}
                </T>
              ) : null}
            </View>
            {value === line ? <Check size={18} color={c.accent} /> : null}
          </Row>
        ))}
      </View>
      {description.map((line) => (
        <T key={line} size={font.caption} tone="text2">
          {line}
        </T>
      ))}
    </View>
  )
}
