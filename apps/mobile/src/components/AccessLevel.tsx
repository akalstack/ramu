import type { LucideProps } from 'lucide-react-native'
import Svg, { Rect } from 'react-native-svg'
import type { Icon } from './ui'

/**
 * How much an access mode lets an agent do without asking, as one to three rising bars, as on the desktop: the modes
 * read as steps of one scale rather than unrelated icons.
 */
export const accessLevelIcon = (level: 1 | 2 | 3): Icon =>
  function AccessLevelIcon({ size = 14, color = 'currentColor', style }: LucideProps) {
    const side = Number(size)
    return (
      <Svg width={side} height={side} viewBox="0 0 14 14" style={style}>
        {[0, 1, 2].map((step) => (
          <Rect
            key={step}
            x={1 + step * 4.5}
            y={9 - step * 3.5}
            width={3}
            height={4 + step * 3.5}
            rx={1}
            fill={color}
            opacity={step < level ? 1 : 0.25}
          />
        ))}
      </Svg>
    )
  }
