import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, View, type GestureResponderEvent } from 'react-native'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ClipboardPaste,
  Copy,
  Grid2X2,
  Keyboard,
  KeyboardOff,
  MessageSquarePlus,
  TerminalSquare,
} from '../icons'
import { Glass } from './Glass'
import { IconButton, Pill, T, tap, type Icon } from './ui'
import { TOUCH_TARGET, font, radius, useTheme } from '../theme'
import { DEFAULT_RAIL } from '../runtime/terminalKeys'
import { TerminalGesture, type TerminalGestureState } from '../runtime/terminalGesture'
import { useSay } from '../i18n'

const railIcons: Record<string, Icon> = { left: ArrowLeft, up: ArrowUp, down: ArrowDown, right: ArrowRight }
/** Keys that repeat while held, as a keyboard's arrows do: moving along a line or through history takes one hold. */
const REPEATS = new Set(['left', 'right', 'up', 'down'])
/** How long a hold waits before repeating, and how often it repeats then, at a keyboard's usual pace. */
const REPEAT_DELAY_MS = 400
const REPEAT_EVERY_MS = 70
/** How often the pad is redrawn while the cursor is steered, besides at each arrow sent. */
const PAD_MS = 32

/**
 * The terminal's controls, at the bottom where the thumb is: `top`, a row with Back, the workspace switcher (project on
 * top, host and folder below), Copy and Add to chat; `keys`, one slim bar right above the keyboard with the key rail,
 * more keys, paste and the keyboard itself. Shells (select, open, close) live in the tab strip above them.
 */
export function TerminalDock({
  part,
  workspace,
  kind,
  detail,
  computer,
  directory,
  hasShell,
  exited,
  connected,
  keyboardVisible,
  latch,
  onBack,
  onWorkspace,
  onKeyboard,
  onKey,
  onSteer,
  onMoreKeys,
  onAddToChat,
  onCopy,
  rail = DEFAULT_RAIL,
}: {
  part: 'top' | 'keys'
  workspace: string
  kind?: 'project' | 'worktree' | 'chat' | 'folder'
  /** The worktree's branch. */ detail?: string
  computer: string
  directory?: string
  hasShell: boolean
  exited?: boolean
  connected: boolean
  keyboardVisible: boolean
  latch: 'ctrl' | 'alt' | null
  onBack(): void
  onWorkspace(): void
  onKeyboard(): void
  onKey(label: string): void
  /** Dragging from a held arrow steers the cursor: where to and how fast, and null when the finger lifts. */
  onSteer(state: TerminalGestureState | null): void
  onMoreKeys?(): void
  /** Puts the rows on screen into the thread's message box; only a thread's own terminal offers it. */
  onAddToChat?(): void
  /** Offers what the terminal can copy: a command with its output, the screen, or text to select. */
  onCopy(): void
  /** The keys on the quiet rail, in order; the person's own choice from the keys sheet. */
  rail?: readonly string[]
}) {
  const say = useSay()
  // A held arrow: the wait before it repeats, then the repeat itself, and whether it repeated (its tap is then spent).
  const hold = useRef<{
    wait?: ReturnType<typeof setTimeout>
    beat?: ReturnType<typeof setInterval>
    repeated: boolean
  }>({ repeated: false })
  // Dragged from there it steers instead: the pad shows, and the rail stays still under the finger.
  const steer = useRef<{
    gesture: TerminalGesture
    x: number
    y: number
    /** A finger rather than a mouse, whose lift is told apart from sliding off the key. */ touch: boolean
    frame?: number
    shown: number
  }>(null)
  if (steer.current === null) steer.current = { gesture: new TerminalGesture(), x: 0, y: 0, touch: false, shown: 0 }
  const [held, setHeld] = useState(false)
  const latest = useRef({ onKey, onSteer })
  useLayoutEffect(() => {
    latest.current = { onKey, onSteer }
  })
  const release = () => {
    clearTimeout(hold.current.wait)
    clearInterval(hold.current.beat)
    hold.current.wait = hold.current.beat = undefined
  }
  const finish = () => {
    release()
    setHeld(false)
    const steering = steer.current!
    steering.gesture.cancel()
    if (steering.frame === undefined) return
    cancelAnimationFrame(steering.frame)
    steering.frame = undefined
    latest.current.onSteer(null)
  }
  const press = (label: string, event: GestureResponderEvent) => {
    // Back over the key while steering.
    if (steer.current!.frame !== undefined) return
    finish()
    steer.current!.x = event.nativeEvent.pageX
    steer.current!.y = event.nativeEvent.pageY
    hold.current.repeated = false
    hold.current.wait = setTimeout(() => {
      hold.current.repeated = true
      setHeld(true)
      steer.current!.gesture.begin(steer.current!.x, steer.current!.y, performance.now())
      latest.current.onKey(label)
      hold.current.beat = setInterval(() => latest.current.onKey(label), REPEAT_EVERY_MS)
    }, REPEAT_DELAY_MS)
  }
  const drag = (event: GestureResponderEvent) => {
    const steering = steer.current!
    steering.x = event.nativeEvent.pageX
    steering.y = event.nativeEvent.pageY
    const now = performance.now()
    steering.gesture.move(steering.x, steering.y, now)
    if (steering.frame !== undefined || !steering.gesture.steering) return
    release()
    const tick = () => {
      const at = performance.now()
      const state = steering.gesture.tick(at)
      if (state.steps && state.direction) latest.current.onKey(state.direction)
      if (state.steps || at - steering.shown >= PAD_MS) {
        steering.shown = at
        latest.current.onSteer(state)
      }
      steering.frame = requestAnimationFrame(tick)
    }
    steering.shown = 0
    steering.frame = requestAnimationFrame(tick)
  }
  const lift = () => {
    steer.current!.touch = false
    finish()
  }
  const off = !connected || !!exited
  // Leaving the terminal, or losing its shell, ends a hold that is still down.
  const ending = useRef(finish)
  useLayoutEffect(() => {
    ending.current = finish
  })
  useEffect(() => {
    if (off) ending.current()
  }, [off])
  useEffect(() => () => ending.current(), [])
  const { c } = useTheme()
  const button = (I: Icon, label: string, onPress: () => void, disabled = false) => (
    <IconButton
      icon={I}
      label={label}
      size={TOUCH_TARGET}
      tone="text"
      disabled={disabled}
      onPress={() => {
        tap()
        onPress()
      }}
    />
  )
  // The folder only earns a place when it says something the top line doesn't (a subfolder, or a worktree directory).
  const same = (a?: string, b?: string) =>
    !!a && !!b && a.toLowerCase().replace(/[^a-z0-9]/g, '') === b.toLowerCase().replace(/[^a-z0-9]/g, '')
  const folder = !hasShell
    ? say('No shell open')
    : same(directory, workspace) || same(directory, detail)
      ? undefined
      : directory
  if (part === 'top')
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 4 }}>
        {button(ChevronLeft, say('Back to thread'), onBack)}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={say('{0} on {1}. {2}. Switch workspace', {
            0: workspace,
            1: computer,
            2: directory ?? say('No shell open'),
          })}
          onPress={() => {
            tap()
            onWorkspace()
          }}
          style={({ pressed }) => ({
            flex: 1,
            minWidth: 0,
            minHeight: 48,
            paddingHorizontal: 16,
            paddingVertical: 6,
            borderRadius: radius.control,
            backgroundColor: pressed ? c.pressed : c.accentWash,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
          })}
        >
          <TerminalSquare size={19} strokeWidth={1.8} color={c.accent} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <T size={font.control} weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>
                {workspace}
              </T>
              {kind ? (
                <Pill>
                  {detail
                    ? `${say('Worktree')} · ${detail}`
                    : kind === 'project'
                      ? say('Repository')
                      : kind === 'worktree'
                        ? say('Worktree')
                        : kind === 'folder'
                          ? say('Folder')
                          : say('Thread')}
                </Pill>
              ) : null}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <View
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: 3,
                  backgroundColor: !connected ? c.need : exited ? c.text2 : c.ok,
                }}
              />
              <T size={font.micro} tone="text2" numberOfLines={1} style={{ flex: 1 }}>
                {!connected
                  ? `${computer} · ${say('Disconnected')}`
                  : exited
                    ? `${computer} · ${say('Session ended')}`
                    : folder
                      ? `${computer} · ${folder}`
                      : computer}
              </T>
            </View>
          </View>
          <ChevronDown size={14} color={c.text2} />
        </Pressable>
        {button(Copy, say('Copy from terminal'), onCopy, !hasShell)}
        {onAddToChat ? button(MessageSquarePlus, say('Add screen to message'), onAddToChat, !hasShell) : null}
      </View>
    )
  // A capsule holding capsule keys and round buttons. One row, keyboard up or down, so the terminal above never changes height when the keyboard comes and goes.
  return (
    <Glass radius={TOUCH_TARGET / 2 + 1} style={{ paddingHorizontal: 4, borderWidth: 0.5, borderColor: c.line2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <ScrollView
          style={{ flex: 1 }}
          horizontal
          scrollEnabled={!held}
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          contentContainerStyle={{ gap: 2 }}
        >
          {rail.map((label) => {
            const I = railIcons[label]
            return (
              <Pressable
                key={label}
                disabled={!connected || exited}
                accessibilityRole="button"
                accessibilityLabel={label === 'paste' ? say('Paste into terminal') : label}
                aria-pressed={label === 'ctrl' || label === 'alt' ? latch === label : undefined}
                accessibilityState={label === 'ctrl' || label === 'alt' ? { selected: latch === label } : undefined}
                {...(REPEATS.has(label)
                  ? {
                      onPressIn: (event: GestureResponderEvent) => press(label, event),
                      // A finger that slides off a held key steers, until it lifts.
                      onPressOut: () => {
                        if (!steer.current!.touch || !hold.current.repeated) finish()
                      },
                      onTouchStart: () => {
                        steer.current!.touch = true
                      },
                      onTouchMove: drag,
                      onTouchEnd: lift,
                      onTouchCancel: lift,
                    }
                  : {})}
                onPress={() => {
                  if (REPEATS.has(label) && hold.current.repeated) return
                  onKey(label)
                }}
                style={({ pressed }) => ({
                  opacity: !connected || exited ? 0.4 : 1,
                  minWidth: 42,
                  height: 44,
                  paddingHorizontal: 10,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: radius.full,
                  backgroundColor: latch === label ? c.primary : pressed ? c.pressed : 'transparent',
                })}
              >
                {I ? (
                  <I size={17} color={c.text2} strokeWidth={1.8} />
                ) : (
                  <T mono size={font.control} weight="500" style={{ color: latch === label ? c.primaryInk : c.text2 }}>
                    {label}
                  </T>
                )}
              </Pressable>
            )
          })}
        </ScrollView>
        {onMoreKeys ? button(Grid2X2, say('More terminal keys'), onMoreKeys, !connected || exited) : null}
        {button(ClipboardPaste, say('Paste into terminal'), () => onKey('paste'), !connected || exited)}
        {button(
          keyboardVisible ? KeyboardOff : Keyboard,
          keyboardVisible ? say('Hide terminal keyboard') : say('Show terminal keyboard'),
          onKeyboard,
          !hasShell || !connected || exited,
        )}
      </View>
    </Glass>
  )
}
