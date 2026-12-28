import type { LucideIcon, LucideProps } from 'lucide-react-native'
import { Path, Rect, Svg } from 'react-native-svg'

/**
 * An icon of Ramu's own, drawn on the icon set's 24px grid and taking the same props. The icon set can make one too, but
 * only through its index, which would put every icon it has in the app.
 */
export function drawnIcon(
  paths: readonly string[],
  frame?: { x: string; y: string; width: string; height: string; rx: string },
): LucideIcon {
  function DrawnIcon({ size = 24, color = 'currentColor', strokeWidth = 2, ...rest }: LucideProps) {
    return (
      <Svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        {...rest}
      >
        {frame ? <Rect {...frame} /> : null}
        {paths.map((d) => (
          <Path key={d} d={d} />
        ))}
      </Svg>
    )
  }
  return DrawnIcon as unknown as LucideIcon
}
