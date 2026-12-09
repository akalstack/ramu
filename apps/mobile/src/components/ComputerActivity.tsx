import { VIEW_ONLY_COMPUTER_NOTICE } from '../runtime/viewerAccess'
import { PermissionNeeded, RequestPermission } from './DevicePermissions'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Image, PanResponder, ScrollView, View, type GestureResponderEvent } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import {
  ClipboardPaste,
  Ellipsis,
  Keyboard as KeyboardIcon,
  Minimize2,
  Monitor as MonitorIcon,
  Smartphone,
  Power,
  Command,
} from '../icons'
import { clampPan, pinchZoom, screenPoint, screenRect } from '../runtime/computerGestures'
import { translate } from '@ramu/shared/i18n'
import { COMPUTER_FRAME_STALE_MS, type ComputerAction } from '@ramu/shared/computerBridge'
import type { ComputerSessionSummary } from '@ramu/shared/api'
import {
  computerControllerLabel,
  computerShortcuts,
  needsHandoff,
  sendComputerInput,
} from '@ramu/shared/computerControl'
import type { Chat } from '../runtime/types'
import { useStore } from '../runtime/store'
import { font, space, useTheme } from '../theme'
import { Button, Sheet, T, tap } from './ui'
import {
  ControlPill,
  ControlStrip,
  RemoteKeyboard,
  type RemoteKeyboardHandle,
  ViewerBanner,
  ViewerHeader,
  ViewerMenu,
  ViewerScreen,
  useViewerMenu,
  type ViewerMenuItem,
} from './ViewerChrome'
import { useComputerVideo, webrtc } from './useComputerVideo'
import {
  blockedInputNotice,
  isTestDevice,
  readThreadScreens,
  testDeviceScreen,
  LOCAL_INPUT_LIMIT,
  screenWords,
  showsLocalInputLimit,
  streamsVideo,
} from '@ramu/shared/computerStatus'

type Frame = { uri: string; width: number; height: number; capturedAt: number; generation: number }

const label = computerControllerLabel
const ORIGIN = { x: 0, y: 0 }
/** Two taps this close in time and place double-click. */
const DOUBLE_TAP_MS = 350
const BLOCKED_NOTICE_MS = 5000
/** Scrolling sends at most this often while the finger moves, so a drag feels live without flooding the host. */
const SCROLL_EVERY_MS = 90
/** A touch that moves less than this many points is a tap, not a gesture. */
const TAP_SLOP = 10
/** A touch held this long right-clicks. */
const HOLD_MS = 500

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
  const t = (text: string) => translate(store.language, text)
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
  const [active, setActive] = useState(AppState.currentState === 'active')
  const [frame, setFrame] = useState<Frame | null>(null)
  const [now, setNow] = useState(Date.now())
  const [error, setError] = useState('')
  // Why the screen cannot be shown, which the next read clears. An action's error (Take control, a key) stays until it
  // is closed or the next action: the screen read every 600 ms cleared it before it could be read.
  const [screenError, setScreenError] = useState('')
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
  // first one, so there is no Take control step.
  const free = !viewOnly && current.controller.kind === 'none' && store.mayUse(chat.computerId, 'computer')
  const human = inControl || free
  // A tap on a screen that isn't the person's to use says why and offers Take over, instead of doing nothing.
  const [blocked, setBlocked] = useState(false)
  const blockedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const showBlocked = () => {
    setBlocked(true)
    clearTimeout(blockedTimer.current)
    blockedTimer.current = setTimeout(() => setBlocked(false), BLOCKED_NOTICE_MS)
  }
  useEffect(() => () => clearTimeout(blockedTimer.current), [])
  const blockedNotice = blocked && !human ? blockedInputNotice(current, viewOnly) : null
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
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        // The host holds the request until the screen changes, so an idle screen sends no image over the network.
        const next = await io.current.invoke(chat.computerId, 'computer.frame', taskId, ...(hash ? [hash] : []))
        hash = next.hash
        shown = next.generation
        const summary = await io.current.invoke(chat.computerId, 'computer.session', taskId)
        if (!mounted || !follow(summary)) return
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
        setScreenError('')
      } catch (reason) {
        // A screen that was let go fails to capture, so ask whether it is gone before calling it an error.
        const summary = await io.current.invoke(chat.computerId, 'computer.session', taskId).catch(() => undefined)
        // A capture cut short by control changing hands, or a host out of reach for a moment, ends with the next frame.
        const passing =
          (!!summary && shown !== undefined && summary.generation !== shown) || !io.current.isOnline(chat.computerId)
        // The same failure under the new owner is a real one.
        if (summary) shown = summary.generation
        if (mounted && (summary === undefined || follow(summary)) && !passing)
          setScreenError(reason instanceof Error ? reason.message : String(reason))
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
  }, [active, live, chat.computerId, taskId, writable, follow])
  // With video there is no frame to carry the control generation, so read the session once a second.
  useEffect(() => {
    if (!live || !active) return
    let mounted = true
    const read = () =>
      void io.current.invoke(chat.computerId, 'computer.session', taskId).then(
        (next) => void (mounted && follow(next)),
        () => {},
      )
    read()
    const timer = setInterval(read, 1000)
    return () => {
      mounted = false
      clearInterval(timer)
    }
  }, [live, active, chat.computerId, taskId, follow])
  const stale = !live && !!frame && now - frame.capturedAt > COMPUTER_FRAME_STALE_MS
  const surface = live && video.streamURL && webrtc() ? video : frame
  const act = async (work: () => Promise<unknown>) => {
    if (!writable()) return
    try {
      await work()
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
  }
  // Control changing hands under a touch is no error to show: the control line says who has the screen.
  const send = (action: ComputerAction): Promise<void> => {
    if (!human || (!live && !frame)) return Promise.resolve()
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
  const latest = useRef({ human, surface, area, view, send, followFocus, showBlocked })
  latest.current = { human, surface, area, view, send, followFocus, showBlocked }
  type Touch = {
    start: { x: number; y: number }
    mode: 'pending' | 'hold' | 'scroll' | 'drag' | 'pan' | 'pinch'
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
        const next: Touch = { start, mode: 'pending', moved: { dx: 0, dy: 0 }, sent: { dx: 0, dy: 0, at: 0 } }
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
        if (!human && current.mode === 'pending') return latest.current.showBlocked()
        if (!human || !surface || current.mode === 'pinch' || current.mode === 'pan') return
        const rect = screenRect(area, surface, view.zoom, view.pan)
        const from = screenPoint(current.start, rect, surface)
        if (!from) return
        if (current.mode === 'scroll') return flushScroll(current)
        if (current.mode === 'drag') {
          const to = screenPoint(
            { x: current.start.x + current.moved.dx, y: current.start.y + current.moved.dy },
            rect,
            surface,
          )
          if (to) void send({ kind: 'drag', fromX: from.x, fromY: from.y, toX: to.x, toY: to.y })
          return
        }
        if (current.mode === 'hold') return send({ kind: 'click', ...from, button: 'right' })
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
    const rect = screenRect(area, surface, view.zoom, view.pan)
    const at = screenPoint(current.start, rect, surface)
    const scale = surface.width / Math.max(1, rect.width)
    const dx = Math.round(-(current.moved.dx - current.sent.dx) * scale)
    const dy = Math.round(-(current.moved.dy - current.sent.dy) * scale)
    current.sent = { dx: current.moved.dx, dy: current.moved.dy, at: Date.now() }
    if (at && (dx || dy)) void send({ kind: 'scroll', x: at.x, y: at.y, dx, dy })
  }
  // The banner explains an error; the header and the empty screen only say the screen is not there.
  const status = live
    ? t('Live video')
    : screenError
      ? t('Not available')
      : !frame
        ? t('Connecting…')
        : stale
          ? t('Last frame')
          : t('Live')
  const hostName = store.computers.find((computer) => computer.id === chat.computerId)?.name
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
  const shortcuts = computerShortcuts(current.os ?? store.computers.find((pc) => pc.id === chat.computerId)?.os)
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
  const rect = surface ? screenRect(area, surface, zoom, pan) : null
  return (
    <View style={{ flex: 1 }}>
      <ViewerHeader
        title={current.target.name}
        subtitle={`${hostName ? `${hostName} · ` : ''}${status}`}
        closeLabel={t(words.close)}
        onClose={onClose}
        right={
          <ControlPill pillRef={menu.anchor} icon={Ellipsis} label={t(words.options)} size={44} onPress={menu.open} />
        }
      />
      <ControlStrip
        text={
          viewOnly ? t('View only') : asked ? t('Waiting for the device in control to allow it.') : t(label(current))
        }
        tone={human ? 'accent' : current.interruption === 'local-input' || current.paused ? 'need' : 'text2'}
        action={
          viewOnly
            ? undefined
            : free
              ? undefined
              : inControl
                ? {
                    title: t('Let the agent continue'),
                    onPress: () => void act(() => io.current.invoke(chat.computerId, 'computer.giveToAgent', taskId)),
                  }
                : store.mayUse(chat.computerId, 'computer')
                  ? { title: t('Take over'), disabled: asked, onPress: takeControl }
                  : undefined
        }
      />
      {viewOnly ? (
        <ViewerBanner>
          <T tone="text2" size={font.control}>
            {VIEW_ONLY_COMPUTER_NOTICE[store.language]}
          </T>
        </ViewerBanner>
      ) : null}
      {!viewOnly && !store.mayUse(chat.computerId, 'computer') ? (
        <ViewerBanner>
          <PermissionNeeded computerId={chat.computerId} permission="computer" />
        </ViewerBanner>
      ) : null}
      {error ? (
        <ViewerBanner tone="bad" onDismiss={() => setError('')} dismissLabel={t('Dismiss')}>
          <T size={font.control}>{t(error)}</T>
          <RequestPermission computerId={chat.computerId} message={error} />
        </ViewerBanner>
      ) : screenError ? (
        <ViewerBanner tone="bad">
          <T size={font.control}>{t(screenError)}</T>
          <RequestPermission computerId={chat.computerId} message={screenError} />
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
      {blockedNotice ? (
        <ViewerBanner onDismiss={() => setBlocked(false)} dismissLabel={t('Dismiss')}>
          <T size={font.control}>{t(blockedNotice)}</T>
          {store.mayUse(chat.computerId, 'computer') && !asked ? (
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
              <Button
                title={t('Take over')}
                onPress={() => {
                  setBlocked(false)
                  takeControl()
                }}
              />
            </View>
          ) : null}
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
                  <RTCView streamURL={video.streamURL} objectFit="contain" style={{ width: '100%', height: '100%' }} />
                )
              })()
            ) : frame ? (
              <Image
                source={{ uri: frame.uri }}
                resizeMode="contain"
                style={{ width: '100%', height: '100%', opacity: stale ? 0.5 : 1 }}
              />
            ) : null}
          </View>
        ) : (
          <View
            pointerEvents="none"
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.m, padding: space.xl }}
          >
            <ScreenIcon size={32} color={theme.text2} strokeWidth={1.5} />
            <T tone="text2" style={{ textAlign: 'center' }}>
              {status}
            </T>
          </View>
        )}
        {human ? (
          <View style={{ position: 'absolute', right: space.m, bottom: space.m }}>
            <ControlPill
              icon={KeyboardIcon}
              label={typing ? t('Hide keyboard') : t('Show keyboard')}
              selected={typing}
              size={48}
              onPress={() => (typing ? keyboard.current?.close() : keyboard.current?.open())}
            />
          </View>
        ) : null}
      </View>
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
            ['Shortcuts', shortcuts.shortcuts],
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
}: {
  chat: Chat
  open: boolean
  onClose(): void
  device?: boolean
}) {
  const store = useStore()
  const t = (key: string) => translate(store.language, key)
  const [session, setSession] = useState<ComputerSessionSummary | null>(null)
  const [runtime, setRuntime] = useState<ReturnType<import('@ramu/shared/api').RamuMethods['computer.status']> | null>(
    null,
  )
  const [apps, setApps] = useState<string[]>([])
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, refresh] = useState(0)
  const io = useRef(store)
  io.current = store
  const online = store.isOnline(chat.computerId)
  const viewOnly = store.computers.find((computer) => computer.id === chat.computerId)?.access === 'viewer'
  useEffect(() => {
    if (!open || !chat.taskId || !online) return
    // A view-only device only follows, and the agent opens and closes a test device itself, so both keep reading.
    if (viewOnly || device) {
      let active = true
      const read = () =>
        readScreen(io.current.invoke, chat, device).then(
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
      const timer = setInterval(() => void read(), 2000)
      return () => {
        active = false
        clearInterval(timer)
      }
    }
    let active = true
    setStatus('')
    void Promise.all([
      io.current.invoke(chat.computerId, 'computer.status'),
      readScreen(io.current.invoke, chat, device),
    ])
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
    void io.current.invoke(chat.computerId, 'computer.apps').then(
      (apps) => {
        if (active) setApps(apps)
      },
      () => {},
    )
    return () => {
      active = false
    }
  }, [open, chat.computerId, online, viewOnly, device, revision])
  if (!chat.taskId) return null
  const words = screenWords(device ? testDeviceScreen(chat.taskId) : 'local')
  const host = store.computers.find((computer) => computer.id === chat.computerId)?.name ?? chat.computerId
  const grant = async (app?: string) => {
    if (busy || io.current.computers.find((host) => host.id === chat.computerId)?.access === 'viewer') return
    setBusy(true)
    setStatus('')
    try {
      if (!runtime?.enabled) await store.invoke(chat.computerId, 'computer.setEnabled', true)
      if (io.current.computers.find((host) => host.id === chat.computerId)?.access === 'viewer') return
      const granted = await store.invoke(chat.computerId, 'computer.grant', chat.taskId!, {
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
                {t(
                  'Choose what this thread can view and control. You can take control or stop computer use at any time.',
                )}
              </T>
            )}
            {viewOnly ? (
              <T tone="text2">{VIEW_ONLY_COMPUTER_NOTICE[store.language]}</T>
            ) : !online ? (
              <T tone="text2">
                {device ? t('Reconnect to see this test device.') : t('Reconnect to use this computer.')}
              </T>
            ) : device ? (
              <T tone="text2">{t('This thread has no test device now. Its agent opens one when it needs it.')}</T>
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
            {status ? <T tone="bad">{t(status)}</T> : null}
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
