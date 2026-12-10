import type { SVGProps } from 'react'

/**
 * How much an access mode lets an agent do without asking, as one to three rising bars: Ramu's mark for access, the
 * same in the composer, its menu and setup, so the modes read as steps of one scale rather than unrelated icons.
 */
function AccessLevel({ level, size = 14, ...props }: SVGProps<SVGSVGElement> & { level: 1 | 2 | 3; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="currentColor" aria-hidden {...props}>
      {[0, 1, 2].map((step) => (
        <rect
          key={step}
          x={1 + step * 4.5}
          y={9 - step * 3.5}
          width={3}
          height={4 + step * 3.5}
          rx={1}
          opacity={step < level ? 1 : 0.25}
        />
      ))}
    </svg>
  )
}

/** The mark for one access mode, shaped as an icon component so menus can take it in place of one. */
export const accessLevelIcon = (level: 1 | 2 | 3) =>
  function AccessLevelIcon(props: { size?: number; className?: string }) {
    return <AccessLevel level={level} {...props} />
  }
