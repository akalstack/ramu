import { copyText } from '../runtime/feedback'
import { BottomSearch } from './BottomSearch'
import type { SheetSearchProps } from './NativeSheet'
import { NativeSheet } from './NativeSheet'
import { pastScrollEdge } from '../runtime/scrollSurface'
import { clampToggle } from '../runtime/textClamp'
import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type Ref,
  type ComponentType,
  type ReactNode,
} from 'react'
import {
  Animated,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Dimensions,
  Easing,
  Modal,
  KeyboardAvoidingView,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type TextProps,
  type ViewStyle,
} from 'react-native'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { Pressable as GesturePressable } from 'react-native-gesture-handler'
import * as Haptics from 'expo-haptics'
import { ChevronDown, X, type LucideProps, ChevronLeft } from '../icons'
import { font, radius, space, TEXT_SCALE, useTheme } from '../theme'
import type { ComputerStatus } from '../runtime/types'
import { MaterialSheet } from './MaterialSheet'
import { useSay } from '../i18n'
import { badgeText } from '@ramu/shared/countBadges'

export type Icon = ComponentType<LucideProps>

let hapticsEnabled = true
/** The phone's "Haptic feedback" setting; every tap in the app goes through `tap`, so it is the one switch. */
export function setHapticsEnabled(on: boolean) {
  hapticsEnabled = on
}
export function tap() {
  if (hapticsEnabled) Haptics.selectionAsync().catch(() => {})
}
/**
 * A decision that lets work go on or stops it (an approval's Allow or Deny): a firmer feel than a tap, so the hand knows
 * it went through without looking.
 */
export function committed(decision: 'allow' | 'deny') {
  if (!hapticsEnabled) return
  const felt =
    decision === 'allow'
      ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
  felt.catch(() => {})
}
/** A finished step the person waited for, such as pairing a host. */
export function succeeded() {
  if (hapticsEnabled) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
}

/** A text or mark colour, named by its role in `@ramu/shared/tokens`. */
export type Tone = 'text' | 'text2' | 'text3' | 'accent' | 'run' | 'ok' | 'need' | 'bad'
/** Shared logic names its states warn and muted; this turns them into the phone's roles. */
export const paletteTone = (tone: 'ok' | 'warn' | 'bad' | 'muted' | 'accent' | 'text'): Tone =>
  tone === 'warn' ? 'need' : tone === 'muted' ? 'text2' : tone

/**
 * The app's text. `copyable` makes a long press copy it (pass the string when the children are not one). It stands in for the
 * `selectable` prop: selectable text is drawn by a different native view that ignores our colours and renders black.
 */
export function T({
  tone = 'text',
  size = font.body,
  weight,
  mono,
  style,
  copyable,
  onLongPress,
  ...rest
}: TextProps & {
  tone?: Tone
  size?: number
  weight?: '400' | '500' | '600' | '700'
  mono?: boolean
  copyable?: string | boolean
}) {
  const { c, textSize } = useTheme()
  const value =
    typeof copyable === 'string' ? copyable : copyable && typeof rest.children === 'string' ? rest.children : undefined
  const copy =
    value === undefined
      ? onLongPress
      : (event: Parameters<NonNullable<TextProps['onLongPress']>>[0]) => {
          onLongPress?.(event)
          tap()
          void copyText(value)
        }
  // `color: undefined` in a passed style would otherwise replace the tone with the platform default (black); drop it.
  const flat = StyleSheet.flatten(style)
  const own =
    flat && 'color' in flat && flat.color === undefined
      ? (({ color: _unused, ...restStyle }) => restStyle)(flat)
      : style
  return (
    <Text
      // iOS dims pressable text under a resting finger, so held or scrolled text would change colour; it stays put.
      suppressHighlighting
      {...rest}
      onLongPress={copy}
      style={[
        {
          color: c[tone],
          fontSize: size * TEXT_SCALE[textSize],
          fontWeight: weight,
          fontFamily: mono ? font.mono : undefined,
        },
        own,
      ]}
    />
  )
}

/**
 * Long plain text (a goal's objective, why it stands where it does) held to `lines` lines, selectable, with its line
 * breaks kept and Show more / Show less under it only when lines are hidden. It opens in place and only on a tap.
 */
export function ClampedText({
  text,
  lines = 6,
  ...props
}: Omit<ComponentProps<typeof T>, 'children' | 'numberOfLines'> & { text: string; lines?: number }) {
  const say = useSay()
  const [open, setOpen] = useState(false)
  const [measured, setMeasured] = useState<number | null>(null)
  const toggle = clampToggle(measured, lines, open)
  return (
    <View>
      {/* The whole text laid out unseen at the same width counts its lines, which the clamped copy cannot report. */}
      <T
        {...props}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        pointerEvents="none"
        style={[props.style, { position: 'absolute', left: 0, right: 0, opacity: 0 }]}
        onTextLayout={(event) => setMeasured(event.nativeEvent.lines.length)}
      >
        {text}
      </T>
      <T {...props} selectable numberOfLines={open ? undefined : lines}>
        {text}
      </T>
      {toggle ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          hitSlop={8}
          style={{ alignSelf: 'flex-start', paddingTop: space.xs }}
          onPress={() => {
            tap()
            setOpen((value) => !value)
          }}
        >
          <T size={font.caption} weight="600" tone="accent">
            {toggle === 'less' ? say('Show less') : say('Show more')}
          </T>
        </Pressable>
      ) : null}
    </View>
  )
}

export function IconButton({
  icon: I,
  onPress,
  onLongPress,
  label,
  hint,
  size = 36,
  tone = 'text2',
  filled,
  disabled,
  style,
  native,
}: {
  icon: Icon
  onPress?: () => void
  onLongPress?: () => void
  /**
   * Recognised by the system's own tap gesture, as Send is, so the first tap counts even while a streaming thread keeps
   * JavaScript busy or the box has just moved with the keyboard.
   */
  native?: boolean
  label: string
  hint?: string
  size?: number
  tone?: Tone
  filled?: boolean
  disabled?: boolean
  style?: StyleProp<ViewStyle>
}) {
  const { c } = useTheme()
  const Press = native ? GesturePressable : Pressable
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      disabled={disabled}
      accessibilityState={{ disabled: !!disabled }}
      hitSlop={6}
      onPress={() => {
        tap()
        onPress?.()
      }}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        {
          opacity: disabled ? 0.4 : 1,
          width: size,
          height: size,
          borderRadius: radius.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: pressed ? c.pressed : filled ? c.fill : 'transparent',
        },
        style,
      ]}
    >
      <I size={Math.round(size * 0.5)} color={c[tone]} strokeWidth={1.8} />
    </Press>
  )
}

export function Button({
  title,
  accessibilityLabel,
  icon: I,
  onPress,
  kind = 'primary',
  disabled,
  style,
  decision,
}: {
  title: string
  accessibilityLabel?: string
  icon?: Icon
  onPress?: () => void
  kind?: 'primary' | 'secondary' | 'danger' | 'ghost'
  disabled?: boolean
  style?: StyleProp<ViewStyle>
  /** The button answers an approval: it gives that decision's feel instead of a tap's. */
  decision?: 'allow' | 'deny'
}) {
  const { c, textSize } = useTheme()
  const bg = { primary: c.primary, secondary: c.fill, danger: c.badWash, ghost: 'transparent' }[kind]
  const fg = { primary: c.primaryInk, secondary: c.text, danger: c.bad, ghost: c.text2 }[kind]
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: Boolean(disabled) }}
      android_ripple={{ color: kind === 'primary' ? 'rgba(255,255,255,0.16)' : c.pressed }}
      disabled={disabled}
      onPress={() => {
        if (decision) committed(decision)
        else tap()
        onPress?.()
      }}
      style={({ pressed }) => [
        styles.button,
        Platform.OS === 'android' && { minHeight: 48, borderRadius: radius.full, overflow: 'hidden' },
        { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
        style,
      ]}
    >
      {I ? <I size={16} color={fg} strokeWidth={2} /> : null}
      <Text
        style={{
          color: fg,
          fontSize: (font.control + 1) * TEXT_SCALE[textSize],
          fontWeight: '600',
          flexShrink: 1,
          textAlign: 'center',
        }}
      >
        {title}
      </Text>
    </Pressable>
  )
}

/** The app's one switch: violet track and a white thumb on every platform (Android's default thumb is teal). */
export function Toggle({
  value,
  onValueChange,
  disabled,
  accessibilityLabel,
}: {
  value: boolean
  onValueChange: (value: boolean) => void
  disabled?: boolean
  accessibilityLabel?: string
}) {
  const { c } = useTheme()
  return (
    <Switch
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      value={value}
      onValueChange={onValueChange}
      trackColor={{ false: c.line2, true: c.primary }}
      thumbColor={Platform.OS === 'android' ? (value ? c.primaryInk : c.text2) : undefined}
    />
  )
}

/**
 * The app's one chip: filters, scopes, set pickers. As on the desktop (DIRECTION.md), unselected it is outlined with a
 * hairline and a 6pt corner; selected it takes the quiet selected fill, with the same weight so its width never
 * changes. `fill` is for chips that sit on a card or sheet instead of the page: filled, without the hairline.
 */
export function Chip({
  label,
  count,
  selected,
  onPress,
  icon: I,
  chevron,
  fill,
  small,
  maxLabelWidth,
  accessibilityLabel,
  onLongPress,
  accessibilityHint,
  status,
  tone: mark,
  badge,
  countTone,
}: {
  label: string
  /** Draws `count` in the amber of what needs you, for a filter whose items all wait on the person. */
  countTone?: 'need'
  /** How many of the chip's items wait on the person, as a red badge before `count`. */
  badge?: number
  /** Colors the icon and words of a chip that warns. */
  tone?: 'need' | 'bad'
  /** A host's connection, drawn as the app's status dot before the label instead of a word. */
  status?: ComputerStatus
  count?: number
  selected?: boolean
  onPress: () => void
  onLongPress?: () => void
  accessibilityHint?: string
  icon?: Icon
  chevron?: boolean
  fill?: boolean
  small?: boolean
  maxLabelWidth?: number
  accessibilityLabel?: string
}) {
  const { c } = useTheme()
  const tone = selected ? 'text' : (mark ?? 'text2')
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: Boolean(selected) }}
      accessibilityHint={accessibilityHint}
      onPress={() => {
        tap()
        onPress()
      }}
      onLongPress={
        onLongPress
          ? () => {
              tap()
              onLongPress()
            }
          : undefined
      }
      delayLongPress={350}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        minHeight: small ? 28 : 34,
        paddingVertical: space.xs,
        paddingHorizontal: space.m,
        borderRadius: radius.full,
        borderWidth: 1,
        borderColor: selected || fill ? 'transparent' : c.line,
        backgroundColor: selected ? c.selected : fill ? c.hover : 'transparent',
        opacity: pressed ? 0.8 : 1,
      })}
    >
      {I ? <I size={14} color={selected ? c.text : mark ? c[mark] : c.text2} strokeWidth={1.9} /> : null}
      {status ? <ConnectionDot status={status} size={7} /> : null}
      <T
        size={small ? font.caption : font.control}
        weight="500"
        tone={tone}
        numberOfLines={1}
        style={maxLabelWidth ? { maxWidth: maxLabelWidth } : undefined}
      >
        {label}
      </T>
      {badge ? <CountBadge count={badge} /> : null}
      {count ? (
        <T
          size={font.caption}
          tone={countTone ?? tone}
          weight={countTone ? '600' : undefined}
          style={{ opacity: countTone ? 1 : 0.7, flexShrink: 0, fontVariant: ['tabular-nums'] }}
        >
          {badgeText(count)}
        </T>
      ) : null}
      {chevron ? <ChevronDown size={13} color={c.text2} /> : null}
    </Pressable>
  )
}

/** How many things wait on the person, as the amber count on a chip, a tab or a list row (DIRECTION.md: amber only for what needs you). */
export function CountBadge({ count }: { count: number }) {
  const { c, scheme } = useTheme()
  return (
    <View
      style={{
        minWidth: 18,
        height: 18,
        paddingHorizontal: 5,
        borderRadius: radius.full,
        backgroundColor: c.need,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <T
        size={font.micro}
        weight="600"
        style={{ color: scheme === 'dark' ? '#1a1206' : '#ffffff', fontVariant: ['tabular-nums'] }}
      >
        {badgeText(count)}
      </T>
    </View>
  )
}

export function Row({
  children,
  onPress,
  style,
  ...rest
}: PressableProps & { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      {...rest}
      onPress={onPress}
      style={({ pressed }) => [
        styles.listRow,
        { backgroundColor: pressed && onPress ? c.pressed : 'transparent' },
        style,
      ]}
    >
      {children}
    </Pressable>
  )
}

export function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <View
      style={[
        styles.row,
        { paddingHorizontal: space.l, paddingTop: space.l, paddingBottom: space.s, justifyContent: 'space-between' },
      ]}
    >
      <T size={font.caption} weight="600" tone="text2" style={{ letterSpacing: 0.3, textTransform: 'uppercase' }}>
        {children}
      </T>
      {right}
    </View>
  )
}

/**
 * The name above an inset group, in sentence case so it translates cleanly, with how many rows it holds: amber when
 * every one waits on the person.
 */
export function GroupLabel({ children, count, need }: { children: ReactNode; count?: number; need?: boolean }) {
  return (
    <View style={[styles.row, { gap: 6, paddingHorizontal: space.l, paddingTop: 18, paddingBottom: 6 }]}>
      <T size={font.control} weight="500" tone="text3" accessibilityRole="header">
        {children}
      </T>
      {count ? (
        <T size={font.control} weight={need ? '600' : '500'} tone={need ? 'need' : 'text3'}>
          {badgeText(count)}
        </T>
      ) : null}
    </View>
  )
}

/** A rounded group on the raised surface, separated from the canvas by shade only. */
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme()
  return (
    <View style={[{ backgroundColor: c.raised2, borderRadius: radius.m, overflow: 'hidden' }, style]}>{children}</View>
  )
}

/** Where an inset group's row text starts after its 32pt icon tile; the hairlines between its rows begin there. */
export const GROUP_ROW_INSET = 14 + 32 + space.m

/**
 * The inset grouped list of the phone's list pages (More, Settings, Pull requests' notices): one card 16pt from the
 * screen's edges with a 12pt corner, its rows parted by hairlines that start at their text.
 */
export function InsetGroup({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme()
  const rows = Children.toArray(children)
  return (
    <View
      style={[
        {
          marginHorizontal: space.l,
          backgroundColor: c.raised2,
          borderRadius: radius.m,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: c.line,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {rows.map((row, index) => (
        <View key={isValidElement(row) && row.key !== null ? row.key : index}>
          {index ? <Divider inset={GROUP_ROW_INSET} /> : null}
          {row}
        </View>
      ))}
    </View>
  )
}

/**
 * A row's own fix beside it (Set up, Update, Connect): accent words on the accent wash, 30pt tall and reaching the 44pt
 * touch target with slop. It is a sibling of the row it sits in, never inside its press.
 */
export function RowAction({ label, onPress }: { label: string; onPress: () => void }) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={7}
      onPress={() => {
        tap()
        onPress()
      }}
      style={({ pressed }) => ({
        height: 30,
        paddingHorizontal: space.m,
        borderRadius: radius.row,
        backgroundColor: c.accentWash,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <T size={font.control + 1} weight="500" tone="accent" numberOfLines={1}>
        {label}
      </T>
    </Pressable>
  )
}

/** Where a full-width list row's text starts after a 16pt leading icon; its divider begins there, as in iOS lists. */
export const ROW_INSET = space.l + 16 + space.m

export function Divider({ inset = 0 }: { inset?: number }) {
  const { c } = useTheme()
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.line2, marginLeft: inset }} />
}

type Palette = ReturnType<typeof useTheme>['c']
/** The wash behind a tone's pill, mark or notice: the state colors have their own, everything else sits on the fill. */
export const toneWash = (c: Palette, tone: Tone): string =>
  tone === 'ok'
    ? c.okWash
    : tone === 'need'
      ? c.needWash
      : tone === 'bad'
        ? c.badWash
        : tone === 'accent'
          ? c.accentWash
          : c.fill
export const toneColor = (c: Palette, tone: Tone): string => c[tone]

/** A short state as a rounded pill, washed in its tone's color. */
export function Pill({ children, tone = 'text2', wash }: { children: ReactNode; tone?: Tone; wash?: string }) {
  const { c } = useTheme()
  return (
    <View
      style={{
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: radius.full,
        backgroundColor: wash ?? toneWash(c, tone),
        flexShrink: 1,
      }}
    >
      <T size={11} weight="600" tone={tone} numberOfLines={1}>
        {children}
      </T>
    </View>
  )
}

/** The round mark that starts a row: what the row is, tinted by its tone. Draw the icon in `toneColor`. */
export function ToneMark({ tone = 'text2', children }: { tone?: Tone; children: ReactNode }) {
  const { c } = useTheme()
  return (
    <View
      style={{
        width: 32,
        height: 32,
        borderRadius: radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: toneWash(c, tone),
      }}
    >
      {children}
    </View>
  )
}

/** What the person should know before going on, on a tinted wash; only the icon takes the tone's color. */
export function Notice({
  tone = 'text2',
  icon: Glyph,
  title,
  children,
  actions,
}: {
  tone?: Tone
  icon: Icon
  title?: ReactNode
  children?: ReactNode
  /** Buttons or a switch under the text. */
  actions?: ReactNode
}) {
  const { c } = useTheme()
  return (
    <View
      accessibilityRole={tone === 'bad' ? 'alert' : undefined}
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: space.s,
        padding: space.m,
        borderRadius: radius.s + 2,
        backgroundColor: toneWash(c, tone),
      }}
    >
      <Glyph size={15} color={toneColor(c, tone)} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: 2 }}>
        {title ? (
          <T size={font.body - 1} weight="600">
            {title}
          </T>
        ) : null}
        {children ? (
          <T size={font.caption} tone="text2">
            {children}
          </T>
        ) : null}
        {actions ? <View style={{ marginTop: space.s, gap: space.s }}>{actions}</View> : null}
      </View>
    </View>
  )
}

/** One fact as a label and its value on a line, so a booking or an order reads like a receipt. */
export function DetailRow({ label, icon: Glyph, children }: { label: string; icon?: Icon; children: ReactNode }) {
  const { c } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.m }}>
      <View style={{ width: '34%', maxWidth: 140, flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        {Glyph ? <Glyph size={13} color={c.text2} /> : null}
        <T size={font.body - 1} tone="text2" style={{ flexShrink: 1 }}>
          {label}
        </T>
      </View>
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  )
}

export function ConnectionDot({ status, size = 8 }: { status: ComputerStatus; size?: number }) {
  const { c } = useTheme()
  const color = {
    online: c.ok,
    connecting: c.need,
    offline: c.text3,
    revoked: c.bad,
    paused: c.text3,
    hostOutdated: c.need,
    appOutdated: c.need,
  }[status]
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
}

type SheetScrollEvent = NativeSyntheticEvent<NativeScrollEvent>
const SheetScroll = createContext<((event: SheetScrollEvent) => void) | null>(null)

/** Self-scrolling sheet content reports its position to the shared header. */
export function SheetScrollView({
  ref,
  onScroll,
  ...props
}: ComponentProps<typeof ScrollView> & { ref?: Ref<import('react-native').ScrollViewInstance> }) {
  const report = useContext(SheetScroll)
  return (
    <ScrollView
      // A sheet that scrolls itself keeps the field being typed in above the keyboard; iOS's own sheet scroll does not
      // know about text fields inside it.
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      {...props}
      contentContainerStyle={[{ paddingBottom: space.l }, props.contentContainerStyle]}
      ref={ref}
      scrollEventThrottle={16}
      onScroll={(event) => {
        report?.(event)
        onScroll?.(event)
      }}
    />
  )
}
type SheetProps = {
  open: boolean
  onClose: () => void
  title?: string
  children: ReactNode
  /** `false`: the content scrolls itself (a FlatList), so the sheet must not wrap it in a ScrollView. */
  scroll?: boolean
  /** Complex workflows use a full-screen layout with room for keyboard input. */
  presentation?: 'sheet' | 'screen'
  search?: SheetSearchProps
  /** One level down inside the sheet: a back arrow leads the header, and Close stays at its far side. */
  onBack?: () => void
}

/** What every sheet shows: an optional drag handle (iOS draws its own; Android's Material sheet has one), the title, the content. */
function SheetBody({
  title,
  children,
  scroll = true,
  handle,
  drag,
  search,
  onBack,
}: Omit<SheetProps, 'open' | 'onClose'> & { handle: boolean; drag?: object }) {
  const { c } = useTheme()
  const say = useSay()
  const [scrolled, setScrolled] = useState(false)
  const onScroll = (event: SheetScrollEvent) =>
    setScrolled(pastScrollEdge(event.nativeEvent.contentOffset.y, event.nativeEvent.contentInset?.top))
  return (
    <SheetScroll.Provider value={onScroll}>
      {/* The handle and title are the drag area: swiping them down dismisses a floating sheet. */}
      <View
        {...drag}
        style={{
          backgroundColor: scrolled ? c.raised2 : c.window,
          borderBottomWidth: scrolled ? StyleSheet.hairlineWidth : 0,
          borderBottomColor: c.line2,
        }}
      >
        {handle ? (
          <View style={{ alignItems: 'center', paddingTop: space.s, paddingBottom: space.xs }}>
            <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: c.line2 }} />
          </View>
        ) : null}
        {title || onBack ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: onBack ? space.s : 0 }}>
            {onBack ? <IconButton icon={ChevronLeft} label={say('Back')} onPress={onBack} /> : null}
            <T
              size={font.heading}
              weight="600"
              numberOfLines={1}
              style={{
                flex: 1,
                paddingLeft: onBack ? space.xs : space.l + 4,
                paddingRight: space.l + 4,
                paddingTop: space.m,
                paddingBottom: space.s,
              }}
            >
              {title}
            </T>
          </View>
        ) : null}
      </View>
      {scroll ? (
        <ScrollView
          onScroll={onScroll}
          scrollEventThrottle={16}
          keyboardShouldPersistTaps="handled"
          bounces={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ paddingBottom: space.m }}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={{ paddingBottom: space.m, flexShrink: 1 }}>{children}</View>
      )}
      {search ? <BottomSearch {...search} inputOnly /> : null}
    </SheetScroll.Provider>
  )
}

/**
 * The app's one bottom sheet. Android shows the official Material 3 modal bottom sheet (opaque, with its own handle, scrim
 * and swipe-to-dismiss). Elsewhere it is built on Modal so it runs in Expo Go; on iOS it floats inset from the edges on an opaque surface.
 */
/** How long a closing sheet takes to leave the screen before a picker or another sheet can open. */
export const SHEET_SETTLE_MS = 400

export function Sheet(props: SheetProps) {
  if (Platform.OS === 'ios') return <LazyNativeSheet {...props} />
  if (props.presentation === 'screen') return <ScreenSheet {...props} />
  if (Platform.OS === 'android')
    return (
      <MaterialSheet open={props.open} onClose={props.onClose}>
        <SheetBody {...props} handle={false} />
      </MaterialSheet>
    )
  return <FloatingSheet {...props} />
}

/** How long a closed sheet keeps its native tree, so its dismissal animation finishes before it goes. */
const KEEP_CLOSED_SHEET_MS = 700

/**
 * A screen declares many sheets and opens few. A native sheet's tree and content exist only from its first opening until
 * it has been closed a moment; closed, it renders nothing, so the screen's updates do not redraw every unopened sheet.
 */
function LazyNativeSheet(props: SheetProps) {
  const { open } = props
  const [mounted, setMounted] = useState(open)
  // Presented a frame after mounting, so SwiftUI animates the sheet in rather than showing it already up.
  const [presented, setPresented] = useState(false)
  useEffect(() => {
    if (open) {
      setMounted(true)
      return
    }
    const timer = setTimeout(() => setMounted(false), KEEP_CLOSED_SHEET_MS)
    return () => clearTimeout(timer)
  }, [open])
  useEffect(() => {
    if (!mounted) return setPresented(false)
    const frame = requestAnimationFrame(() => setPresented(open))
    return () => cancelAnimationFrame(frame)
  }, [mounted, open])
  return mounted ? <NativeSheet {...props} open={presented} /> : null
}

/** A task surface rather than a bottom drawer: the keyboard resizes its scrollable content. */
function ScreenSheet({ open, onClose, ...props }: SheetProps) {
  return (
    <Modal visible={open} presentationStyle="fullScreen" animationType="slide" onRequestClose={onClose}>
      <SafeAreaProvider>
        <ScreenSheetBody {...props} onClose={onClose} />
      </SafeAreaProvider>
    </Modal>
  )
}
function ScreenSheetBody({ title, children, scroll = true, onClose, search, onBack }: Omit<SheetProps, 'open'>) {
  const say = useSay()
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  const [scrolled, setScrolled] = useState(false)
  const onScroll = (event: SheetScrollEvent) =>
    setScrolled(pastScrollEdge(event.nativeEvent.contentOffset.y, event.nativeEvent.contentInset?.top))
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.window }}>
      <SheetScroll.Provider value={onScroll}>
        <View accessibilityViewIsModal style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom }}>
          <View
            style={{
              backgroundColor: scrolled ? c.raised2 : c.window,
              borderBottomWidth: scrolled ? StyleSheet.hairlineWidth : 0,
              borderBottomColor: c.line2,
              minHeight: 56,
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: space.l,
              gap: space.m,
            }}
          >
            {onBack ? (
              <IconButton icon={ChevronLeft} label={say('Back')} onPress={onBack} />
            ) : (
              <View style={{ width: 36 }} accessibilityElementsHidden importantForAccessibility="no" />
            )}
            <T
              accessibilityRole="header"
              size={font.heading}
              weight="600"
              numberOfLines={1}
              style={{ flex: 1, minWidth: 0, textAlign: 'center' }}
            >
              {title}
            </T>
            <IconButton icon={X} label={say('Close')} onPress={onClose} />
          </View>
          {/* Under the title, so the keyboard never covers it while typing. */}
          {search ? <BottomSearch {...search} inputOnly /> : null}
          {scroll ? (
            <ScrollView
              style={{ flex: 1 }}
              onScroll={onScroll}
              scrollEventThrottle={16}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              contentContainerStyle={{ paddingBottom: space.l }}
            >
              {children}
            </ScrollView>
          ) : (
            <View style={{ flex: 1 }}>{children}</View>
          )}
        </View>
      </SheetScroll.Provider>
    </KeyboardAvoidingView>
  )
}

/** Opaque dialog surface, matching Settings rather than tinting the content behind it. */
function SheetPanel({ children }: { children: ReactNode }) {
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <View
      style={{
        backgroundColor: c.window,
        borderRadius: 34,
        overflow: 'hidden',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: c.line2,
        marginHorizontal: 8,
        marginBottom: Math.max(insets.bottom - 18, 8),
        maxHeight: '80%',
      }}
    >
      {children}
    </View>
  )
}

function FloatingSheet({ open, onClose, title, children, scroll, search, onBack }: SheetProps) {
  const say = useSay()
  const [mounted, setMounted] = useState(open)
  const progress = useRef(new Animated.Value(0)).current
  const dragY = useRef(new Animated.Value(0)).current
  const close = useRef(onClose)
  close.current = onClose
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gesture) => gesture.dy > 4 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderMove: (_, gesture) => dragY.setValue(Math.max(0, gesture.dy)),
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dy > 90 || gesture.vy > 0.9) close.current()
        else Animated.spring(dragY, { toValue: 0, damping: 26, stiffness: 260, mass: 1, useNativeDriver: true }).start()
      },
      onPanResponderTerminate: () =>
        Animated.spring(dragY, { toValue: 0, damping: 26, stiffness: 260, mass: 1, useNativeDriver: true }).start(),
    }),
  ).current
  const body = (
    <SheetBody title={title} scroll={scroll} search={search} onBack={onBack} handle drag={pan.panHandlers}>
      {children}
    </SheetBody>
  )
  const rise = () =>
    Animated.spring(progress, { toValue: 1, damping: 26, stiffness: 260, mass: 1, useNativeDriver: true }).start()
  useEffect(() => {
    // Reopened while it was still sliding away: the modal never left, so onShow won't fire again.
    if (open) {
      if (mounted) rise()
      else setMounted(true)
    } else if (mounted)
      Animated.timing(progress, {
        toValue: 0,
        duration: 200,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setMounted(false)
          dragY.setValue(0)
        }
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [open] by design; the values it reads beyond these are current as of that run
  }, [open])
  const translateY = Animated.add(
    progress.interpolate({
      inputRange: [0, 1],
      outputRange: [Dimensions.get('window').height * 0.6, 0],
    }),
    dragY,
  )
  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      // A sheet can open over a landscape screen (the computer viewer); it must not rotate the app back.
      supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
      statusBarTranslucent
      navigationBarTranslucent
      onShow={rise}
      onRequestClose={onClose}
    >
      {/* A Modal is its own window: it measures the device's insets itself, instead of inheriting a tab screen's
          (which include the tab bar and would lift the sheet off the bottom edge). */}
      <SafeAreaProvider>
        <Animated.View
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            backgroundColor: 'rgba(0,0,0,0.35)',
            opacity: progress,
          }}
        >
          <Pressable
            style={{ flex: 1 }}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={say('Close')}
          />
        </Animated.View>
        <Animated.View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            justifyContent: 'flex-end',
            transform: [{ translateY }],
          }}
        >
          {/* Fills the screen to lift the panel over the keyboard; taps above the panel pass through to the backdrop. */}
          <KeyboardAvoidingView
            behavior="padding"
            pointerEvents="box-none"
            style={{ flex: 1, justifyContent: 'flex-end' }}
          >
            <SheetPanel>{body}</SheetPanel>
          </KeyboardAvoidingView>
        </Animated.View>
      </SafeAreaProvider>
    </Modal>
  )
}

/**
 * The app's one tab switcher (iOS segmented-control style): File / Changes / Staged, Changes / Commits / Stashes, and any
 * new tabs. The chosen label is in the text colour on a raised segment, the rest in the second; counts sit beside them.
 * Use this instead of drawing tabs per screen, so they all look and read the same.
 */
export function Segmented<K extends string>({
  value,
  onChange,
  options,
  style,
  small,
}: {
  value: K
  onChange: (key: K) => void
  options: readonly { key: K; label: string; count?: number }[]
  style?: StyleProp<ViewStyle>
  /** Compact, for a choice inside a toolbar or the composer: 28 points tall, with a slop that keeps it tappable. */
  small?: boolean
}) {
  const { c, scheme } = useTheme()
  // The mockup's segmented control (DIRECTION.md): a quiet track with a 2pt inset; the chosen segment is the raised
  // surface with a hairline ring in light, the selected fill in dark. Both are washes, so the track shows on a card too.
  const track = c.hover
  const thumb = scheme === 'light' ? c.raised2 : c.selected
  return (
    <View
      accessibilityRole="tablist"
      style={[
        {
          flexDirection: 'row',
          backgroundColor: track,
          borderRadius: small ? radius.row + 2 : radius.m + 2,
          padding: 2,
        },
        style,
      ]}
    >
      {options.map((option) => {
        const selected = option.key === value
        return (
          <Pressable
            key={option.key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={option.count ? `${option.label}, ${option.count}` : option.label}
            hitSlop={small ? 8 : undefined}
            onPress={() => {
              if (!selected) {
                tap()
                onChange(option.key)
              }
            }}
            style={{
              flex: 1,
              // The full-size item keeps a 44-point touch target, taller than the mockup's 30, so large text and thumbs fit.
              minHeight: small ? 24 : 44,
              paddingVertical: 2,
              paddingHorizontal: space.xs,
              borderRadius: small ? radius.row : radius.m,
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'row',
              gap: 5,
              backgroundColor: selected ? thumb : 'transparent',
              ...(selected && scheme === 'light'
                ? { borderWidth: StyleSheet.hairlineWidth, borderColor: c.line2 }
                : { borderWidth: StyleSheet.hairlineWidth, borderColor: 'transparent' }),
            }}
          >
            <T
              size={small ? font.control : font.body - 1}
              weight="500"
              tone={selected ? 'text' : 'text2'}
              numberOfLines={1}
              style={{ flexShrink: 1, textAlign: 'center' }}
            >
              {option.label}
            </T>
            {option.count ? (
              <T
                size={font.caption}
                tone={selected ? 'text2' : 'text3'}
                style={{ flexShrink: 0, fontVariant: ['tabular-nums'] }}
              >
                {option.count}
              </T>
            ) : null}
          </Pressable>
        )
      })}
    </View>
  )
}

export const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  button: {
    minHeight: 44,
    paddingVertical: space.s,
    borderRadius: radius.l,
    paddingHorizontal: space.l,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.l,
    paddingVertical: 11,
    minHeight: 48,
  },
})
