import { LiveBuffer } from '@ramu/shared/sync/streamSync'
import { exitClosesTab } from '@ramu/shared/terminalExit'
import { translate, type TranslationValues } from '@ramu/shared/i18n'
import { useEffect, useRef, useState } from 'react'
import {
  Alert,
  Dimensions,
  Keyboard as NativeKeyboard,
  LayoutAnimation,
  Platform,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Folder, GitBranch, ProjectGlyph, RepositoryGlyph, TerminalSquare, ThreadGlyph } from '../icons'
import { projectRepositories } from '../runtime/projectRepositories'
import { ProjectIcon } from './ProjectIcon'
import { font, space, useTheme } from '../theme'
import { PermissionNeeded } from './DevicePermissions'
import { useStore } from '../runtime/store'
import { useOpenTerminalLink } from '../runtime/openFile'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import type { TerminalInfo } from '@ramu/shared/api'
import type { TerminalAttachment } from '@ramu/shared/chat/terminalContext'
import { captureScreen } from '../runtime/terminalChat'
import TerminalView from './TerminalView'
import { terminalFontSize } from '../runtime/terminalGesture'
import { pasteStep } from '../runtime/terminalMenu'
import * as Clipboard from 'expo-clipboard'
import { keyPanelRoom, parseRail } from '../runtime/terminalKeys'
import { TerminalKeyPanel } from './TerminalKeyPanel'
import { isConversation } from '@ramu/shared/chat/conversations'
import { CONTEXT_GROUP, OTHER_REPOSITORIES_GROUP, type RepositoryGroups } from '@ramu/shared/workspace/repositoryGroups'
import { STANDALONE, type Chat } from '../runtime/types'
import { TerminalDock } from './TerminalDock'
import { TerminalGestureOverlay, type GesturePad } from './TerminalGestureOverlay'
import { TerminalTabs } from './TerminalTabs'
import { TerminalCopySheet } from './TerminalCopySheet'
import type { TerminalCopyChoices } from '../runtime/terminalCopy'
import { Button, T, tap } from './ui'
import { SheetGroup, SheetOption } from './SheetOptions'
import { useSay } from '../i18n'
import { showToast } from '../runtime/toast'
import { PickSheet } from './PickSheet'

/** The terminal text size this phone remembers, whatever host or thread it shows. */
const TERMINAL_FONT_DEVICE_KEY = 'pref-device:terminalFontSize'
/** How many times a failed first read of a terminal is tried again before its live output is shown without it. */
const HYDRATE_RETRIES = 3

/** Where a shell runs: a chat's checkout, or a whole project's folders (`project:<id>` on the host). */
export interface TerminalTarget {
  computerId: string
  ctx: string
  kind: 'project' | 'worktree' | 'chat' | 'folder'
  title: string
  subtitle: string
  project: boolean
  /** A project's own folder, or the thread's when it has no repository. */
  conversation?: boolean
}

const TARGET_ICONS = { project: RepositoryGlyph, worktree: GitBranch, chat: ThreadGlyph, folder: Folder }

/** One heading of the sheet that chooses where a shell runs. */
export interface TerminalTargetGroup {
  title: string
  targets: TerminalTarget[]
}

/**
 * The phone's terminal. Shells live on the computer, so leaving this screen or switching to another workspace never
 * closes them; a workspace with no shell gets one as soon as the screen opens.
 */
export function TerminalScreen({
  computerId,
  ctx: initialCtx,
  focus,
  onBack,
  onClosed,
  onAddToChat,
}: {
  computerId: string
  ctx: string
  /** A shell to show first, such as the one a Run button typed into. */
  focus?: string
  onBack(): void
  /** Called once every shell here has ended, such as a sign-in shell that closes itself when it succeeds. */
  onClosed?(): void
  /** Takes the rows on screen into the thread's message box; offered from a thread's own terminal. */
  onAddToChat?(attachment: TerminalAttachment): void
}) {
  const say = useSay()
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  const store = useStore()
  // Switching workspace happens here, in place: no new screen, and the sessions already seen show at once.
  const [ctx, setCtx] = useState(initialCtx)
  const chat = { computerId, taskId: ctx }
  const openTerminalLink = useOpenTerminalLink(computerId, ctx)
  const [sessionsOpen, setSessionsOpen] = useState(false)
  const [keysOpen, setKeysOpen] = useState(false)
  // Which keys sit on the rail is a choice for this device, kept with the other device-local drafts.
  const rail = parseRail(store.drafts?.['terminal-rail'])
  const saveRail = (next: string[]) => store.setDraft('terminal-rail', JSON.stringify(next))
  const [opening, setOpening] = useState(false)
  const openingRef = useRef(false)
  const listRevision = useRef(0)
  const currentContext = useRef(initialCtx)
  currentContext.current = ctx
  const [keyboardVisible, setKeyboardVisible] = useState(false)
  const pad = useRef<GesturePad>(null)
  const [keyAction, setKeyAction] = useState<{ sequence: number; key: string }>()
  const [keyboardAction, setKeyboardAction] = useState({ sequence: 0, visible: false })
  // The room under the dock: the keyboard's, or the key panel's at the keyboard's last height. Switching between the
  // two keeps the same room, so the terminal never moves; the keyboard rises over the panel or slides off it.
  const [keyboardRoom, setKeyboardRoom] = useState(0)
  const lastKeyboard = useRef(0)
  // Before the keyboard has shown once, a typical keyboard's height stands in.
  const { height: windowHeight } = useWindowDimensions()
  // Turned on its side, the phone has no room for the height its keyboard had upright.
  const keyPanelHeight = keyPanelRoom(lastKeyboard.current, windowHeight)
  useEffect(() => {
    const ios = Platform.OS === 'ios'
    const move = (to: number, duration?: number) => {
      if (duration)
        LayoutAnimation.configureNext({ duration, update: { duration, type: LayoutAnimation.Types.keyboard } })
      setKeyboardRoom(to)
    }
    const show = NativeKeyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      const height = ios
        ? Math.max(0, Dimensions.get('screen').height - e.endCoordinates.screenY)
        : e.endCoordinates.height
      if (height) lastKeyboard.current = height
      setKeyboardVisible(true)
      setKeysOpen(false)
      move(height, e.duration)
    })
    const hide = NativeKeyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (e) => {
      setKeyboardVisible(false)
      move(0, e.duration)
    })
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  const [latch, setLatch] = useState<'ctrl' | 'alt' | null>(null)
  // Changing the shell remounts the terminal view; if the keyboard was up it must come back up with the new one,
  // however it was raised (the dock button or a tap in the terminal).
  const keyboardBeforeSheet = useRef(false)
  const keepKeyboard = (up = keyboardVisible) => {
    if (up) setKeyboardAction((old) => ({ sequence: old.sequence + 1, visible: true }))
  }
  const [tabs, setTabs] = useState<TerminalInfo[]>([])
  const [active, setActive] = useState(0)
  const [output, setOutput] = useState('')
  // The text belongs to one shell; right after a tab change the view must not be handed the previous shell's.
  const [outputOwner, setOutputOwner] = useState<string>()
  const [error, setError] = useState('')
  const cursor = useRef(0)
  const size = useRef<{ cols: number; rows: number } | undefined>(undefined)
  const autoOpened = useRef(new Set<string>())
  const cache = useRef(new Map<string, { tabs: TerminalInfo[]; activeId: string | undefined }>())
  const activeId = useRef<string | undefined>(undefined)
  const focusId = useRef(focus)
  const keySequence = useRef(0)
  const [captureAction, setCaptureAction] = useState<{ sequence: number }>()
  const [copyChoices, setCopyChoices] = useState<TerminalCopyChoices | null>(null)
  const [pasteAction, setPasteAction] = useState<{ sequence: number; text: string }>()
  const terminal = tabs[active]
  const computer = store.computers.find((c) => c.id === chat?.computerId)
  // Without the host's Terminals permission the screen offers a request instead of a shell the host would refuse.
  const terminalAllowed = store.mayUse(computerId, 'terminal')
  const connected = computer?.status === 'online'
  const write = async (data: string) => {
    if (
      !chat ||
      !terminal ||
      terminal.exited ||
      store.computers.find((c) => c.id === chat.computerId)?.status !== 'online'
    )
      return
    try {
      await store.invoke(chat.computerId, 'term.write', terminal.id, data)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const open = async () => {
    if (!chat || openingRef.current || !connected || computer?.access === 'viewer') return
    const context = ctx
    openingRef.current = true
    listRevision.current += 1
    setError('')
    keepKeyboard()
    setOpening(true)
    try {
      const term = await store.invoke(chat.computerId, 'term.open', chat.taskId, null, 80, 24)
      if (currentContext.current !== context) return
      setTabs((old) => (old.some((entry) => entry.id === term.id) ? old : [...old, term]))
      setActive(tabs.length)
      setKeyAction(undefined)
      setLatch(null)
      setSessionsOpen(false)
    } catch (e) {
      if (currentContext.current === context) setError(e instanceof Error ? e.message : String(e))
    } finally {
      openingRef.current = false
      setOpening(false)
    }
  }
  useEffect(() => {
    cache.current.set(ctx, { tabs, activeId: tabs[active]?.id })
    activeId.current = tabs[active]?.id
  }, [tabs, active, ctx])
  const switchTo = (target: TerminalTarget) => {
    tap()
    const cached = cache.current.get(target.ctx)
    activeId.current = cached?.activeId
    setCtx(target.ctx)
    setTabs(cached?.tabs ?? [])
    setActive(Math.max(0, cached?.tabs.findIndex((t) => t.id === cached.activeId) ?? 0))
    setOutput('')
    setKeyAction(undefined)
    setLatch(null)
    setError('')
  }
  // The host's list is the truth: it follows this workspace's shells opened or closed on the desktop, too.
  useEffect(() => {
    let alive = true
    const load = async (auto: boolean) => {
      const revision = listRevision.current
      // Managed commands have their own inspect/stop sheet; an ordinary shell tab must not adopt their handles.
      let list = (await store.invoke(computerId, 'term.list', ctx)).filter((terminal) => !terminal.background)
      if (!alive || revision !== listRevision.current) return
      if (
        !list.length &&
        auto &&
        !autoOpened.current.has(ctx) &&
        !openingRef.current &&
        computer?.access !== 'viewer' &&
        terminalAllowed
      ) {
        autoOpened.current.add(ctx)
        openingRef.current = true
        setOpening(true)
        try {
          list = [await store.invoke(computerId, 'term.open', ctx, null, 80, 24)]
        } finally {
          openingRef.current = false
          setOpening(false)
        }
      }
      if (!alive || (!list.length && openingRef.current)) return
      if (!list.length && !auto && onClosed) return onClosed()
      setTabs(list)
      setActive((previous) => {
        const index = list.findIndex((t) => t.id === (focusId.current ?? activeId.current))
        if (index >= 0) focusId.current = undefined
        return index >= 0 ? index : Math.min(previous, Math.max(0, list.length - 1))
      })
    }
    if (connected)
      load(true).catch((e) => {
        if (alive) setError(e.message)
      })
    const off = store.subscribe(computerId, (channel, value) => {
      if (channel === 'background:connection' || (channel === 'term:changed' && value.taskId === ctx))
        load(false).catch(() => {})
    })
    return () => {
      alive = false
      off()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [computerId, ctx, connected] by design; the values it reads beyond these are current as of that run
  }, [computerId, ctx, connected])
  const hostStatus = store.computers.find((c) => c.id === chat?.computerId)?.status
  useEffect(() => {
    if (!terminal) return
    let alive = true,
      hydrating = true
    // Chunks that arrive while a snapshot is loading wait here, bounded; past the bounds the snapshot is fetched again.
    const buffer = new LiveBuffer<{ data: string; cursor?: number }>(2000, 2_000_000)
    const append = (value: { data: string; cursor?: number }) => {
      if (value.cursor != null && value.cursor <= cursor.current) return
      const data =
        value.cursor != null
          ? value.data.slice(Math.max(0, cursor.current - (value.cursor - value.data.length)))
          : value.data
      cursor.current = value.cursor ?? cursor.current + data.length
      setOutput((old) => (old + data).slice(-256_000))
    }
    // `since` fetches only what this view has not shown; without it the view starts again from the held output.
    const hydrate = (since?: number) => {
      hydrating = true
      // An absent `since` must not be sent as an empty slot: it crosses the link as null, which no snapshot form accepts.
      const request =
        since === undefined
          ? store.invoke(chat.computerId, 'term.snapshot', terminal.id)
          : store.invoke(chat.computerId, 'term.snapshot', terminal.id, since)
      request
        .then((snapshot) => {
          if (!alive) return
          const queued = buffer.drain()
          if (since === undefined || snapshot.resume === 'snapshot') {
            cursor.current = snapshot.cursor
            setOutput(snapshot.output)
          } else append({ data: snapshot.output, cursor: snapshot.cursor })
          hydrating = false
          failures = 0
          if (queued) queued.forEach(append)
          else hydrate(cursor.current)
          setError('')
        })
        .catch((e) => {
          if (!alive) return
          setError(e.message)
          // One failed read must not leave the screen holding back everything the shell prints after it. It is tried
          // again a few times, and after that the live output is shown as it comes.
          if (++failures <= HYDRATE_RETRIES) retry = setTimeout(() => alive && hydrate(since), 2000)
          else {
            hydrating = false
            buffer.drain()?.forEach(append)
          }
        })
    }
    let failures = 0
    let retry: ReturnType<typeof setTimeout> | undefined
    const openedAt = Date.now()
    const off = store.subscribe(chat.computerId, (channel, value) => {
      // What the shell printed while the phone was away is read from where this view stopped.
      if (channel === 'background:connection' && !hydrating) hydrate(cursor.current)
      if (channel !== 'term:data' && channel !== 'term:behind' && channel !== 'term:exit') return
      if (value.id !== terminal.id) return
      if (channel === 'term:data') {
        if (hydrating) buffer.push({ seq: 0, size: value.data.length, value })
        else append(value)
      }
      // The host held output back from a slow connection: fetch the gap from where this view stopped.
      if (channel === 'term:behind' && !hydrating) hydrate(cursor.current)
      if (channel === 'term:exit') {
        if (exitClosesTab(value.code, Date.now() - openedAt)) {
          // Closed on the host too, so the ended shell does not come back as a tab next time.
          void store.invoke(chat.computerId, 'term.close', value.id).catch(() => {})
          setTabs((old) => old.filter((t) => t.id !== value.id))
          setActive(0)
          setKeyAction(undefined)
          setLatch(null)
        } else setTabs((old) => old.map((t) => (t.id === value.id ? { ...t, exited: true } : t)))
      }
    })
    // Terminal output reaches the phone only while a terminal is on screen.
    const unwatch = store.watch(chat.computerId, ['term:data', 'term:behind'], {
      'term:data': [terminal.id],
      'term:behind': [terminal.id],
    })
    setOutput('')
    setOutputOwner(terminal.id)
    cursor.current = 0
    hydrate()
    return () => {
      alive = false
      clearTimeout(retry)
      off()
      unwatch()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [chat?.computerId, terminal?.id, hostStatus] by design; the values it reads beyond these are current as of that run
  }, [chat?.computerId, terminal?.id, hostStatus])
  // The view stays mounted across tabs, so it will not report its size again; hand the new shell the one on screen.
  useEffect(() => {
    if (terminal && !terminal.exited && connected && size.current)
      void store.invoke(computerId, 'term.resize', terminal.id, size.current.cols, size.current.rows).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [terminal?.id, connected] by design; the values it reads beyond these are current as of that run
  }, [terminal?.id, connected])
  const press = async (label: string) => {
    tap()
    if (label === 'ctrl' || label === 'alt') return setLatch((old) => (old === label ? null : label))
    if (label !== 'paste') {
      setKeyAction({ sequence: ++keySequence.current, key: label })
      return
    }
    await paste()
  }
  /** Pastes `text`, or what the clipboard holds when nothing has read it yet. */
  const paste = async (text?: string) => {
    // iOS answers '' (or rejects) when the person denied Paste from Other Apps, so an empty read needs a word.
    const step = pasteStep(text ?? (await Clipboard.getStringAsync().catch(() => '')), latch)
    setLatch(null)
    if (step.kind === 'empty') {
      showToast(
        Platform.OS === 'ios'
          ? say(
              'Nothing to paste. If the clipboard has text, allow Ramu to paste in Settings → Ramu → Paste from Other Apps.',
            )
          : say('Nothing to paste.'),
      )
      return
    }
    if (step.kind === 'ask')
      Alert.alert(say('Paste into host terminal?'), step.text.slice(0, 1000), [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Paste'), onPress: () => setPasteAction({ sequence: ++keySequence.current, text: step.text }) },
      ])
    else void write(step.text)
  }

  const close = async (value: TerminalInfo) => {
    const wasUp = keyboardVisible // a confirmation dialog hides the keyboard before the answer
    const remove = () => {
      keepKeyboard(wasUp)
      void store
        .invoke(chat.computerId, 'term.close', value.id)
        .then(() => {
          setTabs((old) => old.filter((t) => t.id !== value.id))
          setActive(0)
          setKeyAction(undefined)
          setLatch(null)
        })
        .catch((e) => setError(e.message))
    }
    // An idle prompt or an ended session closes at once; only a running command asks first.
    const running =
      !value.exited &&
      (await store.invoke(chat.computerId, 'term.busy', [value.id]).then(
        (count) => count > 0,
        () => true,
      ))
    if (!running) return remove()
    Alert.alert(
      say('Stop the running command?'),
      `${value.cwd}\n\n${say('Closing this terminal ends what is running in it.')}`,
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Close terminal'), style: 'destructive', onPress: remove },
      ],
    )
  }
  const toggleKeyboard = () => {
    if (keysOpen) {
      setKeysOpen(false)
      return
    }
    const visible = !keyboardVisible
    setKeyboardVisible(visible)
    setKeyboardAction((old) => ({ sequence: old.sequence + 1, visible }))
    if (!visible) NativeKeyboard.dismiss()
  }
  const listed = terminalTargets(store, computerId)
  const openedFrom = listed.find((target) => target.ctx === initialCtx && target.conversation)
  const groups = terminalTargetGroups(
    listed,
    initialCtx,
    openedFrom ? projectRepositories(store, computerId, initialCtx) : null,
  )
  const targets = groups.flatMap((group) => group.targets)
  const directory = terminal?.cwd.replace(/\\/g, '/').split('/').filter(Boolean).pop() || (terminal ? '/' : undefined)
  const addScreen = onAddToChat
    ? () => {
        const shown = terminal && outputOwner === terminal.id ? output : ''
        const attachment = captureScreen(
          shown,
          size.current?.rows ?? 40,
          say('Shell {0}', { 0: active + 1 }),
          `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        )
        if (!attachment) return setError(say('Nothing on screen to add yet.'))
        onAddToChat(attachment)
      }
    : undefined
  // Its two parts share every handler: the top bar and the key bar above the keyboard.
  const dock = (part: 'top' | 'keys') => (
    <TerminalDock
      part={part}
      workspace={targets.find((target) => target.ctx === ctx)?.title ?? say('Terminal')}
      kind={targets.find((target) => target.ctx === ctx)?.kind}
      detail={
        targets.find((target) => target.ctx === ctx)?.kind === 'worktree'
          ? targets.find((target) => target.ctx === ctx)?.subtitle
          : undefined
      }
      computer={computer?.name ?? say('Terminal')}
      directory={directory}
      hasShell={tabs.length > 0}
      exited={terminal?.exited}
      connected={connected}
      keyboardVisible={keyboardVisible || keysOpen}
      latch={latch}
      rail={rail}
      onBack={onBack}
      onAddToChat={addScreen}
      onWorkspace={() => {
        setKeysOpen(false)
        keyboardBeforeSheet.current = keyboardVisible
        setKeyboardVisible(false)
        NativeKeyboard.dismiss()
        setKeyboardAction((old) => ({ sequence: old.sequence + 1, visible: false }))
        setSessionsOpen(true)
      }}
      onCopy={() => {
        setKeysOpen(false)
        keyboardBeforeSheet.current = keyboardVisible
        setKeyboardVisible(false)
        NativeKeyboard.dismiss()
        setKeyboardAction((old) => ({ sequence: old.sequence + 1, visible: false }))
        setCaptureAction({ sequence: ++keySequence.current })
      }}
      onMoreKeys={() => {
        // Open, the same button brings the keyboard back over the panel; the keyboard's rise closes the panel.
        if (keysOpen) return setKeyboardAction((old) => ({ sequence: old.sequence + 1, visible: true }))
        setKeysOpen(true)
        NativeKeyboard.dismiss()
        setKeyboardAction((old) => ({ sequence: old.sequence + 1, visible: false }))
      }}
      onKeyboard={toggleKeyboard}
      onSteer={(state) => pad.current?.show(state)}
      onKey={(label) => {
        void press(label)
        setKeyboardAction((old) => ({ sequence: old.sequence + 1, visible: true }))
      }}
    />
  )
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: c.terminal,
        paddingTop: insets.top,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      <Stack.Screen options={{ headerShown: false }} />
      <StatusBar style="light" />
      <View style={{ flex: 1 }}>
        {error ? (
          <T tone="bad" style={{ padding: space.m }}>
            {error}
          </T>
        ) : null}
        <View style={{ flex: 1, paddingHorizontal: 6, paddingTop: 4 }}>
          {!terminal ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 }}>
              <TerminalSquare size={32} color="#a1a1a8" strokeWidth={1.5} />
              <T size={font.heading} weight="600" style={{ color: '#f5f5f7' }}>
                {say('Your host’s shell')}
              </T>
              <T size={font.control} style={{ color: '#a1a1a8', textAlign: 'center', lineHeight: 20 }}>
                {computer?.access === 'viewer'
                  ? say('This device has view-only access to this host.')
                  : connected
                    ? say('Open a session to run commands in this workspace.')
                    : say('Reconnect to this host to open a terminal.')}
              </T>
              {computer?.access !== 'viewer' && !terminalAllowed ? (
                <PermissionNeeded computerId={computerId} permission="terminal" />
              ) : (
                <Button
                  title={opening ? say('Opening terminal…') : say('New terminal')}
                  disabled={opening || !connected || computer?.access === 'viewer'}
                  onPress={() => void open()}
                />
              )}
            </View>
          ) : (
            <TerminalView
              enabled={!terminal.exited && connected}
              keyboardAction={keyboardAction}
              keyAction={keyAction}
              captureAction={captureAction}
              onCapture={(choices) => {
                if (choices.id === captureAction?.sequence) setCopyChoices(choices)
              }}
              pasteAction={pasteAction}
              paste={
                computer?.access === 'viewer' || !terminalAllowed
                  ? 'none'
                  : connected && !terminal.exited
                    ? 'on'
                    : 'off'
              }
              onPaste={(text) => void paste(text)}
              onAddScreen={addScreen}
              session={terminal.id}
              output={outputOwner === terminal.id ? output : ''}
              fontSize={terminalFontSize(store.drafts?.[TERMINAL_FONT_DEVICE_KEY])}
              onLink={(kind, text) => void openTerminalLink(kind, text, terminal.cwd)}
              onFontSize={(next) => store.setDraft(TERMINAL_FONT_DEVICE_KEY, String(terminalFontSize(next)))}
              onInput={(data) => {
                if (latch === 'ctrl' && data.length === 1)
                  data = String.fromCharCode(data.toUpperCase().charCodeAt(0) & 31)
                else if (latch === 'alt') data = '\x1b' + data
                setLatch(null)
                void write(data)
              }}
              onSteer={(state) => pad.current?.show(state)}
              onResize={(cols, rows) => {
                if (cols >= 2 && rows >= 2) size.current = { cols, rows }
                if (chat && connected && cols >= 2 && rows >= 2)
                  void store
                    .invoke(chat.computerId, 'term.resize', terminal.id, cols, rows)
                    .catch((e) => setError(e.message))
              }}
            />
          )}
          <TerminalGestureOverlay ref={pad} />
        </View>
        <TerminalTabs
          tabs={tabs}
          active={active}
          busy={opening || !connected || computer?.access === 'viewer' || !terminalAllowed}
          onNew={() => void open()}
          onSelect={(index) => {
            tap()
            keepKeyboard()
            setActive(index)
            setKeyAction(undefined)
            setLatch(null)
          }}
          onClose={(value) => void close(value)}
        />
        <View
          style={{
            paddingHorizontal: 10,
            paddingTop: 8,
            paddingBottom: keyboardVisible || keysOpen ? 6 : Math.max(insets.bottom, 10),
          }}
        >
          <View style={{ gap: 6 }}>
            {dock('top')}
            {dock('keys')}
          </View>
        </View>
        {keysOpen || keyboardRoom ? (
          <View style={{ height: keysOpen ? Math.max(keyboardRoom, keyPanelHeight) : keyboardRoom }}>
            {keysOpen ? (
              <TerminalKeyPanel
                height={Math.max(keyboardRoom, keyPanelHeight)}
                rail={rail}
                disabled={!connected || !!terminal?.exited}
                onPress={(label) => void press(label)}
                onRail={(next) => saveRail(next)}
              />
            ) : null}
          </View>
        ) : null}
      </View>
      <PickSheet
        open={sessionsOpen}
        title={say('Workspace')}
        onClose={() => {
          setSessionsOpen(false)
          keepKeyboard(keyboardBeforeSheet.current)
        }}
      >
        {groups.map((group) => (
          <SheetGroup key={group.title} title={say(group.title)}>
            {group.targets.map((target) => (
              <SheetOption
                key={target.ctx}
                icon={target.conversation ? ProjectGlyph : TARGET_ICONS[target.kind]}
                leading={
                  target.kind === 'project' ? (
                    <ProjectIcon
                      project={{
                        computerId,
                        id: `${computerId}:${target.ctx.slice('project:'.length)}`,
                        name: target.title,
                      }}
                      size={22}
                    />
                  ) : undefined
                }
                title={target.title}
                help={target.subtitle}
                selected={target.ctx === ctx}
                onPress={() => {
                  setSessionsOpen(false)
                  if (target.ctx !== ctx) switchTo(target)
                  keepKeyboard(keyboardBeforeSheet.current)
                }}
              />
            ))}
          </SheetGroup>
        ))}
        <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l + 4, paddingTop: space.s }}>
          {say('Shells keep running in their own workspace while you look at another.')}
        </T>
      </PickSheet>
      <TerminalCopySheet
        choices={copyChoices}
        onClose={() => {
          setCopyChoices(null)
          keepKeyboard(keyboardBeforeSheet.current)
        }}
      />
    </View>
  )
}

/**
 * The context a chat's shells belong to, as on the desktop: the project's folders, an isolated worktree, or the
 * chat itself when it has no project. Chats sharing a checkout share its terminal sessions.
 */
export function terminalCtx(chat: Pick<Chat, 'taskId' | 'projectId' | 'workspaceId'>): string {
  if (chat.projectId === STANDALONE) return chat.taskId
  if (chat.workspaceId) return `worktree:${chat.workspaceId}`
  return `project:${chat.projectId.slice(chat.projectId.indexOf(':') + 1)}`
}

/**
 * The sheet's headings. Opened from a project, its own folder leads as the default, then its Context and the other
 * repositories (`groups`), as on the desktop.
 */
export function terminalTargetGroups(
  targets: readonly TerminalTarget[],
  openedFrom: string,
  groups: RepositoryGroups<{ id: string }> | null,
): TerminalTargetGroup[] {
  const own = targets.filter((target) => target.conversation && target.ctx === openedFrom)
  const rest = targets.filter((target) => !own.includes(target))
  const repositories = rest.filter((target) => target.kind === 'project')
  const of = (id: string) => repositories.filter((target) => target.ctx === `project:${id}`)
  const context = (groups?.context ?? []).flatMap((place): TerminalTarget[] =>
    place.kind === 'repository'
      ? of(place.repository.id)
      : own.map(({ computerId }) => ({
          computerId,
          ctx: place.id,
          kind: 'folder',
          title: place.name,
          subtitle: place.path,
          project: false,
        })),
  )
  return [
    { title: 'This project', targets: own },
    { title: CONTEXT_GROUP, targets: context },
    {
      title: context.length ? OTHER_REPOSITORIES_GROUP : 'Repositories',
      targets: groups ? groups.others.flatMap(({ id }) => of(id)) : repositories,
    },
    { title: 'Worktrees', targets: rest.filter((target) => target.kind === 'worktree') },
    { title: 'Projects', targets: rest.filter((target) => target.conversation) },
    { title: 'Threads', targets: rest.filter((target) => target.kind === 'chat' && !target.conversation) },
  ].filter((group) => group.targets.length)
}

/** Every place a shell can run on this computer: each project's folders, each isolated worktree, each project-less chat. */
export function terminalTargets(store: ReturnType<typeof useStore>, computerId: string): TerminalTarget[] {
  const say = (text: string, values?: TranslationValues) => translate(store.language, text, values)
  const targets = store.projects
    .filter((p) => p.computerId === computerId)
    .map<TerminalTarget>((p) => ({
      computerId,
      ctx: `project:${p.id.slice(p.id.indexOf(':') + 1)}`,
      kind: 'project',
      title: p.name,
      subtitle: p.kind === 'workspace' ? say('Workspace · {0} repos', { 0: p.repos.length }) : say('Current checkout'),
      project: true,
    }))
  const seen = new Set(targets.map((t) => t.ctx))
  for (const chat of store.chats) {
    if (chat.computerId !== computerId || !chat.taskId || chat.pending || chat.status === 'archived') continue
    const ctx = terminalCtx(chat)
    if (seen.has(ctx)) continue
    seen.add(ctx)
    const project = store.projects.find((p) => p.id === chat.projectId)?.name
    // A worktree is named by its project and told apart by its branch, which is what says which checkout you are in.
    targets.push(
      chat.projectId === STANDALONE
        ? {
            computerId,
            ctx,
            kind: 'chat',
            title: chat.title,
            subtitle: say(isConversation(chat) ? 'Project folder' : 'Thread without a repository'),
            project: false,
            ...(isConversation(chat) ? { conversation: true } : {}),
          }
        : {
            computerId,
            ctx,
            kind: 'worktree',
            title: project ?? say('Workspace'),
            subtitle: chat.branch || chat.title,
            project: true,
          },
    )
  }
  return targets
}
