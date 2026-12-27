import { type ReactNode } from 'react'
import { View } from 'react-native'
import { font, radius, space, useTheme } from '../theme'
import { T } from './ui'

/** The box a settled request's detail sits in, drawn as an opened tool call's. */
export function ResolvedBox({ children }: { children: ReactNode }) {
  const { c } = useTheme()
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: c.line,
        borderRadius: radius.row,
        paddingHorizontal: space.m,
        paddingVertical: space.s,
        gap: space.s,
      }}
    >
      {children}
    </View>
  )
}

/** One labelled part of a settled request's detail. */
export function ResolvedPart({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 4 }}>
      {label ? (
        <T size={font.caption} weight="600" tone="text2">
          {label}
        </T>
      ) : null}
      {children}
    </View>
  )
}
