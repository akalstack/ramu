import { VIEW_ONLY_COMPUTER_NOTICE } from '../runtime/viewerAccess'
import { PermissionNeeded, RequestPermission } from './DevicePermissions'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, PanResponder, ScrollView, View, type GestureResponderEvent } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { useRouter } from 'expo-router'
import {
  ChevronLeft,
  ClipboardPaste,
  RotateCw,
  Ellipsis,
  House,
  Keyboard as KeyboardIcon,
  Layers,
  Lock,
  Minimize2,
  Monitor as MonitorIcon,
  Smartphone,
  Square,
  Power,
  Command,
  X,
} from '../icons'
import { repeat } from '@ramu/shared/repeat'
import { controlBar, turnOpen } from '@ramu/shared/control/status'
import { ControlBar, useControlNudge } from './ControlBar'
import { clampPan, pinchZoom, screenPoint, screenRect } from '../runtime/computerGestures'
import { translate } from '@ramu/shared/i18n'
import { COMPUTER_FRAME_STALE_MS, onPicture, type ComputerAction } from '@ramu/shared/computerBridge'
import type { ComputerSessionSummary } from '@ramu/shared/api'
import {
  computerShortcuts,
  longPress,
  needsHandoff,
  turnedOrientation,
  sendComputerInput,
  testDeviceShortcuts,
  TEST_DEVICE_NAVIGATION,
} from '@ramu/shared/computerControl'
import { screenStatus, screenView, screenViewerProblem, type ScreenNextStep } from '@ramu/shared/screenViewerProblem'
import { screenStepAction } from '../runtime/screenViewer'
import { ScreenProblem } from './ScreenProblem'
import type { Chat } from '../runtime/types'
import { useLatestStore, useStore, useStoreFields } from '../runtime/store'
import { font, space, useTheme } from '../theme'
import { Button, Sheet, T, tap } from './ui'
import {
  ControlPill,
  RemoteKeyboard,
  type RemoteKeyboardHandle,
  ViewerBanner,
  ViewerHeader,
  ViewerMenu,
  ViewerScreen,
  useViewerMenu,
  type ViewerMenuItem,
} from './ViewerChrome'
import { useTapMarks } from './TapMarks'
import { AgentOutline, AgentPointerLayer, useAgentActs } from './AgentPointer'
import { useComputerVideo, webrtc } from './useComputerVideo'
import {
  screenThing,
  screenTitle,
  isTestDevice,
  readThreadScreens,
  testDeviceScreen,
  LOCAL_INPUT_LIMIT,
  screenApp,
  screenHolder,
  screenTakenByUse,
  screenWords,
  showsLocalInputLimit,
  streamsVideo,
} from '@ramu/shared/computerStatus'
import { SmoothImage } from './SmoothImage'
import { afterDismissals } from '../runtime/presentation'
import { hostSettingsLink } from '../runtime/hostSettingsLink'

type Frame = { uri: string; width: number; height: number; capturedAt: number; generation: number }

const ORIGIN = { x: 0, y: 0 }
/** Two taps this close in time and place double-click. */
const DOUBLE_TAP_MS = 350
/** Scrolling sends at most this often while the finger moves, so a drag feels live without flooding the host. */
const SCROLL_EVERY_MS = 90
/** A touch that moves less than this many points is a tap, not a gesture. */
const TAP_SLOP = 10
/** A touch held this long right-clicks. */
const HOLD_MS = 500
/** The toolbar's and the device keys' controls: a size down from the full pills so one row holds them, still 44pt. */
const TOOLBAR_PILL = 44
const DEVICE_KEY_ICONS = { back: ChevronLeft, home: House, appSwitcher: Layers, lock: Lock } as const

/** The phone watches and steers the owning computer's screen. Nothing runs here; the host keeps every grant. */
function ComputerViewer({
  chat,
  session,
  onClose,
  onStopped,
}: {
  chat: Chat
  session: ComputerSessionSummary
  onClose(): void
  /** Computer use was stopped: return to the access choices. */
  onStopped(): void
}) {
  const store = useStore()
  const { c: theme } = useTheme()
  const t = (text: string, values?: Record<string, string>) => translate(store.language, text, values)
  const io = useRef(store)
  io.current = store
  const viewOnly = store.computers?.find((host) => host.id === chat.computerId)?.access === 'viewer'
  const target = `${chat.computerId}:${session.screen}`
  const scope = useRef(target)
  scope.current = target
  const writable = useCallback(
    () =>
      scope.current === target &&
      io.current.computers?.find((host) => host.id === chat.computerId)?.access !== 'viewer' &&
      io.current.isOnline(chat.computerId),
    [target, chat.computerId],
  )
  const router = useRouter()
  const [active, setActive] = useState(AppState.currentState === 'active')
  const [frame, setFrame] = useState<Frame | null>(null)
  // When this phone last saw the host's picture move on, by its own clock: the host's clock may differ from it.
  const [freshAt, setFreshAt] = useState(0)
  const [now, setNow] = useState(Date.now())
  // An action's failure (Take over, a key) stays until it is closed or the next action: the screen read every
  // 600 ms would otherwise clear it before it could be read.
  const [failure, setFailure] = useState<unknown>(null)
  // Why the screen cannot be shown, which the next read clears.
  const [screenFailure, setScreenFailure] = useState<unknown>(null)
  // Retry reads the screen again; its time is how long the first picture has been awaited.
  const [attempt, setAttempt] = useState({ count: 0, at: Date.now() })
  const [asked, setAsked] = useState(false)
  // Pinch zooms and two fingers move the picture on the phone only; nothing is sent to the computer for them.
  const [view, setView] = useState<{ zoom: number; pan: { x: number; y: number } }>({ zoom: 1, pan: ORIGIN })
  const { zoom, pan } = view
  const keyboard = useRef<RemoteKeyboardHandle>(null)
  const [typing, setTyping] = useState(false)
  const [keysOpen, setKeysOpen] = useState(false)
  const menu = useViewerMenu()
  const [area, setArea] = useState({ width: 0, height: 0 })
  const [current, setCurrent] = useState(session)
  // Every call names this very screen, so none can reach the thread's other one.
  const taskId = session.screen
  const words = screenWords(session.runtime.id)
  const ScreenIcon = isTestDevice(session.runtime.id) ? Smartphone : MonitorIcon
  // The main display and an app's window both stream from the host; an app falls back to snapshots when it is locked.
  const video = useComputerVideo(chat.computerId, taskId, streamsVideo(session.runtime.id), active)
  const live = video.status === 'live'
  const { pointer: agentPointer, doing } = useAgentActs(chat.computerId, taskId, active)
  // Once a computer is let go, the thread's plain id can answer with its test device. Never show or control that here.
  const ended = useRef(onStopped)
  ended.current = onStopped
  const device = isTestDevice(session.runtime.id)
  const follow = useCallback(
    (next: ComputerSessionSummary | null) => {
      if (!next || isTestDevice(next.runtime.id) !== device) {
        ended.current()
        return false
      }
      setCurrent(next)
      return true
    },
    [device],
  )
  const inControl =
    !viewOnly && current.controller.kind === 'human' && current.controlledHere !== false && !current.paused
  // Control follows use: a screen nobody drives takes this phone's touches, and the host makes it the person's at the
  // first one, so there is no Take over step.
  const free = !viewOnly && screenTakenByUse(current) && store.mayUse(chat.computerId, 'computer')
  const human = inControl || free
  const allowed = store.mayUse(chat.computerId, 'computer')
  const holder = screenHolder(current)
  const turn = turnOpen(chat.status)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setActive(state === 'active'))
    return () => subscription.remove()
  }, [])
  // Closing the viewer or leaving the app hands control back to the thread's agent, so nobody has to resume it later;
  // without an agent the person's control pauses instead.
  const handBack = useRef(() => {})
  handBack.current = () => {
    if (!writable()) return
    void io.current
      .invoke(chat.computerId, 'computer.giveToAgent', taskId)
      .catch(() => io.current.invoke(chat.computerId, 'computer.disconnect', taskId))
      .catch(() => {})
  }
  useEffect(() => {
    if (!active) handBack.current()
  }, [active])
  useEffect(() => () => handBack.current(), [])
  // Frames stop and the last one is dropped when the app is backgrounded, so no screen lingers in the app switcher.
  useEffect(() => {
    if (!active || live) {
      setFrame(null)
      return
    }
    let mounted = true
    let hash: string | undefined
    let shown: number | undefined
    let capturedAt: number | undefined
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        // The host holds the request until the screen changes, so an idle screen sends no image over the network.
        const next = await io.current.invoke(chat.computerId, 'computer.frame', taskId, ...(hash ? [hash] : []))
        hash = next.hash
        shown = next.generation
        const summary = await io.current.invoke(chat.computerId, 'computer.session', taskId)
        if (!mounted || !follow(summary)) return
        if (next.capturedAt !== capturedAt) {
          capturedAt = next.capturedAt
          setFreshAt(Date.now())
        }
        setFrame((previous) =>
          next.unchanged
            ? previous && { ...previous, capturedAt: next.capturedAt, generation: next.generation }
            : {
                uri: `data:${next.mimeType};base64,${next.data}`,
                width: next.width,
                height: next.height,
                capturedAt: next.capturedAt,
                generation: next.generation,
              },
        )
        setScreenFailure(null)
      } catch (reason) {
        // A screen that was let go fails to capture, so ask whether it is gone before calling it an error.
        const summary = await io.current.invoke(chat.computerId, 'computer.session', taskId).catch(() => undefined)
        // A capture cut short by control changing hands, or a host out of reach for a moment, ends with the next frame.
        const passing =
          (!!summary && shown !== undefined && summary.generation !== shown) || !io.current.isOnline(chat.computerId)
        // The same failure under the new owner is a real one.
        if (summary) shown = summary.generation
        if (mounted && (summary === undefined || follow(summary)) && !passing) setScreenFailure(reason)
      } finally {
        if (mounted) {
          setNow(Date.now())
          timer = setTimeout(() => void poll(), 600)
        }
      }
    }
    void poll()
    return () => {
      mounted = false
      clearTimeout(timer)
    }
  }, [active, live, chat.computerId, taskId, writable, follow, attempt])
  // The clock that says a picture stopped updating, or a first picture is slow, keeps running while a request waits.
  useEffect(() => {
    if (!active || live) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active, live])
  // With video there is no frame to carry the control generation, so read the session once a second.
  useEffect(() => {
    if (!live || !active) return
    let mounted = true
    const read = () =>
      io.current.invoke(chat.computerId, 'computer.session', taskId).then((next) => void (mounted && follow(next)))
    void read().catch(() => {})
    const stop = repeat(read, 1000)
    return () => {
      mounted = false
      stop()
    }
  }, [live, active, chat.computerId, taskId, follow])
  const stale = !live && !!frame && now - freshAt > COMPUTER_FRAME_STALE_MS
  const online = store.isOnline(chat.computerId)
  const screenState = screenView({
    online,
    error: live ? null : screenFailure,
    video: live,
    hasFrame: !!frame,
    stale,
    waitedMs: now - attempt.at,
    device,
  })
  const bar = controlBar({
    holder,
    thing: screenThing(current.runtime.id),
    name: screenApp(current),
    turn,
    mayUse: !viewOnly && allowed,
    picture: live || !!frame,
    ...screenStatus(screenState.state),
    doing,
    note: viewOnly ? 'View only' : asked ? 'Waiting for the device in control to allow it.' : null,
  })
  // A tap on a screen that isn't the person's to use makes the control bar stand out, instead of doing nothing.
  const [nudged, nudge] = useControlNudge(bar.status ? t(bar.status, bar.values) : null)
  const retry = () => {
    setScreenFailure(null)
    setAttempt((previous) => ({ count: previous.count + 1, at: Date.now() }))
  }
  const nextStep = (step: ScreenNextStep) => {
    const action = screenStepAction(step, device)
    if (action.kind === 'retry') return retry()
    if (action.kind === 'reconnect') {
      store.retry(chat.computerId)
      return retry()
    }
    if (action.kind === 'close') return onStopped()
    // Settings open under this full-screen viewer, so it closes first.
    onClose()
    afterDismissals(() => router.push(hostSettingsLink(store, chat.computerId, action.section)))
  }
  // The video's own size, which changes when a test device turns; taps are placed in it.
  const [videoSize, setVideoSize] = useState<{ width: number; height: number } | null>(null)
  useEffect(() => setVideoSize(null), [video.streamURL])
  const surface = live && video.streamURL && webrtc() ? (videoSize ?? video) : frame
  const act = async (work: () => Promise<unknown>) => {
    if (!writable()) return
    try {
      await work()
      setFailure(null)
    } catch (reason) {
      setFailure(reason)
    }
  }
  // Control changing hands under a touch is no error to show: the control line says who has the screen.
  const send = (pointed: ComputerAction): Promise<void> => {
    if (!human || (!live && !frame)) return Promise.resolve()
    // A test device can turn at any moment; its touch is placed on the picture it was made on.
    const action = device && surface ? onPicture(pointed, surface) : pointed
    const generation = live ? current.generation : frame!.generation
    const capturedAt = live ? Date.now() : frame!.capturedAt
    return act(() =>
      sendComputerInput({
        generation,
        send: (at) => io.current.invoke(chat.computerId, 'computer.input', taskId, at, capturedAt, action),
        session: () =>
          io.current.invoke(chat.computerId, 'computer.session', taskId).then((next) => (follow(next) ? next : null)),
      }),
    )
  }
  // After a tap, a focused text field on the computer raises the phone keyboard of the matching kind. Apps often focus a
  // field a moment after the click, so a tap that found none looks once more; a newer tap takes over. A computer or app
  // that does not report focus leaves the keyboard as it was; the keyboard button still opens it.
  const focusTap = useRef(0)
  const followFocus = () => {
    const tap = ++focusTap.current
    const look = (again: boolean) =>
      setTimeout(
        () => {
          if (!writable() || tap !== focusTap.current) return
          void io.current
            .invoke(chat.computerId, 'computer.focus', taskId)
            .then((focus) => {
              if (tap !== focusTap.current || !writable()) return
              if (focus.editable) keyboard.current?.open(focus.kind)
              else if (again) look(false)
            })
            .catch(() => {})
        },
        again ? 150 : 300,
      )
    look(true)
  }
  // Typed keys wait for the one before: autocorrect sends backspaces then the replacement, which must land in order.
  const typed = useRef<Promise<void>>(Promise.resolve())
  // One surface handles every touch: tap clicks, a double tap double-clicks, a held touch right-clicks, a drag scrolls,
  // hold-then-drag drags, and two fingers pinch or move the zoomed picture. Watching, one finger moves a zoomed picture.
  const taps = useTapMarks()
  const latest = useRef({
    mark: taps.mark,
    human,
    surface,
    area,
    view,
    send,
    followFocus,
    nudge,
    touchScreen: current.touch,
  })
  latest.current = {
    mark: taps.mark,
    human,
    surface,
    area,
    view,
    send,
    followFocus,
    nudge,
    touchScreen: current.touch,
  }
  type Touch = {
    start: { x: number; y: number }
    mode: 'pending' | 'hold' | 'scroll' | 'drag' | 'pan' | 'pinch'
    at: number
    moved: { dx: number; dy: number }
    sent: { dx: number; dy: number; at: number }
    pinch?: { distance: number; center: { x: number; y: number }; zoom: number; pan: { x: number; y: number } }
    timer?: ReturnType<typeof setTimeout>
  }
  const touch = useRef<Touch | null>(null)
  const lastTap = useRef<{ at: number; x: number; y: number } | null>(null)
  const gestures = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        const start = { x: event.nativeEvent.locationX, y: event.nativeEvent.locationY }
        const next: Touch = {
          start,
          at: Date.now(),
          mode: 'pending',
          moved: { dx: 0, dy: 0 },
          sent: { dx: 0, dy: 0, at: 0 },
        }
        next.timer = setTimeout(() => {
          if (touch.current === next && next.mode === 'pending' && latest.current.human) {
            next.mode = 'hold'
            tap()
          }
        }, HOLD_MS)
        touch.current = next
      },
      onPanResponderMove: (event: GestureResponderEvent, gesture) => {
        const current = touch.current
        const { human, surface, area, view } = latest.current
        if (!current || !surface) return
        const fingers = event.nativeEvent.touches
        if (gesture.numberActiveTouches >= 2 && fingers.length >= 2) {
          const [a, b] = fingers as unknown as { pageX: number; pageY: number }[]
          const distance = Math.hypot(a!.pageX - b!.pageX, a!.pageY - b!.pageY)
          const center = { x: (a!.pageX + b!.pageX) / 2, y: (a!.pageY + b!.pageY) / 2 }
          if (current.mode !== 'pinch' || !current.pinch) {
            clearTimeout(current.timer)
            current.mode = 'pinch'
            current.pinch = { distance, center, zoom: view.zoom, pan: view.pan }
            return
          }
          const zoom = pinchZoom(current.pinch.zoom, current.pinch.distance, distance)
          const scale = zoom / current.pinch.zoom
          const pan = clampPan(area, surface, zoom, {
            x: current.pinch.pan.x * scale + center.x - current.pinch.center.x,
            y: current.pinch.pan.y * scale + center.y - current.pinch.center.y,
          })
          setView({ zoom, pan })
          return
        }
        if (current.mode === 'pinch') return
        if (current.mode === 'pending' || current.mode === 'hold') {
          if (Math.hypot(gesture.dx, gesture.dy) <= TAP_SLOP) return
          clearTimeout(current.timer)
          current.mode = current.mode === 'hold' ? 'drag' : human ? 'scroll' : 'pan'
          current.sent = { dx: gesture.dx, dy: gesture.dy, at: 0 }
        }
        if (current.mode === 'pan') {
          setView((previous) => ({
            ...previous,
            pan: clampPan(area, surface, previous.zoom, {
              x: previous.pan.x + gesture.dx - current.sent.dx,
              y: previous.pan.y + gesture.dy - current.sent.dy,
            }),
          }))
          current.sent = { dx: gesture.dx, dy: gesture.dy, at: 0 }
          return
        }
        current.moved = { dx: gesture.dx, dy: gesture.dy }
        if (current.mode === 'scroll' && Date.now() - current.sent.at >= SCROLL_EVERY_MS) flushScroll(current)
      },
      onPanResponderRelease: () => {
        const current = touch.current
        touch.current = null
        if (!current) return
        clearTimeout(current.timer)
        const { human, surface, area, view, send } = latest.current
        if (!human && current.mode === 'pending') return latest.current.nudge()
        if (!human || !surface || current.mode === 'pinch' || current.mode === 'pan') return
        const rect = screenRect(area, surface, view.zoom, clampPan(area, surface, view.zoom, view.pan))
        const from = screenPoint(current.start, rect, surface)
        if (!from) return
        if (current.mode === 'scroll') return flushScroll(current)
        if (current.mode !== 'drag') latest.current.mark(current.start.x, current.start.y)
        if (current.mode === 'drag') {
          const to = screenPoint(
            { x: current.start.x + current.moved.dx, y: current.start.y + current.moved.dy },
            rect,
            surface,
          )
          if (to) void send({ kind: 'drag', fromX: from.x, fromY: from.y, toX: to.x, toY: to.y })
          return
        }
        // A touch screen takes the press as long as it was held; a computer's equivalent is the right button.
        if (current.mode === 'hold') {
          const pressed = longPress(latest.current.touchScreen, Date.now() - current.at)
          return send({ kind: 'click', ...from, ...(pressed.longPressMs ? pressed : { button: 'right' as const }) })
        }
        const now = Date.now()
        const previous = lastTap.current
        const double =
          !!previous &&
          now - previous.at < DOUBLE_TAP_MS &&
          Math.hypot(previous.x - current.start.x, previous.y - current.start.y) < 24
        lastTap.current = double ? null : { at: now, ...current.start }
        void send({ kind: 'click', ...from, ...(double ? { clickCount: 2 } : {}) }).then(() =>
          latest.current.followFocus(),
        )
      },
      onPanResponderTerminate: () => {
        clearTimeout(touch.current?.timer)
        touch.current = null
      },
    }),
  ).current
  /** Sends the finger's movement since the last scroll, in remote pixels; dragging up moves the content up. */
  function flushScroll(current: Touch) {
    const { surface, area, view, send } = latest.current
    if (!surface) return
    const rect = screenRect(area, surface, view.zoom, clampPan(area, surface, view.zoom, view.pan))
    const at = screenPoint(current.start, rect, surface)
    const scale = surface.width / Math.max(1, rect.width)
    const dx = Math.round(-(current.moved.dx - current.sent.dx) * scale)
    const dy = Math.round(-(current.moved.dy - current.sent.dy) * scale)
    current.sent = { dx: current.moved.dx, dy: current.moved.dy, at: Date.now() }
    if (at && (dx || dy)) void send({ kind: 'scroll', x: at.x, y: at.y, dx, dy })
  }
  const title = screenTitle(current)
  // A computer says which of the person's hosts it is; a test device its system version.
  const detail = device ? title.detail : store.computers.find((computer) => computer.id === chat.computerId)?.name
  const takeControl = () =>
    void act(async () => {
      setAsked(false)
      try {
        await io.current.invoke(chat.computerId, 'computer.takeControl', taskId)
      } catch (reason) {
        if (!needsHandoff(reason instanceof Error ? reason.message : String(reason))) throw reason
        await io.current.invoke(chat.computerId, 'computer.requestHandoff', taskId)
        setAsked(true)
      }
    })
  // The computer's own command key: Command on a Mac, Control elsewhere. A remote runtime falls back to its host's.
  const shortcuts = device
    ? testDeviceShortcuts()
    : computerShortcuts(current.os ?? store.computers.find((pc) => pc.id === chat.computerId)?.os)
  const menuItems: ViewerMenuItem[] = [
    {
      key: 'keys',
      title: t('Keys and shortcuts'),
      icon: Command,
      disabled: !human,
      onPress: () => setKeysOpen(true),
    },
    {
      key: 'paste',
      title: t('Paste'),
      icon: ClipboardPaste,
      disabled: !human,
      onPress: () =>
        void act(async () => {
          const value = (await Clipboard.getStringAsync()).slice(0, 2000)
          if (!value) throw new Error(t('The clipboard is empty.'))
          void send({ kind: 'type', text: value })
        }),
    },
    ...(zoom > 1
      ? [{ key: 'fit', title: t('Fit screen'), icon: Minimize2, onPress: () => setView({ zoom: 1, pan: ORIGIN }) }]
      : []),
    ...(viewOnly
      ? []
      : [
          {
            key: 'stop',
            title: t(words.stop),
            icon: Power,
            destructive: true,
            onPress: () =>
              void act(async () => {
                await io.current.invoke(chat.computerId, 'computer.revoke', taskId)
                onStopped()
              }),
          },
        ]),
  ]
  // Clamped as drawn: the viewer shrinking under a zoomed screen, as the keyboard rises, would leave it off to a side.
  const rect = surface ? screenRect(area, surface, zoom, clampPan(area, surface, zoom, pan)) : null
  const failureText = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason))
  const actionProblem = failure ? screenViewerProblem(failure, { device }) : null
  // Device keys need the screen and this phone's control; a free screen is the phone's at the first press.
  const keysReady = human && !!surface && online
  return (
    <View style={{ flex: 1 }}>
      {/* One toolbar row, so the screen keeps the height. Every control sits on the window's own surface, never over
          the picture, so it reads on any screen in either theme. */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.xs,
          paddingHorizontal: space.s,
          paddingVertical: space.xs,
        }}
      >
        <ControlPill icon={X} label={t(words.close)} size={TOOLBAR_PILL} onPress={onClose} />
        <View style={{ flex: 1, minWidth: 0, paddingHorizontal: space.xs }}>
          <T accessibilityRole="header" numberOfLines={1}>
            {title.name}
            {detail ? (
              <T tone="text2" size={font.caption}>
                {`  ${detail}`}
              </T>
            ) : null}
          </T>
        </View>
        {human ? (
          <ControlPill
            icon={KeyboardIcon}
            label={typing ? t('Hide keyboard') : t('Show keyboard')}
            selected={typing}
            disabled={!surface}
            size={TOOLBAR_PILL}
            onPress={() => (typing ? keyboard.current?.close() : keyboard.current?.open())}
          />
        ) : null}
        {/* Whoever holds the phone can always stop the agent on a real computer, apart from taking over. */}
        {!viewOnly && !device && (holder === 'agent' || turn) ? (
          <ControlPill
            icon={Square}
            label={t('Stop the agent')}
            size={TOOLBAR_PILL}
            disabled={!online}
            onPress={() => void act(() => io.current.invoke(chat.computerId, 'computer.stop', taskId))}
          />
        ) : null}
        <ControlPill
          pillRef={menu.anchor}
          icon={Ellipsis}
          label={t(words.options)}
          size={TOOLBAR_PILL}
          onPress={menu.open}
        />
      </View>
      <ControlBar
        bar={bar}
        turn={turn}
        nudged={nudged}
        disabled={!online}
        t={t}
        onTake={takeControl}
        onRelease={() => void act(() => io.current.invoke(chat.computerId, 'computer.giveToAgent', taskId))}
      />
      {viewOnly ? (
        <ViewerBanner>
          <T tone="text2" size={font.control}>
            {VIEW_ONLY_COMPUTER_NOTICE[store.language]}
          </T>
        </ViewerBanner>
      ) : null}
      {!viewOnly && !allowed ? (
        <ViewerBanner>
          <PermissionNeeded computerId={chat.computerId} permission="computer" />
        </ViewerBanner>
      ) : null}
      {actionProblem ? (
        <ViewerBanner tone="bad" onDismiss={() => setFailure(null)} dismissLabel={t('Dismiss')}>
          {/* Retry belongs to the screen; an action is tried again by doing it again. */}
          <ScreenProblem
            problem={{ ...actionProblem, next: actionProblem.next === 'retry' ? null : actionProblem.next }}
            onNext={nextStep}
            t={t}
          />
          <RequestPermission computerId={chat.computerId} message={failureText(failure)} />
        </ViewerBanner>
      ) : screenState.problem ? (
        <ViewerBanner tone={screenState.state === 'problem' ? 'bad' : 'need'}>
          <ScreenProblem problem={screenState.problem} onNext={nextStep} t={t} />
          {screenFailure ? (
            <RequestPermission computerId={chat.computerId} message={failureText(screenFailure)} />
          ) : null}
        </ViewerBanner>
      ) : null}
      {!viewOnly && current.handoffRequest ? (
        <ViewerBanner tone="need">
          <T>{t('Another device is asking for control')}</T>
          <View style={{ flexDirection: 'row', gap: space.s, justifyContent: 'flex-end' }}>
            <Button
              kind="ghost"
              title={t('Decline')}
              onPress={() => void act(() => io.current.invoke(chat.computerId, 'computer.declineHandoff', taskId))}
            />
            <Button
              title={t('Allow control')}
              onPress={() => void act(() => io.current.invoke(chat.computerId, 'computer.approveHandoff', taskId))}
            />
          </View>
        </ViewerBanner>
      ) : null}
      {!viewOnly && showsLocalInputLimit(current) ? (
        <ViewerBanner>
          <T tone="text2" size={font.control}>
            {t(LOCAL_INPUT_LIMIT)}
          </T>
        </ViewerBanner>
      ) : null}
      <View
        {...gestures.panHandlers}
        accessible
        accessibilityRole="button"
        accessibilityLabel={t(words.screen)}
        accessibilityHint={
          human
            ? t('Tap to click, hold to right-click, drag to scroll, hold then drag to move, pinch to zoom')
            : undefined
        }
        accessibilityActions={human && surface ? [{ name: 'activate' }] : []}
        onAccessibilityAction={() =>
          surface && send({ kind: 'click', x: Math.floor(surface.width / 2), y: Math.floor(surface.height / 2) })
        }
        style={{ flex: 1, overflow: 'hidden', backgroundColor: theme.surface }}
        onLayout={(event) => setArea(event.nativeEvent.layout)}
      >
        {surface && rect && rect.width > 0 ? (
          <View pointerEvents="none" style={{ position: 'absolute', ...rect }}>
            {live && video.streamURL && webrtc() ? (
              (() => {
                const { RTCView } = webrtc()!
                return (
                  <RTCView
                    streamURL={video.streamURL}
                    objectFit="contain"
                    onDimensionsChange={({ nativeEvent: { width, height } }) => {
                      if (width > 0 && height > 0) setVideoSize({ width, height })
                    }}
                    style={{ width: '100%', height: '100%' }}
                  />
                )
              })()
            ) : frame ? (
              <SmoothImage
                uri={frame.uri}
                fit="contain"
                live
                style={{ width: '100%', height: '100%', opacity: screenState.problem ? 0.5 : 1 }}
              />
            ) : null}
            {holder === 'agent' && online ? <AgentOutline /> : null}
            <AgentPointerLayer pointer={agentPointer} size={rect} />
          </View>
        ) : (
          <View
            pointerEvents="none"
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.m, padding: space.xl }}
          >
            <ScreenIcon size={32} color={theme.text2} strokeWidth={1.5} />
          </View>
        )}
        {taps.marks}
      </View>
      {device && !viewOnly ? (
        // The device's own buttons: a mirrored iPhone has no edge to swipe from and no Home button to press.
        <View
          accessibilityRole="toolbar"
          accessibilityLabel={t('Device buttons')}
          style={{
            flexDirection: 'row',
            justifyContent: 'center',
            gap: space.m,
            paddingHorizontal: space.s,
            paddingVertical: space.xs,
          }}
        >
          {current.touch ? (
            <ControlPill
              icon={RotateCw}
              label={t('Rotate')}
              disabled={!keysReady}
              size={TOOLBAR_PILL}
              onPress={() =>
                surface &&
                void act(() =>
                  io.current.invoke(
                    chat.computerId,
                    'computer.rotate',
                    taskId,
                    current.generation,
                    turnedOrientation(surface),
                  ),
                )
              }
            />
          ) : null}
          {TEST_DEVICE_NAVIGATION.map((entry) => (
            <ControlPill
              key={entry.id}
              icon={DEVICE_KEY_ICONS[entry.id as keyof typeof DEVICE_KEY_ICONS]}
              label={t(entry.label)}
              disabled={!keysReady}
              size={TOOLBAR_PILL}
              onPress={() => void (typed.current = typed.current.then(() => send(entry.action)))}
            />
          ))}
        </View>
      ) : null}
      {human ? (
        <RemoteKeyboard
          handle={keyboard}
          label={t(words.type)}
          onFocusChange={setTyping}
          onKeys={(keys) => {
            for (const key of keys)
              typed.current = typed.current.then(() =>
                send(key.kind === 'text' ? { kind: 'type', text: key.text } : { kind: 'key', key: key.key }),
              )
          }}
        />
      ) : null}
      <ViewerMenu at={menu.at} onClose={menu.close} items={menuItems} label={t('Close menu')} />
      {/* Keys a phone keyboard lacks, and everyday shortcuts; the sheet stays open for several presses in a row. */}
      <Sheet open={keysOpen && human} onClose={() => setKeysOpen(false)} title={t('Keys and shortcuts')}>
        {(
          [
            ['Keys', shortcuts.keys],
            [device ? 'Device' : 'Shortcuts', shortcuts.shortcuts],
          ] as const
        ).map(([heading, entries]) => (
          <View key={heading} style={{ paddingHorizontal: space.l, paddingBottom: space.m, gap: space.s }}>
            <T tone="text2" size={font.caption} weight="600">
              {t(heading)}
            </T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
              {entries.map((entry) => (
                <Button
                  key={entry.id}
                  kind="secondary"
                  title={t(entry.label)}
                  onPress={() => void (typed.current = typed.current.then(() => send(entry.action)))}
                />
              ))}
            </View>
          </View>
        ))}
      </Sheet>
    </View>
  )
}

/** The screen this surface is for, if the thread has it. */
async function readScreen(
  invoke: ReturnType<typeof useStore>['invoke'],
  chat: Chat,
  device: boolean,
): Promise<ComputerSessionSummary | null> {
  const screens = await readThreadScreens((method, screen) => invoke(chat.computerId, method, screen), chat.taskId!)
  return device ? screens.device : screens.computer
}

/**
 * The thread's computer, or with `device` its own test device; each opens its own screen and never the other's. Only
 * the computer can be shared from here: an agent opens a test device itself.
 */
export function ComputerActivity({
  chat,
  open,
  onClose,
  device = false,
  onAsk,
}: {
  chat: Chat
  open: boolean
  onClose(): void
  device?: boolean
  /** Puts a request for a test device in the message box, for the person to send. */
  onAsk?: (text: string) => void
}) {
  // Always mounted under an open thread, so it draws from what it shows only; a tap reads the store as it is then.
  const store = useStoreFields((s) => ({
    language: s.language,
    computers: s.computers,
    online: s.isOnline(chat.computerId),
  }))
  const latest = useLatestStore()
  const t = (key: string) => translate(store.language, key)
  const [session, setSession] = useState<ComputerSessionSummary | null>(null)
  const [runtime, setRuntime] = useState<ReturnType<import('@ramu/shared/api').RamuMethods['computer.status']> | null>(
    null,
  )
  const [apps, setApps] = useState<string[]>([])
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, refresh] = useState(0)
  const online = store.online
  const viewOnly = store.computers.find((computer) => computer.id === chat.computerId)?.access === 'viewer'
  useEffect(() => {
    if (!open || !chat.taskId || !online) return
    // A view-only device only follows, and the agent opens and closes a test device itself, so both keep reading.
    if (viewOnly || device) {
      let active = true
      const read = () =>
        readScreen(latest().invoke, chat, device).then(
          (session) => {
            if (!active) return
            setSession(session)
            setStatus('')
          },
          (reason) => {
            if (active) {
              // One failed read must not close the viewer and hand back the person's control.
              if (viewOnly) setSession(null)
              setStatus(reason instanceof Error ? reason.message : String(reason))
            }
          },
        )
      void read()
      const stop = repeat(read, 2000)
      return () => {
        active = false
        stop()
      }
    }
    let active = true
    setStatus('')
    void Promise.all([latest().invoke(chat.computerId, 'computer.status'), readScreen(latest().invoke, chat, device)])
      .then(([runtime, session]) => {
        if (!active) return
        setRuntime(runtime)
        setSession(session)
      })
      .catch((reason) => {
        if (active) setStatus(reason instanceof Error ? reason.message : String(reason))
      })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `chat` changes with every event; its ids name the screen
  }, [open, chat.computerId, chat.taskId, device, online, viewOnly, revision])
  useEffect(() => {
    if (!open || !online || viewOnly || device) return
    let active = true
    setApps([])
    void latest()
      .invoke(chat.computerId, 'computer.apps')
      .then(
        (apps) => {
          if (active) setApps(apps)
        },
        () => {},
      )
    return () => {
      active = false
    }
  }, [open, chat.computerId, online, viewOnly, device, revision, latest])
  if (!chat.taskId) return null
  const words = screenWords(device ? testDeviceScreen(chat.taskId) : 'local')
  const host = store.computers.find((computer) => computer.id === chat.computerId)?.name ?? chat.computerId
  const grant = async (app?: string) => {
    if (busy || latest().computers.find((host) => host.id === chat.computerId)?.access === 'viewer') return
    setBusy(true)
    setStatus('')
    try {
      if (latest().computers.find((host) => host.id === chat.computerId)?.access === 'viewer') return
      const granted = await latest().invoke(chat.computerId, 'computer.grant', chat.taskId!, {
        observe: true,
        input: true,
        ...(app ? { app } : {}),
      })
      setSession(granted)
    } catch (reason) {
      setStatus(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }
  return (
    // One full-screen surface for every state, turning with the phone so a wide screen can use landscape.
    <ViewerScreen open={open} onClose={onClose} landscape>
      {open && session ? (
        <ComputerViewer
          key={`${session.runtime.id}:${session.target.id}`}
          chat={chat}
          session={session}
          onClose={onClose}
          onStopped={() => {
            setSession(null)
            refresh((value) => value + 1)
          }}
        />
      ) : (
        <View style={{ flex: 1 }}>
          <ViewerHeader title={t(words.name)} subtitle={host} closeLabel={t(words.close)} onClose={onClose} />
          <ScrollView contentContainerStyle={{ padding: space.l, gap: space.m }}>
            {!viewOnly && !device && (
              <T>
                {t('Choose what this thread can view and control. You can take over or stop computer use at any time.')}
              </T>
            )}
            {viewOnly ? (
              <T tone="text2">{VIEW_ONLY_COMPUTER_NOTICE[store.language]}</T>
            ) : !online ? (
              <T tone="text2">
                {device ? t('Reconnect to see this test device.') : t('Reconnect to use this computer.')}
              </T>
            ) : device ? (
              <>
                <T tone="text2">{t('This thread has no test device now. Its agent opens one when it needs it.')}</T>
                {onAsk ? (
                  <Button
                    title={t('Ask the agent to open one')}
                    onPress={() => {
                      onClose()
                      onAsk(t('Open a test device and show me the app on it.'))
                    }}
                  />
                ) : null}
              </>
            ) : (
              <>
                <Button
                  title={t('Use main display')}
                  disabled={busy || !runtime || !runtime.runtime.available}
                  onPress={() => void grant()}
                />
                {apps.length ? <T weight="600">{t('Or limit access to one app')}</T> : null}
                {apps.map((app) => (
                  <Button key={app} kind="secondary" title={app} disabled={busy} onPress={() => void grant(app)} />
                ))}
                {runtime && !runtime.runtime.available ? (
                  <T tone="text2">
                    {runtime.runtime.detail ??
                      t('Allow Screen Recording and Accessibility on this computer, then check again.')}
                  </T>
                ) : null}
              </>
            )}
            {status ? <T tone="bad">{t(screenViewerProblem(status, { device }).text)}</T> : null}
            <Button
              kind="ghost"
              title={t('Check again')}
              disabled={!online || busy}
              onPress={() => refresh((value) => value + 1)}
            />
          </ScrollView>
        </View>
      )}
    </ViewerScreen>
  )
}
