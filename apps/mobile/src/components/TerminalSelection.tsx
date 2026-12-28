import * as Clipboard from 'expo-clipboard'
import { useRef, useState } from 'react'
import { PanResponder, Pressable, useWindowDimensions, View, type PanResponderInstance } from 'react-native'
import { Ellipsis } from '../icons'
import { Glass } from './Glass'
import { T, tap } from './ui'
import { font, ROW_FONT_LIMIT, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import {
  entryWidth,
  MENU_MARGIN,
  MENU_ROW,
  menuActions,
  menuAnchor,
  menuBar,
  menuLabel,
  menuPlace,
  type TerminalMenuAction,
  type TerminalPaste,
} from '../runtime/terminalMenu'
import type { TerminalHoldMenu, TerminalSelectionState } from '../runtime/terminalSelection'

const HANDLE_HIT = 44
const KNOB = 10
const PASTES: Clipboard.AcceptedContentType[] = ['plain-text', 'url']

/**
 * What a hold in the phone's terminal leaves on screen. Selected text has a knob above its start and below its end to
 * drag either way, as chat's selection has, and a bar of actions over it; an empty place has the bar at the finger.
 */
export function TerminalSelection({
  state,
  menu,
  width,
  height,
  paste,
  addScreen,
  onGrab,
  onMove,
  onDrop,
  onAction,
}: {
  state: TerminalSelectionState | null
  /** A hold on nothing; without a selection the bar stands there. */
  menu: TerminalHoldMenu | null
  width: number
  height: number
  paste: TerminalPaste
  /** Whether the rows on screen can go into a thread's message. */
  addScreen: boolean
  /** A handle is picked up, so the other end stays where it is while it moves. */
  onGrab(handle: 'start' | 'end'): void
  onMove(handle: 'start' | 'end', x: number, y: number): void
  /** The handle is let go, which brings the menu back. */
  onDrop(): void
  /** `pasted` is what the system's Paste control read; without it the clipboard is still to be read. */
  onAction(action: TerminalMenuAction, pasted?: string): void
}) {
  const say = useSay()
  const { c } = useTheme()
  const latest = useRef({ state, onGrab, onMove, onDrop })
  latest.current = { state, onGrab, onMove, onDrop }
  // Each handle remembers where its line's middle was when the finger landed, and follows the finger from there.
  const handle = (which: 'start' | 'end'): PanResponderInstance => {
    let origin = { x: 0, y: 0 }
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const current = latest.current.state
        const point = current?.[which]
        if (!current || !point) return
        origin = { x: point.x, y: point.y + current.lineHeight / 2 }
        latest.current.onGrab(which)
      },
      onPanResponderMove: (_event, gesture) =>
        latest.current.onMove(which, origin.x + gesture.dx, origin.y + gesture.dy),
      onPanResponderRelease: () => latest.current.onDrop(),
      onPanResponderTerminate: () => latest.current.onDrop(),
    })
  }
  const handles = useRef({ start: handle('start'), end: handle('end') }).current
  if (!state && !menu) return null
  const knob = (which: 'start' | 'end') => {
    const point = state?.[which]
    if (!point) return null
    const hitTop = point.y + state.lineHeight / 2 - HANDLE_HIT / 2
    return (
      <View
        key={which}
        {...handles[which].panHandlers}
        accessibilityLabel={which === 'start' ? say('Start of selection') : say('End of selection')}
        style={{
          position: 'absolute',
          left: point.x - HANDLE_HIT / 2,
          top: hitTop,
          width: HANDLE_HIT,
          height: HANDLE_HIT,
        }}
      >
        {/* The bar covers the selected row exactly; the knob sits above the start and below the end. */}
        <View
          style={{
            position: 'absolute',
            left: HANDLE_HIT / 2 - KNOB / 2,
            top: point.y - hitTop - (which === 'start' ? KNOB : 0),
            alignItems: 'center',
            width: KNOB,
          }}
        >
          {which === 'start' && (
            <View style={{ width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: c.accent }} />
          )}
          <View style={{ width: 2, height: state.lineHeight, backgroundColor: c.accent }} />
          {which === 'end' && (
            <View style={{ width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: c.accent }} />
          )}
        </View>
      </View>
    )
  }
  const held = state ? { selection: state } : { menu: menu! }
  // Text scrolled out of view keeps its selection; its bar comes back with it.
  if (state && !state.visible) return null
  return (
    <>
      {state ? knob('start') : null}
      {state ? knob('end') : null}
      {state?.dragging ? null : (
        <HoldMenu
          // A bar over other text, or at another place, starts closed.
          key={state ? `${state.link?.text ?? ''}:${state.text.length}` : `${menu!.x}:${menu!.y}`}
          held={held}
          area={{ width, height }}
          paste={paste}
          addScreen={addScreen}
          onAction={onAction}
        />
      )}
    </>
  )
}

/** The bar at the selection or the finger: the most useful actions, and the rest as a list in its place behind ⋯. */
function HoldMenu({
  held,
  area,
  paste,
  addScreen,
  onAction,
}: {
  held: Parameters<typeof menuActions>[0]
  area: { width: number; height: number }
  paste: TerminalPaste
  addScreen: boolean
  onAction(action: TerminalMenuAction, pasted?: string): void
}) {
  const say = useSay()
  const { c } = useTheme()
  const { fontScale } = useWindowDimensions()
  const [open, setOpen] = useState(false)
  const size = font.control * Math.min(ROW_FONT_LIMIT, Math.max(1, fontScale))
  const path = 'selection' in held && held.selection.link?.kind === 'path'
  const room = area.width - MENU_MARGIN * 2
  const { bar, more } = menuBar(
    menuActions(held, { paste, addScreen }).map((action) => {
      const label = say(menuLabel(action, path))
      return { action, label, width: entryWidth(label, size) }
    }),
    room,
  )
  const shown = open ? more : bar
  const menu = open
    ? { width: Math.min(room, Math.max(...more.map((entry) => entry.width))), height: more.length * MENU_ROW }
    : { width: bar.reduce((sum, entry) => sum + entry.width, more.length ? MENU_ROW : 0), height: MENU_ROW }
  const place = menuPlace(menuAnchor(held, area, KNOB), menu, area)
  const line = (index: number) =>
    open
      ? { borderTopWidth: index ? 0.5 : 0, borderTopColor: c.line2 }
      : { borderLeftWidth: index ? 0.5 : 0, borderLeftColor: c.line2 }
  const entry = (width: number, index: number) => ({
    width,
    height: MENU_ROW,
    alignItems: open ? ('flex-start' as const) : ('center' as const),
    justifyContent: 'center' as const,
    paddingHorizontal: space.s,
    ...line(index),
  })
  return (
    <Glass
      radius={MENU_ROW / 2}
      style={{
        position: 'absolute',
        ...place,
        ...menu,
        flexDirection: open ? 'column' : 'row',
        borderWidth: 0.5,
        borderColor: c.line2,
        overflow: 'hidden',
      }}
    >
      {shown.map(({ action, label, width }, index) => {
        const box = entry(open ? menu.width : width, index)
        // iOS reads the clipboard without asking only for its own Paste control. It greys itself with nothing to paste.
        if (action === 'paste' && paste === 'on' && Clipboard.isPasteButtonAvailable)
          return (
            <View key={action} style={{ ...box, paddingHorizontal: 0 }}>
              <Clipboard.ClipboardPasteButton
                acceptedContentTypes={PASTES}
                displayMode="labelOnly"
                cornerStyle="fixed"
                backgroundColor={c.raised}
                foregroundColor={c.text}
                style={{ width: box.width, height: MENU_ROW }}
                onPress={(data) => onAction('paste', data.type === 'text' ? data.text : '')}
              />
            </View>
          )
        const off = action === 'paste' && paste === 'off'
        return (
          <Pressable
            key={action}
            accessibilityRole="button"
            accessibilityState={{ disabled: off }}
            disabled={off}
            onPress={() => {
              tap()
              onAction(action)
            }}
            style={({ pressed }) => ({ ...box, backgroundColor: pressed ? c.pressed : 'transparent' })}
          >
            <T
              size={font.control}
              weight="500"
              tone={off ? 'text3' : 'text'}
              numberOfLines={1}
              maxFontSizeMultiplier={ROW_FONT_LIMIT}
            >
              {label}
            </T>
          </Pressable>
        )
      })}
      {!open && more.length ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={say('More actions')}
          onPress={() => {
            tap()
            setOpen(true)
          }}
          style={({ pressed }) => ({
            ...entry(MENU_ROW, bar.length),
            paddingHorizontal: 0,
            backgroundColor: pressed ? c.pressed : 'transparent',
          })}
        >
          <Ellipsis size={18} color={c.text} />
        </Pressable>
      ) : null}
    </Glass>
  )
}
