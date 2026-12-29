import { READABLE_WIDTH } from '../runtime/readableColumn'
import { copyText } from '../runtime/feedback'
import { BottomSearch } from './BottomSearch'
import type { SheetSearchProps } from './NativeSheet'
import { NativeSheet } from './NativeSheet'
import { SheetFooter } from './SheetFooter'
import { pastScrollEdge } from '../runtime/scrollSurface'
import { clampText } from '../runtime/textClamp'
import { useSwitch } from '../runtime/useSwitch'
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
import { KEEP_CLOSED_SHEET_MS, useSheetContent } from './SheetSlot'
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
  TextInput,
  View,
  type PressableProps,
  type TextInputInstance,
  type TextInputProps,
  type StyleProp,
  type TextProps,
  type ViewStyle,
  useWindowDimensions,
} from 'react-native'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { Pressable as GesturePressable } from 'react-native-gesture-handler'
import * as Haptics from 'expo-haptics'
import { ChevronDown, ChevronsUpDown, ExternalLink, X, type LucideProps, ChevronLeft } from '../icons'
import {
  ROW_FONT_LIMIT,
  control,
  font,
  iconButtonGlyph,
  radius,
  sheetLayout,
  slopFor,
  space,
  TEXT_SCALE,
  useTheme,
  surfaceRadius,
} from '../theme'
import type { ComputerStatus } from '../runtime/types'
import { MaterialSheet } from './MaterialSheet'
import { usePresentation } from '../runtime/usePresentation'
import { afterDismissals } from '../runtime/presentation'
import { useSay } from '../i18n'
import { badgeText } from '@ramu/shared/countBadges'
import { mixColors } from '@ramu/shared/color'
import { useRowResize } from './useRowResize'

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
  useRowResize(open)
  const [measured, setMeasured] = useState<number | null>(null)
  const { cut, toggle } = clampText(text, measured, lines, open)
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
      <T {...props} selectable numberOfLines={cut ? lines : undefined}>
        {text}
      </T>
      {toggle ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          hitSlop={8}
          style={{ alignSelf: 'flex-start', paddingTop: space.xs }}
          onPress={() => setOpen((value) => !value)}
        >
          <T size={font.caption} weight="600" tone="accent">
            {toggle === 'less' ? say('Show less') : say('Show more')}
          </T>
        </Pressable>
      ) : null}
    </View>
  )
}

/**
 * The icon-only button: the desktop's ghost icon button, a circle, 36pt here with slop to the touch target.
 */
export function IconButton({
  icon: I,
  onPress,
  onLongPress,
  onPressIn,
  label,
  hint,
  size = 36,
  tone = 'text2',
  filled,
  selected,
  disabled,
  style,
  native,
}: {
  icon: Icon
  onPress?: () => void
  onLongPress?: () => void
  onPressIn?: () => void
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
  /** Given for a button that turns something on and off: whether it is on. */
  selected?: boolean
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
      accessibilityState={{ disabled: !!disabled, ...(selected === undefined ? {} : { selected }) }}
      hitSlop={slopFor(size)}
      onPress={onPress}
      onPressIn={onPressIn}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        {
          opacity: disabled ? control.disabledOpacity : 1,
          width: size,
          height: size,
          borderRadius: radius.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: pressed ? c.pressed : filled || selected ? c.fill : 'transparent',
        },
        style,
      ]}
    >
      <I size={iconButtonGlyph(size)} color={c[tone]} strokeWidth={1.8} />
    </Press>
  )
}

/** Button roles, as the desktop's: primary (the one main action), secondary (every other action), ghost (toolbar and inline actions), destructive, and link (words that act). */
export type ButtonKind = 'primary' | 'secondary' | 'ghost' | 'destructive' | 'link'
/** The desktop's size steps at phone heights: `sm` inside cards and rows, `default`, and `lg` for a sheet's or page's main action. */
export type ButtonSize = keyof typeof control.height

/**
 * The phone's one button, built on the desktop's (desktop-button.tsx): the same roles, size steps, 8pt corner, 16pt icon
 * 6pt from its words and medium weight. A smaller button reaches the 44pt touch target with slop. Pressed, a filled
 * button dims and a quiet one takes the pressed fill; neither moves. Disabled, a primary button drops to the quiet
 * raised fill and the rest fade. A `busy` button is working: it stays in place, disabled, and its caller ends its
 * label in "…" (Saving…).
 */
export function Button({
  title,
  accessibilityLabel,
  accessibilityHint,
  icon: I,
  lead,
  onPress,
  onPressIn,
  onLongPress,
  kind = 'primary',
  size: asked,
  disabled,
  busy,
  style,
  decision,
  oneLine,
}: {
  title: string
  accessibilityLabel?: string
  accessibilityHint?: string
  icon?: Icon
  /** A mark drawn where the icon goes that shows by itself that the button is busy, which then does not fade. */
  lead?: (icon: { size: number; color: string; strokeWidth: number }) => ReactNode
  onPress?: () => void
  /** The finger came down, for a button whose meaning can change before it lifts. */
  onPressIn?: () => void
  onLongPress?: () => void
  kind?: ButtonKind
  size?: ButtonSize
  disabled?: boolean
  busy?: boolean
  style?: StyleProp<ViewStyle>
  /** The button answers an approval: it gives that decision's feel instead of a tap's. */
  decision?: 'allow' | 'deny'
  /** Words someone else wrote shorten to the room they have instead of wrapping. */
  oneLine?: boolean
}) {
  const { c, textSize } = useTheme()
  const inside = useContext(InSheet)
  const small = useContext(SmallButtons)
  const size = asked ?? (small ? 'sm' : 'default')
  const link = kind === 'link'
  const height = control.height[size]
  const held = Boolean(disabled || busy)
  // A primary button that cannot act yet reads as waiting, not faded: the desktop's quiet raised fill.
  const resting = held && kind === 'primary'
  const bg = resting
    ? c.raised
    : {
        primary: c.primary,
        secondary: c.fill,
        destructive: destructiveFill(c.bad),
        ghost: 'transparent',
        link: 'transparent',
      }[kind]
  const fg = resting
    ? c.text2
    : { primary: c.primaryInk, secondary: c.text, destructive: '#ffffff', ghost: c.text2, link: c.accent }[kind]
  const filled = kind === 'primary' || kind === 'destructive'
  return (
    <Pressable
      accessibilityRole={link ? 'link' : 'button'}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: held, busy: Boolean(busy) }}
      android_ripple={link ? undefined : { color: kind === 'primary' ? 'rgba(255,255,255,0.16)' : c.pressed }}
      disabled={held}
      hitSlop={slopFor(link ? Math.round(control.label[size] * 1.3) : height)}
      onPress={() => {
        if (decision) committed(decision)
        onPress?.()
      }}
      onPressIn={onPressIn}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        link
          ? { flexDirection: 'row', alignItems: 'center', gap: control.gap[size] }
          : {
              minHeight: height,
              paddingHorizontal: control.padding[size],
              paddingVertical: space.xs,
              borderRadius: inside ? surfaceRadius.button : radius.control,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: control.gap[size],
              overflow: 'hidden',
            },
        {
          backgroundColor: pressed && !filled && !link ? c.pressed : bg,
          opacity:
            held && !resting && !(lead && busy) ? control.disabledOpacity : pressed && (filled || link) ? 0.8 : 1,
        },
        style,
      ]}
    >
      {lead?.({ size: control.icon[size], color: fg, strokeWidth: 2 })}
      {I ? <I size={control.icon[size]} color={fg} strokeWidth={2} /> : null}
      <Text
        numberOfLines={oneLine ? 1 : undefined}
        maxFontSizeMultiplier={BUTTON_FONT_LIMIT}
        style={{
          color: fg,
          fontSize: control.label[size] * TEXT_SCALE[textSize],
          fontWeight: '500',
          flexShrink: 1,
          textAlign: 'center',
        }}
      >
        {title}
      </Text>
    </Pressable>
  )
}

/**
 * One action with its alternatives beside it, as the desktop's SplitButton: the main half does the usual thing and the
 * chevron opens the others. The main half is the phone's Button, so it rests and works the same; the chevron stays
 * usable while the main action waits, since the alternatives may still apply.
 */
export function SplitButton({
  title,
  icon,
  onPress,
  onMenu,
  menuLabel,
  kind = 'primary',
  size = 'default',
  disabled,
  busy,
  style,
}: {
  title: string
  icon?: Icon
  onPress: () => void
  onMenu: () => void
  menuLabel: string
  kind?: 'primary' | 'secondary'
  size?: ButtonSize
  disabled?: boolean
  busy?: boolean
  style?: StyleProp<ViewStyle>
}) {
  const { c } = useTheme()
  const height = control.height[size]
  const bg = kind === 'primary' ? c.primary : c.fill
  const fg = kind === 'primary' ? c.primaryInk : c.text
  return (
    <View style={[{ flexDirection: 'row', gap: 1, minHeight: height }, style]}>
      <Button
        title={title}
        icon={icon}
        onPress={onPress}
        kind={kind}
        size={size}
        disabled={disabled}
        busy={busy}
        style={{ flex: 1, borderTopRightRadius: 0, borderBottomRightRadius: 0 }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={menuLabel}
        hitSlop={slopFor(height)}
        onPress={onMenu}
        android_ripple={{ color: kind === 'primary' ? 'rgba(255,255,255,0.16)' : c.pressed }}
        style={({ pressed }) => ({
          width: height,
          alignItems: 'center',
          justifyContent: 'center',
          borderTopRightRadius: radius.control,
          borderBottomRightRadius: radius.control,
          overflow: 'hidden',
          backgroundColor: pressed && kind !== 'primary' ? c.pressed : bg,
          opacity: pressed && kind === 'primary' ? 0.8 : 1,
        })}
      >
        <ChevronDown size={control.icon[size]} color={fg} strokeWidth={2} />
      </Pressable>
    </View>
  )
}

/** The desktop's destructive fill: the error colour darkened so white words read on it in any theme. */
const destructiveFill = (bad: string) => (/^#[0-9a-f]{6}$/i.test(bad) ? mixColors(bad, '#000000', 0.3) : bad)

/** A button's words stop growing with the OS text size here, so a row of two buttons keeps both labels whole. */
const BUTTON_FONT_LIMIT = 1.6
/** The gap between a segmented control's track and its thumb. */
const SEGMENT_INSET = 2

/** The app's one switch: violet track and a white thumb on every platform (Android's default thumb is teal). */
export function Toggle({
  value,
  onValueChange,
  disabled,
  accessibilityLabel,
}: {
  value: boolean
  /** A promise keeps the switch where it was put until it ends; `false` or a rejection takes it back. */
  onValueChange: (value: boolean) => unknown
  disabled?: boolean
  accessibilityLabel?: string
}) {
  const { c } = useTheme()
  const [shown, change] = useSwitch(value, onValueChange)
  return (
    // iOS gives its switch `alignSelf: 'flex-start'`, which pins it to the top of any row. The wrapper takes the row's
    // own alignment, so the switch sits where the row puts everything else.
    <View>
      <Switch
        accessibilityLabel={accessibilityLabel}
        disabled={disabled}
        value={shown}
        onValueChange={change}
        trackColor={{ false: c.line2, true: c.primary }}
        thumbColor={Platform.OS === 'android' ? (shown ? c.primaryInk : c.text2) : undefined}
      />
    </View>
  )
}

/**
 * A field's look, as the desktop's (styles.css's design-system pass): the quiet field fill with no outline, the 8pt
 * control corner, body words and a large button's height so a field and its button line up. Focused it takes the
 * stronger line as its edge, and the error colour when its value is wrong. For a TextInput that cannot be a
 * `TextField` (a search bar's own input); everything else uses `TextField`.
 */
export function useFieldStyle({
  multiline,
  focused,
  invalid,
}: { multiline?: boolean; focused?: boolean; invalid?: boolean } = {}) {
  const { c, textSize } = useTheme()
  const inside = useContext(InSheet)
  return {
    color: c.text,
    backgroundColor: c.fill,
    borderRadius: inside ? surfaceRadius.field : multiline ? radius.s : radius.control,
    borderWidth: 1,
    borderColor: invalid ? c.bad : focused ? c.line2 : 'transparent',
    paddingHorizontal: space.m,
    paddingVertical: multiline ? space.s + 2 : space.s,
    fontSize: font.body * TEXT_SCALE[textSize],
    minHeight: multiline ? FIELD_MULTILINE_HEIGHT : control.field,
    ...(multiline ? { textAlignVertical: 'top' as const } : {}),
  }
}
const FIELD_MULTILINE_HEIGHT = 96

/**
 * The app's one text field, single or multi-line: an optional label above, help or an error under it. The error replaces
 * the help, colours the edge and is read out; a disabled field dims and cannot be edited.
 */
export function TextField({
  ref,
  label,
  help,
  error,
  disabled,
  multiline,
  style,
  onFocus,
  onBlur,
  ...rest
}: TextInputProps & {
  ref?: Ref<TextInputInstance>
  label?: string
  help?: string
  /** What is wrong with the value, shown in place of the help. */
  error?: string | null
  disabled?: boolean
}) {
  const { c } = useTheme()
  const [focused, setFocused] = useState(false)
  const field = useFieldStyle({ multiline, focused, invalid: !!error })
  const input = (
    <TextInput
      placeholderTextColor={c.text3}
      {...rest}
      ref={ref}
      accessibilityLabel={rest.accessibilityLabel ?? label}
      accessibilityHint={error ?? rest.accessibilityHint}
      accessibilityState={{ ...rest.accessibilityState, disabled: !!disabled }}
      editable={!disabled && rest.editable !== false}
      multiline={multiline}
      onFocus={(event) => {
        setFocused(true)
        onFocus?.(event)
      }}
      onBlur={(event) => {
        setFocused(false)
        onBlur?.(event)
      }}
      style={[field, disabled ? { opacity: control.disabledOpacity } : null, style]}
    />
  )
  if (!label && !help && !error) return input
  return (
    <View style={{ gap: space.xs + 2 }}>
      {label ? (
        <T size={font.caption} weight="500" tone="text2">
          {label}
        </T>
      ) : null}
      {input}
      {error ? (
        <T size={font.caption} tone="bad" accessibilityLiveRegion="polite">
          {error}
        </T>
      ) : help ? (
        <T size={font.caption} tone="text3">
          {help}
        </T>
      ) : null}
    </View>
  )
}

/**
 * What a picker shows for its current choice, as the desktop's dropdown trigger: the field fill, the 8pt control corner, a
 * small button's height, control words and the up-down mark. It is drawn inside the row or control that opens the
 * choices, so it is never a press of its own.
 */
export function SelectValue({ label, style }: { label: string; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme()
  return (
    <View
      style={[
        {
          alignSelf: 'flex-start',
          maxWidth: '100%',
          minHeight: control.height.sm,
          flexDirection: 'row',
          alignItems: 'center',
          gap: control.gap.sm,
          backgroundColor: c.fill,
          borderRadius: radius.control,
          paddingHorizontal: control.padding.sm,
          paddingVertical: space.xs,
        },
        style,
      ]}
    >
      <T size={control.label.sm} weight="500" numberOfLines={2} style={{ flexShrink: 1 }}>
        {label}
      </T>
      <ChevronsUpDown size={control.icon.sm} color={c.text2} />
    </View>
  )
}

/**
 * The app's one chip: filters, scopes, set pickers, dropdowns. Like the search field it sits beside, filled with no border
 * and the desktop's chip capsule: a small button's 32pt with 13pt words and a 14pt mark (`small`, inside cards and rows: 28pt,
 * 12pt words, 12pt mark), reaching the touch target with slop.
 * Selected it takes the quiet violet fill, with the same weight so its width never changes.
 */
export function Chip({
  label,
  count,
  selected,
  onPress,
  icon: I,
  lead,
  chevron,
  outside,
  small,
  maxLabelWidth,
  accessibilityLabel,
  onLongPress,
  accessibilityHint,
  status,
  badge,
}: {
  label: string
  /** How many of the chip's items wait on the person, as an amber badge shown instead of `count`. */
  badge?: number
  /** A host's connection, drawn as the app's status dot before the label instead of a word. */
  status?: ComputerStatus
  count?: number
  selected?: boolean
  onPress: () => void
  onLongPress?: () => void
  accessibilityHint?: string
  icon?: Icon
  /** A mark drawn where the icon goes when a still icon cannot say it, such as a spinner. */
  lead?: ReactNode
  chevron?: boolean
  /** It opens something outside the app, and says so with the arrow every such button has. */
  outside?: boolean
  small?: boolean
  maxLabelWidth?: number
  accessibilityLabel?: string
}) {
  const { c } = useTheme()
  const tone = selected ? 'accent' : 'text2'
  const markSize = small ? 12 : control.icon.sm
  const height = small ? 28 : control.height.sm
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: Boolean(selected) }}
      accessibilityHint={accessibilityHint}
      hitSlop={slopFor(height)}
      onPress={() => {
        // A filter changing is felt; a chip that opens a sheet or a page is not.
        if (selected !== undefined) tap()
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
        gap: small ? control.gap.sm : 6,
        minHeight: height,
        paddingHorizontal: small ? 10 : space.m,
        borderRadius: radius.full,
        backgroundColor: selected ? c.accentSoft : pressed ? c.pressed : c.fill,
        opacity: selected && pressed ? 0.8 : 1,
        // A long host or project name stays inside the screen and keeps its count, badge and chevron in view.
        maxWidth: '100%',
        flexShrink: 1,
      })}
    >
      {I ? <I size={markSize} color={selected ? c.accent : c.text2} strokeWidth={1.9} /> : null}
      {lead}
      {status ? <ConnectionDot status={status} size={7} /> : null}
      <T
        size={small ? font.caption : control.label.sm}
        weight="500"
        tone={tone}
        numberOfLines={1}
        maxFontSizeMultiplier={BUTTON_FONT_LIMIT}
        style={{ flexShrink: 1, ...(maxLabelWidth ? { maxWidth: maxLabelWidth } : null) }}
      >
        {label}
      </T>
      {badge ? <CountBadge count={badge} /> : null}
      {count && !badge ? (
        <T size={font.caption} tone={tone} style={{ opacity: 0.7, flexShrink: 0, fontVariant: ['tabular-nums'] }}>
          {badgeText(count)}
        </T>
      ) : null}
      {chevron ? <ChevronDown size={markSize} color={selected ? c.accent : c.text2} /> : null}
      {outside ? <ExternalLink size={markSize} color={selected ? c.accent : c.text2} /> : null}
    </Pressable>
  )
}

/** How many things wait on the person, as the amber count on a chip, a tab or a list row (amber only for what needs you). */
export function CountBadge({ count }: { count: number }) {
  const { c, scheme } = useTheme()
  return (
    <View
      style={{
        minWidth: 18,
        height: 18,
        flexShrink: 0,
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
        maxFontSizeMultiplier={ROW_FONT_LIMIT}
        style={{ color: scheme === 'dark' ? '#1a1206' : '#ffffff', fontVariant: ['tabular-nums'] }}
      >
        {badgeText(count)}
      </T>
    </View>
  )
}

type RowProps = PressableProps & {
  children: ReactNode
  style?: StyleProp<ViewStyle>
  /** Its own button, switch or buttons at the end, outside the row's press; the row's fill still covers them. */
  action?: ReactNode
}

export function Row({ action, ...row }: RowProps) {
  return action ? <RowBeside action={action} {...row} /> : <PlainRow {...row} />
}

/** A row with something of its own at its end: a press on the row fills all of it, one on that thing only the thing. */
function RowBeside({ action, onPress, onPressIn, onPressOut, style, ...row }: RowProps) {
  const { c } = useTheme()
  const [pressed, setPressed] = useState(false)
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: pressed && onPress ? c.pressed : 'transparent',
      }}
    >
      <PlainRow
        {...row}
        unfilled
        onPress={onPress}
        onPressIn={(event) => {
          setPressed(true)
          onPressIn?.(event)
        }}
        onPressOut={(event) => {
          setPressed(false)
          onPressOut?.(event)
        }}
        style={[{ flex: 1 }, style]}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: space.l }}>{action}</View>
    </View>
  )
}

function PlainRow({
  children,
  onPress,
  style,
  unfilled,
  ...rest
}: Omit<RowProps, 'action'> & { /** What holds it draws the fill. */ unfilled?: boolean }) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      {...rest}
      onPress={onPress}
      style={({ pressed }) => [
        styles.listRow,
        { backgroundColor: pressed && onPress && !unfilled ? c.pressed : 'transparent' },
        style,
      ]}
    >
      <SmallButtons.Provider value>{children}</SmallButtons.Provider>
    </Pressable>
  )
}

/** `flush`: inside a container that already pads its sides, so the label lines up with the cards beside it. */
export function SectionLabel({ children, right, flush }: { children: ReactNode; right?: ReactNode; flush?: boolean }) {
  return (
    <View
      style={[
        styles.row,
        {
          paddingHorizontal: flush ? 0 : space.l,
          paddingTop: space.l,
          paddingBottom: space.s,
          justifyContent: 'space-between',
        },
      ]}
    >
      <T
        size={font.caption}
        weight="600"
        tone="text2"
        style={{ flexShrink: 1, letterSpacing: 0.3, textTransform: 'uppercase' }}
      >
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
export function GroupLabel({
  children,
  count,
  need,
  first,
  strong,
}: {
  children: ReactNode
  count?: number
  need?: boolean
  /** Stands out from the other headings, for a folded group that holds what is open. */
  strong?: boolean
  /** The first heading under the offline line, whose room already sets it apart from what is above. */
  first?: boolean
}) {
  return (
    <View
      style={[styles.row, { gap: 6, paddingHorizontal: space.l, paddingTop: first ? space.xs : 18, paddingBottom: 6 }]}
    >
      <T
        size={font.control}
        weight="500"
        tone={strong ? 'text' : 'text3'}
        accessibilityRole="header"
        style={{ flexShrink: 1 }}
      >
        {children}
      </T>
      {count ? (
        <T
          size={font.control}
          weight={need ? '600' : '500'}
          tone={need ? 'need' : 'text3'}
          style={{ flexShrink: 0, fontVariant: ['tabular-nums'] }}
        >
          {badgeText(count)}
        </T>
      ) : null}
    </View>
  )
}

/** A rounded group on the raised surface, separated from the canvas by shade only. */
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme()
  const corner = useContext(InSheet) ? surfaceRadius.card : radius.card
  return (
    <View style={[{ backgroundColor: c.raised2, borderRadius: corner, overflow: 'hidden' }, style]}>{children}</View>
  )
}

/** The hairline between an inset group's rows: from their text, past the 32pt icon tile, to their end padding. */
export const GROUP_ROW_DIVIDER = { inset: 14 + 32 + space.m, end: 14 }

/**
 * The inset grouped list of the phone's list pages (More, Settings, Pull requests' notices): one card 16pt from the
 * screen's edges with the card corner, its rows parted by hairlines that start at their text.
 */
export function InsetGroup({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme()
  const corner = useContext(InSheet) ? surfaceRadius.card : radius.card
  const rows = Children.toArray(children)
  return (
    <View
      style={[
        {
          marginHorizontal: space.l,
          backgroundColor: c.raised2,
          borderRadius: corner,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: c.line,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {rows.map((row, index) => (
        <View key={isValidElement(row) && row.key !== null ? row.key : index}>
          {index ? <Divider {...GROUP_ROW_DIVIDER} /> : null}
          {row}
        </View>
      ))}
    </View>
  )
}

/**
 * A row's own fix beside it (Set up, Update, Connect): accent words on the accent wash, a small button's height and
 * corner, reaching the touch target with slop. It is a sibling of the row it sits in, never inside its press.
 */
export function RowAction({
  label,
  onPress,
  onPressIn,
}: {
  label: string
  onPress: () => void
  onPressIn?: () => void
}) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={slopFor(control.height.sm)}
      onPress={onPress}
      onPressIn={onPressIn}
      style={({ pressed }) => ({
        minHeight: control.height.sm,
        paddingHorizontal: control.padding.sm,
        borderRadius: radius.s,
        backgroundColor: c.accentWash,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <T size={control.label.sm} weight="500" tone="accent" numberOfLines={1} maxFontSizeMultiplier={BUTTON_FONT_LIMIT}>
        {label}
      </T>
    </Pressable>
  )
}

/**
 * The divider of rows whose text starts past a leading mark, as in iOS lists: from the text to the rows' end padding.
 * The defaults are `Row`'s own padding and gap.
 */
export const iconRowDivider = (mark: number, padding: number = space.l, gap: number = space.m) => ({
  inset: padding + mark + gap,
  end: padding,
})

/** A hairline between rows, spanning their content: `inset` from the start and, unless `end` differs, from the end. */
export function Divider({ inset = 0, end = inset }: { inset?: number; end?: number }) {
  const { c } = useTheme()
  return (
    <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.line2, marginStart: inset, marginEnd: end }} />
  )
}

type Palette = ReturnType<typeof useTheme>['c']
/**
 * The wash behind a tone's pill, mark or notice: ok, bad and accent have their own, everything else sits on the fill.
 * Amber never fills a surface: what needs the person sits on the fill and marks itself with its icon, its words and a
 * thin amber line on the edge (`needLine`).
 */
export const toneWash = (c: Palette, tone: Tone): string =>
  tone === 'ok' ? c.okWash : tone === 'bad' ? c.badWash : tone === 'accent' ? c.accentWash : c.fill
/** The thin amber line on the edge of a card that waits on the person; nothing for any other tone. */
export const needLine = (c: Palette, on: boolean) =>
  on ? ({ borderLeftWidth: 2, borderLeftColor: c.need } as const) : null
export const toneColor = (c: Palette, tone: Tone): string => c[tone]

/**
 * The phone's one badge: a short state, tag or trust label as a rounded pill, washed in its tone's color, with an
 * optional mark. Every badge is drawn here, at the `micro` size; add a tone, never another size or shape. Counts of what
 * waits on the person are `CountBadge`.
 */
export function Pill({
  children,
  tone = 'text2',
  wash,
  icon: Glyph,
  shrink = true,
  label,
  lines = 1,
}: {
  children: ReactNode
  tone?: Tone
  wash?: string
  icon?: Icon
  /** Whether the words give way, cut with an ellipsis, beside a title that needs the width. */
  shrink?: boolean
  /** What a screen reader says, when the badge should be read on its own. */
  label?: string
  /** More than one where the words must be read whole and have the room. */
  lines?: number
}) {
  const { c } = useTheme()
  return (
    <View
      accessible={label ? true : undefined}
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        minWidth: 0,
        maxWidth: '100%',
        flexShrink: shrink ? 1 : 0,
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: lines > 1 ? radius.l : radius.full,
        backgroundColor: wash ?? toneWash(c, tone),
      }}
    >
      {Glyph ? <Glyph size={11} color={toneColor(c, tone)} strokeWidth={2.2} /> : null}
      <T
        size={font.micro}
        weight="600"
        tone={tone}
        numberOfLines={lines}
        maxFontSizeMultiplier={ROW_FONT_LIMIT}
        style={{ flexShrink: 1 }}
      >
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
        borderRadius: radius.m,
        backgroundColor: toneWash(c, tone),
        ...needLine(c, tone === 'need'),
      }}
    >
      <Glyph size={15} color={toneColor(c, tone)} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: 2 }}>
        {title ? (
          <T size={font.cardTitle} weight="600">
            {title}
          </T>
        ) : null}
        {children ? (
          <T size={font.caption} tone="text2">
            {children}
          </T>
        ) : null}
        {actions ? (
          <View style={{ marginTop: space.s, gap: space.s }}>
            <SmallButtons.Provider value>{actions}</SmallButtons.Provider>
          </View>
        ) : null}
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
        <T size={font.body} tone="text2" style={{ flexShrink: 1 }}>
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
    keyMissing: c.need,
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
  /** A few short choices: the iOS sheet is as tall as they are, as on Android, rather than half the screen. */
  fit?: boolean
  /** A long list: it opens at half the screen and is dragged up to its full height, as every iOS sheet is. */
  half?: boolean
  /** Complex workflows use a full-screen layout with room for keyboard input. */
  presentation?: 'sheet' | 'screen'
  search?: SheetSearchProps
  /** One level down inside the sheet: a back arrow leads the header, and Close stays at its far side. */
  onBack?: () => void
  /** A button at the far end of the title, such as ⋯. */
  action?: ReactNode
  /**
   * The sheet's primary action (and the error above it). Pinned under the scrolling body with the sheet's own spacing, so
   * the button never touches the group above it and no sheet leaves dead space beneath it.
   */
  footer?: ReactNode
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
  action,
  footer,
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
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingLeft: onBack ? space.s : 0,
              paddingRight: action ? space.m : 0,
            }}
          >
            {onBack ? <IconButton icon={ChevronLeft} label={say('Back')} onPress={onBack} /> : null}
            <T
              size={font.heading}
              weight="600"
              numberOfLines={1}
              style={{
                flex: 1,
                paddingLeft: onBack ? space.xs : space.l,
                paddingRight: space.l,
                paddingTop: space.m,
                paddingBottom: space.s,
              }}
            >
              {title}
            </T>
            {action}
          </View>
        ) : null}
      </View>
      {scroll ? (
        <ScrollView
          onScroll={onScroll}
          scrollEventThrottle={16}
          keyboardShouldPersistTaps="handled"
          bounces={false}
          style={{ flexGrow: 0, flexShrink: 1 }}
          contentContainerStyle={{ paddingBottom: footer ? 0 : space.m }}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={{ paddingBottom: footer ? 0 : space.m, flexShrink: 1 }}>{children}</View>
      )}
      {search ? <BottomSearch {...search} inputOnly /> : null}
      {footer ? <SheetFooter>{footer}</SheetFooter> : null}
    </SheetScroll.Provider>
  )
}

/**
 * The app's one bottom sheet. Android shows the official Material 3 modal bottom sheet (opaque, with its own handle, scrim
 * and swipe-to-dismiss). Elsewhere it is built on Modal so it runs in Expo Go; on iOS it floats inset from the edges on an opaque surface.
 */
/** How long a closing sheet takes to leave the screen before a picker or another sheet can open. */
export const SHEET_SETTLE_MS = 400

/** True inside a sheet or dialog, so its cards, buttons and fields take `surfaceRadius`. */
const InSheet = createContext(false)
/**
 * Set by a row, a notice and a viewer's banner: a button beside or under their words is a small one unless it says
 * otherwise, so none stands taller than its neighbours.
 */
export const SmallButtons = createContext(false)
const inSheet = (content: ReactNode) =>
  content && (
    <InSheet.Provider value>
      <SmallButtons.Provider value={false}>{content}</SmallButtons.Provider>
    </InSheet.Provider>
  )

export function Sheet(given: SheetProps) {
  const shown = useSheetContent(given)
  const props = { ...shown, children: inSheet(shown.children), footer: inSheet(shown.footer) }
  const dismissed = usePresentation('sheet', props.open, props.onClose)
  if (Platform.OS === 'ios') return <LazyNativeSheet {...props} onDismiss={dismissed} />
  if (props.presentation === 'screen') return <ScreenSheet {...props} />
  if (Platform.OS === 'android')
    return (
      <MaterialSheet open={props.open} onClose={props.onClose} half={props.half}>
        <SheetBody {...props} handle={false} />
      </MaterialSheet>
    )
  return <FloatingSheet {...props} />
}

/**
 * A screen declares many sheets and opens few. A native sheet's tree and content exist only from its first opening until
 * it has been closed a moment; closed, it renders nothing, so the screen's updates do not redraw every unopened sheet.
 */
function LazyNativeSheet(props: SheetProps & { onDismiss(): void }) {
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
    let frame = 0
    const present = () => (frame = requestAnimationFrame(() => setPresented(open)))
    // Opening as another sheet closes, a menu swapping one for the next, waits for that one to leave.
    const cancel = open ? afterDismissals(present) : void present()
    return () => {
      cancel?.()
      cancelAnimationFrame(frame)
    }
  }, [mounted, open])
  return mounted ? <NativeSheet {...props} open={presented} /> : null
}

/** A task surface rather than a bottom drawer: the keyboard resizes its scrollable content. */
function ScreenSheet({ open, onClose, ...props }: SheetProps) {
  const { c } = useTheme()
  return (
    <Modal visible={open} presentationStyle="fullScreen" animationType="slide" onRequestClose={onClose}>
      <SafeAreaProvider style={{ backgroundColor: c.window }}>
        <ScreenSheetBody {...props} onClose={onClose} />
      </SafeAreaProvider>
    </Modal>
  )
}
function ScreenSheetBody({
  title,
  children,
  scroll = true,
  onClose,
  search,
  onBack,
  action,
  footer,
}: Omit<SheetProps, 'open'>) {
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
            {action}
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
              contentContainerStyle={{ paddingBottom: footer ? 0 : space.l }}
            >
              {children}
            </ScrollView>
          ) : (
            <View style={{ flex: 1 }}>{children}</View>
          )}
          {footer ? <SheetFooter>{footer}</SheetFooter> : null}
        </View>
      </SheetScroll.Provider>
    </KeyboardAvoidingView>
  )
}

/** Opaque dialog surface, matching Settings rather than tinting the content behind it. */
function SheetPanel({ children }: { children: ReactNode }) {
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  return (
    <View
      style={{
        width: Math.min(width - 16, READABLE_WIDTH),
        alignSelf: 'center',
        backgroundColor: c.window,
        borderRadius: radius.sheet,
        overflow: 'hidden',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: c.line2,
        marginBottom: Math.max(insets.bottom - 18, 8),
        maxHeight: `${sheetLayout.maxHeightRatio * 100}%`,
      }}
    >
      {children}
    </View>
  )
}

function FloatingSheet({ open, onClose, title, children, scroll, search, onBack, action, footer }: SheetProps) {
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
    <SheetBody
      title={title}
      scroll={scroll}
      search={search}
      onBack={onBack}
      action={action}
      footer={footer}
      handle
      drag={pan.panHandlers}
    >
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
  options: readonly { key: K; label: string; count?: number; icon?: Icon }[]
  style?: StyleProp<ViewStyle>
  /** Compact, for a choice inside a toolbar or the composer: a small button's height, with a slop that keeps it tappable. */
  small?: boolean
}) {
  const { c, scheme } = useTheme()
  // Quiet track with a rounded-rectangle thumb (the 8-point control corner, the track's concentric around it): raised
  // with a hairline ring in light, selected fill in dark. The track is a button's height, so it lines up beside one.
  const height = (small ? control.height.sm : control.height.default) - 2 * SEGMENT_INSET
  const slop = slopFor(height + 2 * SEGMENT_INSET) + SEGMENT_INSET
  const track = c.hover
  const thumb = scheme === 'light' ? c.raised2 : c.selected
  return (
    <View
      accessibilityRole="tablist"
      style={[
        {
          flexDirection: 'row',
          backgroundColor: track,
          borderRadius: radius.s + SEGMENT_INSET,
          padding: SEGMENT_INSET,
        },
        style,
      ]}
    >
      {options.map((option) => {
        const selected = option.key === value
        const I = option.icon
        return (
          <Pressable
            key={option.key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={option.count ? `${option.label}, ${option.count}` : option.label}
            hitSlop={{ top: slop, bottom: slop }}
            onPress={() => {
              if (!selected) {
                tap()
                onChange(option.key)
              }
            }}
            style={{
              // Four equal quarters cut words like "Connectors" short, so then each takes its word's width and a share.
              ...(options.length > 3 ? { flexGrow: 1, flexShrink: 1 } : { flex: 1 }),
              minHeight: height,
              paddingVertical: 2,
              paddingHorizontal: space.s,
              borderRadius: radius.s,
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'row',
              gap: 6,
              backgroundColor: selected ? thumb : 'transparent',
              ...(selected && scheme === 'light'
                ? { borderWidth: StyleSheet.hairlineWidth, borderColor: c.line2 }
                : { borderWidth: StyleSheet.hairlineWidth, borderColor: 'transparent' }),
            }}
          >
            {I ? <I size={small ? 12 : control.icon.sm} color={selected ? c.text : c.text2} strokeWidth={1.9} /> : null}
            <T
              size={small ? font.caption : font.control}
              maxFontSizeMultiplier={BUTTON_FONT_LIMIT}
              weight={selected ? '600' : '500'}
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

/**
 * A progress bar with an optional vertical tick marking a reference point on the same scale
 * (a plan's price in Cost & tokens, or how much of a limit window has elapsed in Plan usage).
 */
export function MarkedBar({
  value,
  mark,
  color,
  height = 4,
  accessibilityLabel,
}: {
  /** Filled percentage, 0 to 100. */
  value: number
  /** Reference tick position as a percentage, 0 to 100; omitted to hide the tick. */
  mark?: number | null
  color: string
  height?: number
  accessibilityLabel?: string
}) {
  const { c } = useTheme()
  const clamped = Math.max(0, Math.min(100, value))
  const clampedMark = mark !== undefined && mark !== null ? Math.max(0, Math.min(100, mark)) : null
  const r = height / 2
  return (
    <View
      accessible={Boolean(accessibilityLabel)}
      accessibilityRole={accessibilityLabel ? 'progressbar' : undefined}
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={accessibilityLabel ? { min: 0, max: 100, now: Math.round(clamped) } : undefined}
      style={{ height, borderRadius: r, backgroundColor: c.fill }}
    >
      <View
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          bottom: 0,
          borderRadius: r,
          width: `${clamped}%`,
          backgroundColor: color,
        }}
      />
      {clampedMark !== null ? (
        <View
          style={{
            position: 'absolute',
            top: -2,
            bottom: -2,
            width: 2,
            left: `${clampedMark}%`,
            marginLeft: clampedMark >= 99 ? -2 : clampedMark <= 1 ? 0 : -1,
            backgroundColor: c.text,
          }}
        />
      ) : null}
    </View>
  )
}

export const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.l,
    paddingVertical: 11,
    minHeight: 48,
  },
})
