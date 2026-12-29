import { terminalOutputUpdate, type TerminalOutputState } from '@ramu/shared/workspace/terminalOutput'
import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, AppState, View } from 'react-native'
import { copyText } from '../runtime/feedback'
import { showToast } from '../runtime/toast'
import { TOUCH_TARGET, useTheme } from '../theme'
import { tap } from './ui'
import { WebView } from 'react-native-webview'
import { terminalHtml } from '../assets/terminal'
import type { TerminalViewProps } from './TerminalView'
import { terminalLinkMessage } from '../runtime/terminalLinkMessage'
import { terminalBlockCommand, terminalCopyMessage, type TerminalCopyChoices } from '../runtime/terminalCopy'
import { menuActions, menuLabel, type TerminalMenuAction } from '../runtime/terminalMenu'
import {
  terminalHoldMessage,
  terminalSelectionMessage,
  type TerminalHoldMenu,
  type TerminalSelectionState,
} from '../runtime/terminalSelection'
import { terminalSteerMessage } from '../runtime/terminalGesture'
import { TerminalSelection } from './TerminalSelection'
import { useSay } from '../i18n'

/** Chat marks selected text in the accent color; over the terminal's always dark page it needs this much of it. */
const HIGHLIGHT_ALPHA = '66'

export default function TerminalView({
  session,
  output,
  cursor,
  onInput,
  onResize,
  onSteer,
  enabled = true,
  keyboardAction,
  keyAction,
  fontSize,
  onFontSize,
  onLink,
  captureAction,
  onCapture,
  pasteAction,
  paste = 'none',
  onPaste,
  onAddScreen,
}: TerminalViewProps) {
  const say = useSay()
  const { c } = useTheme()
  const [appActive, setAppActive] = useState(AppState.currentState === 'active')
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setAppActive(state === 'active'))
    return () => subscription.remove()
  }, [])
  const view = useRef<WebView<object>>(null)
  const [ready, setReady] = useState(false)
  const previous = useRef<TerminalOutputState>({ output: '' })
  const consumedKey = useRef<number | undefined>(undefined)
  const consumedPaste = useRef<number | undefined>(undefined)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [selection, setSelection] = useState<TerminalSelectionState | null>(null)
  const [holdMenu, setHoldMenu] = useState<TerminalHoldMenu | null>(null)
  // What the menu asked the page to read, by the id it answers with; the screen's own asks count up from 1.
  const reads = useRef({ last: 0, waiting: new Map<number, (choices: TerminalCopyChoices) => void>() })
  const steering = useRef(false)
  // A terminal that goes away under the finger takes its pad along.
  const latestSteer = useRef(onSteer)
  useEffect(() => {
    latestSteer.current = onSteer
  })
  useEffect(
    () => () => {
      if (steering.current) latestSteer.current?.(null)
    },
    [],
  )
  const [screenReader, setScreenReader] = useState(false)
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then(setScreenReader, () => {})
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setScreenReader)
    return () => subscription.remove()
  }, [])
  const send = (value: object) => {
    const message = JSON.stringify(value)
    view.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent('message',{data:${JSON.stringify(message)}}));true;`,
    )
  }
  useEffect(() => {
    if (!ready) return
    const next = { session, output, cursor }
    const message = JSON.stringify(terminalOutputUpdate(previous.current, next))
    view.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent('message',{data:${JSON.stringify(message)}}));true;`,
    )
    previous.current = next
  }, [output, cursor, session, ready])
  useEffect(() => {
    if (!ready) return
    const message = JSON.stringify({ kind: 'gesture-control', enabled: enabled && appActive })
    view.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent('message',{data:${JSON.stringify(message)}}));true;`,
    )
    // A shell that ended can still be read and copied from, so only leaving the app closes the selection.
    if (!appActive) {
      setSelection(null)
      setHoldMenu(null)
      if (steering.current) latestSteer.current?.(null)
      steering.current = false
      send({ kind: 'selection-clear' })
    }
  }, [ready, enabled, appActive])
  useEffect(() => {
    if (!ready || !keyAction || consumedKey.current === keyAction.sequence) return
    consumedKey.current = keyAction.sequence
    if (!enabled || !appActive) return
    const message = JSON.stringify({ kind: 'key', key: keyAction.key })
    view.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent('message',{data:${JSON.stringify(message)}}));true;`,
    )
  }, [ready, enabled, appActive, keyAction])
  useEffect(() => {
    if (!ready || !fontSize) return
    const message = JSON.stringify({ kind: 'font', size: fontSize })
    view.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent('message',{data:${JSON.stringify(message)}}));true;`,
    )
  }, [ready, fontSize])
  useEffect(() => {
    if (ready) send({ kind: 'highlight', color: c.accent + HIGHLIGHT_ALPHA })
  }, [ready, c.accent])
  useEffect(() => {
    if (!ready || !captureAction) return
    const message = JSON.stringify({ kind: 'capture', id: captureAction.sequence })
    view.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent('message',{data:${JSON.stringify(message)}}));true;`,
    )
  }, [ready, captureAction])
  useEffect(() => {
    if (!ready || !pasteAction || consumedPaste.current === pasteAction.sequence) return
    consumedPaste.current = pasteAction.sequence
    if (!enabled || !appActive) return
    const message = JSON.stringify({ kind: 'paste', data: pasteAction.text })
    view.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent('message',{data:${JSON.stringify(message)}}));true;`,
    )
  }, [ready, enabled, appActive, pasteAction])
  useEffect(() => {
    if (!ready || !keyboardAction) return
    if (keyboardAction.visible) view.current?.requestFocus()
    const message = JSON.stringify({ kind: keyboardAction.visible ? 'focus' : 'blur' })
    view.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent('message',{data:${JSON.stringify(message)}}));true;`,
    )
  }, [ready, keyboardAction])
  const read = (then: (choices: TerminalCopyChoices) => void) => {
    const id = --reads.current.last
    reads.current.waiting.set(id, then)
    send({ kind: 'capture', id })
  }
  /** Shows the pad while a drag steers, with a tick as it takes over. */
  const steer = (state: Parameters<NonNullable<TerminalViewProps['onSteer']>>[0]) => {
    if (state && !steering.current) tap()
    steering.current = !!state
    onSteer?.(state)
  }
  const act = (action: TerminalMenuAction, pasted?: string) => {
    if (action === 'select-all') return send({ kind: 'selection-all' })
    if (action === 'select-command') return send({ kind: 'selection-block' })
    const { text, link } = selection ?? { text: '', link: null }
    send({ kind: 'selection-clear' })
    if (action === 'copy') void copyText(text)
    else if (action === 'copy-link' && link) void copyText(link.text)
    else if (action === 'open-link' && link) onLink?.(link.kind, link.text)
    else if (action === 'paste') onPaste?.(pasted)
    else if (action === 'add-screen') onAddScreen?.()
    else if (action === 'copy-screen') read(({ screen }) => copyRead(screen))
    else if (action === 'copy-command') read(({ blocks }) => copyRead(blocks[0] ? terminalBlockCommand(blocks[0]) : ''))
  }
  const copyRead = (text: string) => (text.trim() ? void copyText(text) : showToast(say('Nothing to copy yet.')))
  // What a hold on an empty place offers, for a screen reader, which cannot hold there.
  const spoken = menuActions({ menu: { x: 0, y: 0, command: true } }, { paste, addScreen: !!onAddScreen })
    .filter((action) => action !== 'paste' || paste === 'on')
    .map((name) => ({ name, label: say(menuLabel(name, false)) }))
  return (
    <View style={{ flex: 1 }} onLayout={(event) => setSize(event.nativeEvent.layout)}>
      <WebView<object>
        accessibilityLabel={say('Host terminal')}
        accessibilityHint={say(
          'Hold to select text or open a menu, and drag to select more. Pinch to change the text size.',
        )}
        ref={view}
        source={{ html: terminalHtml }}
        style={{ flex: 1, backgroundColor: '#0e0e10' }}
        originWhitelist={['about:blank']}
        onShouldStartLoadWithRequest={(request) => request.url === 'about:blank'}
        javaScriptEnabled
        scrollEnabled={false}
        keyboardDisplayRequiresUserAction={false}
        // iOS adds its form bar (previous, next, Done) over the keyboard for any field in a web page. A terminal has no
        // fields to move between, and the key bar already hides the keyboard.
        hideKeyboardAccessoryView
        onMessage={(event) => {
          try {
            const value = JSON.parse(event.nativeEvent.data)
            // The hold took: something is selected, or the menu is open.
            if (value.kind === 'hold' && appActive) tap()
            const selected = terminalSelectionMessage(value)
            if (selected !== undefined) setSelection(appActive ? selected : null)
            const steered = terminalSteerMessage(value)
            if (steered !== undefined) steer(enabled && appActive ? steered : null)
            const menu = terminalHoldMessage(value)
            if (menu !== undefined) setHoldMenu(appActive ? menu : null)
            if (value.kind === 'ready') setReady(true)
            if (value.kind === 'font' && Number.isInteger(value.size)) onFontSize?.(value.size)
            if (enabled && appActive && value.kind === 'input' && typeof value.data === 'string') onInput(value.data)
            if (value.kind === 'resize' && Number.isInteger(value.cols) && Number.isInteger(value.rows))
              onResize(value.cols, value.rows)
            const link = appActive ? terminalLinkMessage(value) : null
            if (link) onLink?.(link.kind, link.text)
            const capture = appActive ? terminalCopyMessage(value) : null
            const waiting = capture && reads.current.waiting.get(capture.id)
            if (waiting) {
              reads.current.waiting.delete(capture.id)
              waiting(capture)
            } else if (capture) onCapture?.(capture)
          } catch {}
        }}
      />
      <TerminalSelection
        state={selection}
        menu={holdMenu}
        {...size}
        paste={paste}
        addScreen={!!onAddScreen}
        onGrab={(handle) => send({ kind: 'selection-grab', handle })}
        onMove={(handle, x, y) => send({ kind: 'selection-move', handle, x, y })}
        onDrop={() => send({ kind: 'selection-drop' })}
        onAction={act}
      />
      {screenReader ? (
        <View
          accessible
          pointerEvents="none"
          accessibilityLabel={say('Terminal actions')}
          accessibilityActions={spoken}
          onAccessibilityAction={({ nativeEvent }) => {
            const action = spoken.find(({ name }) => name === nativeEvent.actionName)
            if (action) act(action.name)
          }}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, height: TOUCH_TARGET }}
        />
      ) : null}
    </View>
  )
}
