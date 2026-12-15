import type { ReactNode } from 'react'
import { View } from 'react-native'
import { sheetLayout, space } from '../theme'

/** The pinned footer: a fixed gap above the action, side margins matching the cards, and the sheet's bottom padding. */
export function SheetFooter({ children }: { children: ReactNode }) {
  return (
    <View
      style={{
        paddingHorizontal: space.l,
        paddingTop: sheetLayout.footerGap,
        paddingBottom: sheetLayout.footerBottom,
        gap: space.s,
      }}
    >
      {children}
    </View>
  )
}
