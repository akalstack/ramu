import { useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { font, radius, space, useTheme } from '../theme'
import { Collapse, Disclosure } from './Motion'
import { T, tap } from './ui'

/** As tall as a tool row, so a settled request lines up with the work around it. */
const ROW_HEIGHT = 32

/**
 * A request once settled (an approval, a form, a secret, a question, a settings or tool card), as on the desktop: one
 * quiet line saying what it was and how it ended, which opens like a tool row to everything it asked. `action` stays
 * on the line, such as Forget or Undo. Pass `open` and `onOpenChange` to remember it with the transcript's other rows.
 */
export function ResolvedRow({
  icon,
  label,
  action,
  open: given,
  onOpenChange,
  children,
}: {
  icon: ReactNode
  label: string
  action?: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children: ReactNode
}) {
  const { c } = useTheme()
  const [own, setOwn] = useState(false)
  const open = given ?? own
  const setOpen = onOpenChange ?? setOwn
  return (
    <View style={{ gap: space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ expanded: open }}
          hitSlop={{ top: 4, bottom: 4 }}
          onPress={() => {
            tap()
            setOpen(!open)
          }}
          style={{
            flex: 1,
            minWidth: 0,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.s,
            minHeight: ROW_HEIGHT,
          }}
        >
          {icon}
          <T size={font.control} tone="text2" numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1, minWidth: 0 }}>
            {label}
          </T>
          <Disclosure open={open} color={c.text2} />
        </Pressable>
        {action}
      </View>
      <Collapse open={open}>{children}</Collapse>
    </View>
  )
}

/** The box a settled request's detail sits in, the tool rows' code background. */
export function ResolvedBox({ children }: { children: ReactNode }) {
  const { c } = useTheme()
  return (
    <View style={{ padding: space.s + 2, backgroundColor: c.code, borderRadius: radius.s, gap: space.s }}>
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
