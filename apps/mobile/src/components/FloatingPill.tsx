import type { ReactNode } from 'react'
import { View } from 'react-native'
import { control, radius, space, useTheme } from '../theme'
import { Glass } from './Glass'

/** The pills floating in the row above the message box (Next, Catching up) share this one height. */
export const FLOATING_PILL_HEIGHT = control.floating

/**
 * The surface every pill floating over the transcript shares: floating glass, fully rounded, the floating controls'
 * height and padding. What goes inside (text, an icon) is the caller's.
 */
export function FloatingPill({ children }: { children: ReactNode }) {
  const { c } = useTheme()
  return (
    // An opaque backing under the glass, so the transcript never shows through the pill's edges.
    <View style={{ borderRadius: radius.full, backgroundColor: c.raised2 }}>
      <Glass floating radius={radius.full}>
        <View
          style={{
            height: FLOATING_PILL_HEIGHT,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.xs,
            paddingHorizontal: space.m,
          }}
        >
          {children}
        </View>
      </Glass>
    </View>
  )
}
