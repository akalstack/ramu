import { useEffect, useImperativeHandle, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react'
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { X } from '../icons'
import type { BrowserFieldFocus } from '@ramu/shared/browserBridge'
import { KEYBOARD_SENTINEL, keyboardFor, remoteKeys, type RemoteKey } from '../runtime/remoteKeyboard'
import { afterDismissals } from '../runtime/presentation'
import { usePresentation } from '../runtime/usePresentation'
import { TOUCH_TARGET, control, font, radius, space, useTheme } from '../theme'
import { Glass } from './Glass'
import { SheetSlot } from './SheetSlot'
import { IconButton, T, tap, type Icon, SmallButtons } from './ui'

/** Full-screen viewers (browser, computer) share one chrome: close on the left, the page title centred, one action right. */
export function ViewerHeader({
  title,
  subtitle,
  closeLabel,
  onClose,
  right,
}: {
  title: string
  subtitle?: string
  closeLabel: string
  onClose(): void
  right?: ReactNode
}) {
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.m, minHeight: 56 }}
    >
      <ControlPill icon={X} label={closeLabel} onPress={onClose} size={44} />
      <View style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
        <T accessibilityRole="header" weight="600" size={font.heading} numberOfLines={1}>
          {title}
        </T>
        {subtitle ? (
          <T tone="text2" size={font.caption} numberOfLines={1}>
            {subtitle}
          </T>
        ) : null}
      </View>
      {right ?? <View style={{ width: 44 }} accessibilityElementsHidden importantForAccessibility="no" />}
    </View>
  )
}

/** A round, filled icon control. Icon-only, so the label is required for screen readers. */
export function ControlPill({
  icon: I,
  label,
  onPress,
  disabled,
  size = 40,
  selected,
  badge,
  pillRef,
  solid,
}: {
  icon: Icon
  label: string
  onPress?(): void
  disabled?: boolean
  size?: number
  selected?: boolean
  /** A small count drawn in place of the icon, as a tab switcher shows its tabs. */
  badge?: string
  pillRef?: Ref<ComponentRef<typeof View>>
  /**
   * An opaque surface with an edge, and a filled on state: for controls beside a remote page, whose own colours would
   * otherwise swallow a faint pill.
   */
  solid?: boolean
}) {
  const { c } = useTheme()
  const on = !!selected && !!solid
  const ink = on ? c.primaryInk : selected ? c.accent : c.text
  return (
    <Pressable
      ref={pillRef}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected: !!selected }}
      disabled={disabled}
      hitSlop={4}
      onPress={() => {
        tap()
        onPress?.()
      }}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? control.disabledOpacity : 1,
        backgroundColor: on ? c.primary : pressed ? c.pressed : selected ? c.accentSoft : solid ? c.raised2 : c.fill,
        ...(solid ? { borderWidth: StyleSheet.hairlineWidth, borderColor: on ? c.primary : c.line2 } : {}),
        ...(solid && pressed ? { transform: [{ scale: 0.94 }] } : {}),
      })}
    >
      {badge ? (
        <View
          style={{
            minWidth: 20,
            height: 20,
            paddingHorizontal: 4,
            borderRadius: radius.xs,
            borderWidth: 1.6,
            borderColor: ink,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <T size={font.micro} weight="600" style={{ color: ink }}>
            {badge}
          </T>
        </View>
      ) : (
        <I size={Math.round(size * 0.45)} color={ink} strokeWidth={solid ? 2.1 : 1.9} />
      )}
    </Pressable>
  )
}

/** A message the page or another device is waiting on, shown between the chrome and the screen. */
/**
 * A note across the viewer. An action's error passes `onDismiss`, so it stays until it is closed or the next action,
 * however often the screen is read; a note about the screen itself goes when the screen is back.
 */
export function ViewerBanner({
  children,
  tone = 'text2',
  onDismiss,
  dismissLabel,
}: {
  children: ReactNode
  tone?: 'text2' | 'need' | 'bad'
  onDismiss?: () => void
  dismissLabel?: string
}) {
  const { c } = useTheme()
  return (
    <View
      accessibilityRole="alert"
      style={{
        marginHorizontal: space.m,
        marginBottom: space.s,
        padding: space.m,
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: space.s,
        borderRadius: radius.m,
        backgroundColor: tone === 'bad' ? c.badWash : c.fill,
        ...(tone === 'need' ? { borderLeftWidth: 2, borderLeftColor: c.need } : null),
      }}
    >
      <View style={{ flex: 1, gap: space.s }}>
        <SmallButtons.Provider value>{children}</SmallButtons.Provider>
      </View>
      {onDismiss ? (
        <IconButton
          icon={X}
          label={dismissLabel ?? ''}
          size={28}
          style={{ marginTop: -space.xs, marginRight: -space.xs }}
          onPress={() => {
            tap()
            onDismiss()
          }}
        />
      ) : null}
    </View>
  )
}

export type ViewerMenuItem = {
  key: string
  title: string
  icon: Icon
  onPress(): void
  destructive?: boolean
  disabled?: boolean
}

/** Opens a popover anchored under the control that opened it. */
export function useViewerMenu() {
  const anchor = useRef<ComponentRef<typeof View>>(null)
  const [at, setAt] = useState<{ top: number; right: number } | null>(null)
  const { width } = useWindowDimensions()
  const open = () =>
    anchor.current?.measureInWindow((x, y, w, h) => setAt({ top: y + h + 6, right: Math.max(space.s, width - x - w) }))
  return { anchor, at, open, close: () => setAt(null) }
}

/** The overflow menu: glass, icon rows, destructive items in red. Built here so it matches the app and runs in Expo Go. */
export function ViewerMenu({
  at,
  onClose,
  items,
  label,
  header,
}: {
  at: { top: number; right: number } | null
  onClose(): void
  items: ViewerMenuItem[]
  label: string
  /** What is on screen, above the actions: the page's title and where it runs, which the toolbar has no room for. */
  header?: { title: string; detail?: string }
}) {
  const { c } = useTheme()
  const { height } = useWindowDimensions()
  const dismissed = usePresentation('screen', !!at, onClose)
  return (
    <Modal
      visible={!!at}
      onDismiss={dismissed}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      // The computer viewer turns to landscape; the menu must open over it without rotating the app back.
      supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
    >
      <Pressable accessibilityLabel={label} style={{ flex: 1 }} onPress={onClose}>
        {at ? (
          <Glass
            radius={radius.xl}
            style={{ position: 'absolute', top: at.top, right: at.right, minWidth: 236, maxWidth: 300 }}
          >
            <ScrollView
              accessibilityRole="menu"
              bounces={false}
              style={{ maxHeight: Math.max(TOUCH_TARGET * 2, height - at.top - space.l) }}
              contentContainerStyle={{ paddingVertical: space.s }}
            >
              {header ? (
                <View
                  style={{
                    paddingHorizontal: space.l,
                    paddingTop: space.xs,
                    paddingBottom: space.s,
                    marginBottom: space.xs,
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: c.line2,
                  }}
                >
                  <T weight="600" numberOfLines={2}>
                    {header.title}
                  </T>
                  {header.detail ? (
                    <T tone="text2" size={font.caption} numberOfLines={2}>
                      {header.detail}
                    </T>
                  ) : null}
                </View>
              ) : null}
              {items.map((item) => {
                const tint = item.destructive ? c.bad : c.text
                return (
                  <Pressable
                    key={item.key}
                    accessibilityRole="menuitem"
                    accessibilityLabel={item.title}
                    accessibilityState={{ disabled: !!item.disabled }}
                    disabled={item.disabled}
                    onPress={() => {
                      tap()
                      onClose()
                      // iOS cannot present a sheet or picker while this menu is still fading out.
                      afterDismissals(item.onPress)
                    }}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: space.m,
                      minHeight: TOUCH_TARGET,
                      paddingHorizontal: space.l,
                      opacity: item.disabled ? control.disabledOpacity : 1,
                      backgroundColor: pressed ? c.pressed : 'transparent',
                    })}
                  >
                    <item.icon size={control.icon.default} color={tint} strokeWidth={1.8} />
                    <T size={font.body} style={{ color: tint, flexShrink: 1 }} numberOfLines={1}>
                      {item.title}
                    </T>
                  </Pressable>
                )
              })}
            </ScrollView>
          </Glass>
        ) : null}
      </Pressable>
    </Modal>
  )
}

export type RemoteKeyboardHandle = {
  /** Raises the phone keyboard for a remote field of this kind. */
  open(kind?: BrowserFieldFocus['kind']): void
  close(): void
  isOpen(): boolean
}

/**
 * The phone's own keyboard, typing into the remote screen. A hidden field receives the keystrokes; each change is sent
 * as text, Backspace or Enter, so autocorrect, emoji and dictation all work without a custom key row.
 */
export function RemoteKeyboard({
  handle,
  label,
  onKeys,
  onFocusChange,
}: {
  handle: Ref<RemoteKeyboardHandle>
  label: string
  onKeys(keys: RemoteKey[]): void
  /** The phone keyboard rose or went away, so a toggle can show its state. */
  onFocusChange?(open: boolean): void
}) {
  const field = useRef<ComponentRef<typeof TextInput>>(null)
  // The field is never empty: deleting the sentinel is how Backspace reaches the remote screen, which works on
  // Android keyboards that send no key event for an empty field. A new object forces the reset to reach the field.
  const [value, setValue] = useState({ text: KEYBOARD_SENTINEL })
  const shadow = useRef(KEYBOARD_SENTINEL)
  const focused = useRef(false)
  const [kind, setKind] = useState<BrowserFieldFocus['kind']>()
  const kindNow = useRef(kind)
  kindNow.current = kind
  const send = useRef(onKeys)
  send.current = onKeys
  const reset = () => {
    shadow.current = KEYBOARD_SENTINEL
    setValue({ text: KEYBOARD_SENTINEL })
  }
  useImperativeHandle(
    handle,
    () => ({
      open: (next) => {
        reset()
        const changed = next !== kindNow.current
        setKind(next)
        // A focused field keeps its old keyboard when only the type changes, so drop focus and raise it again.
        if (changed && focused.current) field.current?.blur()
        setTimeout(() => field.current?.focus(), changed && focused.current ? 60 : 0)
      },
      close: () => field.current?.blur(),
      isOpen: () => focused.current,
    }),
    [],
  )
  const props = keyboardFor(kind)
  return (
    <TextInput
      ref={field}
      accessibilityLabel={label}
      {...props}
      value={value.text}
      autoCorrect={false}
      spellCheck={false}
      autoComplete="off"
      textContentType="none"
      caretHidden
      contextMenuHidden
      submitBehavior={props.multiline ? 'newline' : 'submit'}
      onFocus={() => {
        focused.current = true
        onFocusChange?.(true)
      }}
      onBlur={() => {
        focused.current = false
        onFocusChange?.(false)
      }}
      onChangeText={(next) => {
        const keys = remoteKeys(shadow.current, next)
        // What was typed already lives in the remote page; keep the hidden field short and never empty.
        if (!next.startsWith(KEYBOARD_SENTINEL) || next.length > 400) reset()
        else {
          shadow.current = next
          setValue({ text: next })
        }
        if (keys.length) send.current(keys)
      }}
      onSubmitEditing={() => send.current([{ kind: 'key', key: 'Enter' }])}
      style={{ position: 'absolute', left: 0, bottom: 0, width: 1, height: 1, opacity: 0 }}
      pointerEvents="none"
    />
  )
}

/** Full-screen viewers present over the chat as their own screen, with safe-area insets available inside the modal. */
export function ViewerScreen({
  open,
  onClose,
  children,
  landscape,
}: {
  open: boolean
  onClose(): void
  children: ReactNode
  landscape?: boolean
}) {
  const { c } = useTheme()
  // Presented only once any sheet it was asked from has left.
  const [clear, setClear] = useState(false)
  useEffect(() => {
    if (!open) return setClear(false)
    return afterDismissals(() => setClear(true))
  }, [open])
  const visible = open && clear
  const dismissed = usePresentation('screen', visible, onClose)
  return (
    <Modal
      visible={visible}
      onDismiss={dismissed}
      presentationStyle="fullScreen"
      animationType="slide"
      onRequestClose={onClose}
      supportedOrientations={landscape ? ['portrait', 'landscape', 'landscape-left', 'landscape-right'] : undefined}
    >
      <SafeAreaProvider style={{ backgroundColor: c.window }}>
        <ViewerScreenBody>
          {/* Callers let go of the content as they close; it stays until the window has slid away. */}
          <SheetSlot>{children}</SheetSlot>
        </ViewerScreenBody>
      </SafeAreaProvider>
    </Modal>
  )
}
function ViewerScreenBody({ children }: { children: ReactNode }) {
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: c.window }}
    >
      <View accessibilityViewIsModal style={{ flex: 1, paddingTop: insets.top }}>
        {children}
      </View>
    </KeyboardAvoidingView>
  )
}
