import { useEffect, useRef, useState, type ComponentRef, type ComponentType, type ReactNode } from 'react'
import { Platform, Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useSegments } from 'expo-router'
import { font, radius, space, useTheme } from '../theme'
import { useT } from '../i18n'
import { Chip, SectionLabel, T } from './ui'

/** A row of filter chips with counts, as at the top of Needs you. */
export function Chips<K extends string>({
  value,
  onChange,
  options,
  lead,
}: {
  value: K
  onChange: (key: K) => void
  options: { key: K; label: string; count?: number; badge?: number; accessibilityLabel?: string }[]
  /** A control before the chips, such as the host chip. */
  lead?: ReactNode
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: space.l, paddingVertical: space.m, gap: space.s }}
    >
      {lead}
      {options.map((option) => (
        <Chip
          key={option.key}
          label={option.label}
          count={option.count}
          badge={option.badge}
          accessibilityLabel={option.accessibilityLabel}
          selected={option.key === value}
          onPress={() => onChange(option.key)}
        />
      ))}
    </ScrollView>
  )
}

/** A titled block with an optional "See all" that jumps to the tab holding the rest. */
export function Section({
  title,
  count,
  onSeeAll,
  children,
}: {
  title: string
  count?: number
  onSeeAll?: () => void
  /** Left out by a list that draws the section's rows itself, below this heading. */
  children?: ReactNode
}) {
  const t = useT()
  return (
    <View>
      <SectionLabel
        right={
          onSeeAll ? (
            <Pressable accessibilityRole="button" hitSlop={8} onPress={onSeeAll}>
              <T size={font.caption} weight="600" tone="accent">
                {`${t.seeAll}${count ? ` · ${count}` : ''}`}
              </T>
            </Pressable>
          ) : count ? (
            <T size={font.caption} tone="text2">
              {count}
            </T>
          ) : undefined
        }
      >
        {title}
      </SectionLabel>
      {children}
    </View>
  )
}

/** Rows stacked inside one rounded group on the raised surface. `flush` drops the side margin, for a group that already sits inside padded content. */
export function Group({ children, flush }: { children: ReactNode; flush?: boolean }) {
  const { c } = useTheme()
  return (
    <View
      style={{
        marginHorizontal: flush ? 0 : space.l,
        backgroundColor: c.raised2,
        borderRadius: radius.l,
        overflow: 'hidden',
      }}
    >
      {children}
    </View>
  )
}

/** The floating tab bar's height above the home indicator, which a tab's page scrolls under. */
const TAB_BAR = Platform.OS === 'android' ? 80 : 56

/**
 * Every page's empty state: an icon, what is empty and what would show up, and an optional step under them. It sits
 * centred in the part of the screen it can be seen in, from where its list leaves it down to the tab bar (or the
 * home indicator on a page pushed over the tabs), whatever its list is (a scroll view, a virtualised list, a pane) and
 * whatever the header, filters and insets above it take. `inline` keeps it where its container puts it, for an empty
 * state that is part of something else, such as the home chat's brief.
 */
export function Nothing({
  icon: I,
  title,
  detail,
  action,
  inline,
}: {
  icon: ComponentType<{ size?: number; color?: string }>
  title: string
  detail: string
  action?: ReactNode
  inline?: boolean
}) {
  const { c } = useTheme()
  const { height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const inTabs = useSegments()[0] === '(tabs)'
  const box = useRef<ComponentRef<typeof View>>(null)
  // Where it starts on the screen and how tall its words are, once laid out. A pushed page's scroll view sets its top
  // inset a moment after the first layout, so it is measured again once that settles and shows only then: no jump.
  const [top, setTop] = useState<number | null>(null)
  const [own, setOwn] = useState(0)
  const [settled, setSettled] = useState(false)
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(settle.current), [])
  const visibleBottom = height - insets.bottom - (inTabs ? TAB_BAR : 0)
  const measureNow = () => box.current?.measureInWindow((_x, y) => setTop(Math.round(y)))
  const measure = () => {
    measureNow()
    clearTimeout(settle.current)
    settle.current = setTimeout(() => {
      measureNow()
      setSettled(true)
    }, 150)
  }
  const words = (
    <View
      onLayout={inline ? undefined : (event) => setOwn(Math.round(event.nativeEvent.layout.height))}
      style={{ alignItems: 'center', gap: space.s, maxWidth: 420, alignSelf: 'center' }}
    >
      <I size={28} color={c.text3} />
      <T weight="600" style={{ textAlign: 'center' }}>
        {title}
      </T>
      {detail ? (
        <T tone="text2" size={font.control} style={{ textAlign: 'center', lineHeight: 19 }}>
          {detail}
        </T>
      ) : null}
      {action ? <View style={{ marginTop: space.m, alignSelf: 'stretch' }}>{action}</View> : null}
    </View>
  )
  if (inline)
    return (
      <View
        style={{
          flexGrow: 1,
          justifyContent: 'center',
          paddingVertical: space.xl * 2,
          paddingHorizontal: space.xl,
        }}
      >
        {words}
      </View>
    )
  const room = top === null ? 0 : visibleBottom - top
  return (
    <View
      ref={box}
      onLayout={measure}
      style={{
        paddingTop: Math.max(space.xl, Math.round((room - own) / 2)),
        paddingBottom: space.xl,
        paddingHorizontal: space.xl,
        opacity: top === null || !own || !settled ? 0 : 1,
      }}
    >
      {words}
    </View>
  )
}
