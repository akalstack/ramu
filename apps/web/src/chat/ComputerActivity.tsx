import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { isDeviceTool } from '@ramu/shared/chat/deviceTools'
import { useHostRuntime, useWorkspaceActions } from '../workspace/workspace'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  Ellipsis,
  House,
  Keyboard,
  Layers,
  Lock,
  Monitor,
  PictureInPicture2,
  RotateCw,
  Smartphone,
} from '@/icons'
import { floatLiveView } from '../liveView/liveViewStore'
import { OPEN_COMPUTER_EVENT, openComputer } from './openComputer'
import { takeWaitingScreen } from './openActionPlace'
import { openScreen, rememberDeviceName, showScreen, useScreenShowing, type ThreadScreen } from './screenTabs'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { useAppSettings } from '../settings/AppSettings'
import type { ComputerSessionSummary } from '@ramu/shared/api'
import { COMPUTER_FRAME_STALE_MS, MAX_COMPUTER_TEXT, type ComputerAction } from '@ramu/shared/computerBridge'
import {
  computerKeyAction,
  computerShortcuts,
  frameOffset,
  longPress,
  needsHandoff,
  turnedOrientation,
  sendComputerInput,
  testDeviceShortcuts,
  TEST_DEVICE_NAVIGATION,
  type ComputerOs,
} from '@ramu/shared/computerControl'
import { screenView, screenViewerProblem, type ScreenNextStep } from '@ramu/shared/screenViewerProblem'
import { t, useLanguage } from '../i18n'
import { errorText, isOfflineError } from '../lib/errors'
import { useHost, useHostConnection } from '../workspace/HostProvider'
import { ScreenProblem } from './ScreenProblem'
import { Button } from '@/components/desktop-button'
import { Dropdown, Menu } from '../Menu'
import { cn } from 'cn'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/dialog'
import { controllerLabel } from './computerLabels'
import { offersTakeOver } from '@ramu/shared/control/status'
import { useComputerVideo } from './useComputerVideo'
import { useScreenZoom, useTapMarks } from './screenZoom'
import { AgentPointerLayer, useAgentPointer } from './AgentPointer'
import { ComposerTraySection } from '../composer/ComposerTraySection'
import { PermissionNeeded } from '../settings/DevicePermissions'
import { refusedPermission } from '@ramu/shared/devicePermissions'
import {
  blockedInputNotice,
  readThreadScreens,
  isTestDevice,
  screenHolder,
  screenTakenByUse,
  LOCAL_INPUT_LIMIT,
  screenWords,
  showsLocalInputLimit,
  streamsVideo,
} from '@ramu/shared/computerStatus'

const VIEW_ONLY_COMPUTER_NOTICE =
  'This device can watch screens the host owner has shared with this thread. Control requires full access.'
const KEEP_AWAKE_NOTICE =
  'This Mac may sleep when idle and stop the agent. Turn on Keep working while I’m away in Settings → Running in background.'
const ASKED_NOTICE = 'Waiting for the device in control to allow it.'

type Invoke = ReturnType<typeof useHost>['invoke']

/** Takes control; when another device holds it, asks that device instead of taking it. Returns whether it asked. */
async function takeOrRequest(invoke: Invoke, taskId: string): Promise<'asked' | 'taken'> {
  try {
    await invoke('computer.takeControl', taskId)
    return 'taken'
  } catch (reason) {
    if (!needsHandoff(reason instanceof Error ? reason.message : String(reason))) throw reason
    await invoke('computer.requestHandoff', taskId)
    return 'asked'
  }
}

/** Shown to the devices that can answer: another device wants control and only the one in control can allow it. */
function HandoffNotice({
  taskId,
  session,
  run,
}: {
  taskId: string
  session: ComputerSessionSummary
  run: (work: () => Promise<unknown>) => Promise<unknown>
}) {
  const { invoke } = useHost()
  if (!session.handoffRequest) return null
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 text-caption">
      <span>{t('Another device is asking for control')}</span>
      <Button size="sm" onClick={() => void run(() => invoke('computer.approveHandoff', taskId))}>
        {t('Allow control')}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => void run(() => invoke('computer.declineHandoff', taskId))}>
        {t('Decline')}
      </Button>
    </div>
  )
}

type Frame = { data: string; mimeType: string; width: number; height: number; capturedAt: number; generation: number }

/** The viewer's own system, so Command and Control shortcuts translate for the computer being controlled. */
const VIEWER_OS: ComputerOs = /Mac|iPhone|iPad/.test(navigator.platform)
  ? 'macos'
  : /Win/.test(navigator.platform)
    ? 'windows'
    : 'linux'
/** A press that moves farther than this many pixels before release drags instead of clicking. */
const DRAG_SLOP = 6
/** Wheel scrolling is sent at most this often, with the movement in between added up. */
const SCROLL_EVERY_MS = 80
const BLOCKED_NOTICE_MS = 5000

/**
 * The screen, sized to its tab. While you control it, click the screen to use your own mouse and keyboard on it, as in
 * a remote desktop: clicks, double-clicks, right-clicks, drags, the scroll wheel, typing and shortcuts. It is drawn only
 * while its tab shows, so polling stops when the tab is hidden or closed.
 */
function Viewer({
  taskId,
  session,
  keepAwake,
  reload,
}: {
  taskId: string
  session: ComputerSessionSummary
  keepAwake: boolean
  reload: () => Promise<void>
}) {
  const { invoke } = useHost()
  const { offline } = useHostConnection()
  const { viewOnly, canWrite } = useHostWriteAccess()
  const { run: runWork, failure: actionFailure } = useComputerRun(reload)
  const [asked, setAsked] = useState(false)
  const run = async (work: () => Promise<unknown>) => {
    setAsked(false)
    await runWork(work)
  }
  // The last input that failed, until the next one goes through.
  const [sendFailure, setSendFailure] = useState<unknown>(null)
  const device = isTestDevice(session.runtime.id)
  // Leaving drops what is still queued, so no click or key reaches the computer after the viewer is gone.
  const open = useRef(true)
  useEffect(
    () => () => {
      open.current = false
    },
    [],
  )
  const [now, setNow] = useState(Date.now())
  // Why the screen cannot be read, which the next picture clears.
  const [frameFailure, setFrameFailure] = useState<unknown>(null)
  // Retry starts reading the screen again; its time is how long the first picture has been awaited.
  const [attempt, setAttempt] = useState({ count: 0, at: Date.now() })
  const [focused, setFocused] = useState(false)
  // The main display and an app's window both stream from this computer; an app falls back to snapshots when locked.
  const video = useComputerVideo(taskId, streamsVideo(session.runtime.id))
  const live = video.status === 'live'
  const [frame, setFrame] = useState<Frame | null>(null)
  // When this device last saw the host's picture move on, by its own clock: the host's clock may differ from it.
  const [freshAt, setFreshAt] = useState(0)
  const [liveSession, setLiveSession] = useState(session)
  const current = live ? liveSession : session
  // Control on another of the person's devices shows that device has it; Take control moves it here.
  const inControl = !viewOnly && current.controller.kind === 'human' && current.controlledHere !== false
  // Control follows use: a screen nobody drives takes this computer's clicks and keys, and the host makes it the
  // person's at the first one, so there is no Take control step.
  const free = !viewOnly && screenTakenByUse(current)
  const human = inControl || free
  const holder = screenHolder(current)
  // Keys go to the computer while the screen has focus and this device is in control, whichever of the two came first.
  const capturing = focused && human
  // A click on a screen that isn't the person's to use says why and offers Take over, instead of doing nothing.
  const [blocked, setBlocked] = useState(false)
  const blockedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const showBlocked = () => {
    setBlocked(true)
    clearTimeout(blockedTimer.current)
    blockedTimer.current = setTimeout(() => setBlocked(false), BLOCKED_NOTICE_MS)
  }
  useEffect(() => () => clearTimeout(blockedTimer.current), [])
  const blockedReason = human ? null : blockedInputNotice(current, viewOnly)
  const blockedNotice = blocked ? blockedReason : null
  // With video there is no image to carry the control generation, so read it from the session once a second.
  useEffect(() => {
    if (!live) return
    let active = true
    const read = () =>
      void invoke('computer.session', taskId).then(
        (next) => active && next && setLiveSession(next),
        () => {},
      )
    read()
    const timer = setInterval(read, 1000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [invoke, taskId, live, canWrite])
  // Leaving the screen (closing its tab or showing another) hands control back to the thread's agent, so nobody has to
  // resume it later; without an agent the person's control pauses instead. The session itself stays. Only leaving: the
  // host's connection state changing under an open viewer must not.
  const closing = useRef({ invoke, taskId, canWrite })
  closing.current = { invoke, taskId, canWrite }
  useEffect(
    () => () => {
      const { invoke: send, taskId: thread, canWrite: allowed } = closing.current
      if (allowed())
        void send('computer.giveToAgent', thread)
          .catch(() => send('computer.disconnect', thread))
          .catch(() => {})
    },
    [],
  )
  useEffect(() => {
    if (live) return
    let active = true
    let hash: string | undefined
    let shown: number | undefined
    let capturedAt: number | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    // One request at a time: the host holds each until the screen changes, so overlapping ones would only pile up while
    // a first picture is slow, and an older answer could land after a newer one.
    const tick = async () => {
      let failed = false
      try {
        const next = await invoke('computer.frame', taskId, ...(hash ? [hash] : []))
        hash = next.hash
        shown = next.generation
        if (!active) return
        if (next.capturedAt !== capturedAt) {
          capturedAt = next.capturedAt
          setFreshAt(Date.now())
        }
        setFrame((previous) =>
          next.unchanged ? previous && { ...previous, capturedAt: next.capturedAt, generation: next.generation } : next,
        )
        setFrameFailure(null)
      } catch (reason) {
        failed = true
        // A host out of reach says so from its connection state; the next picture follows its return.
        if (isOfflineError(reason) || !active) return
        const summary = await invoke('computer.session', taskId).catch(() => null)
        // A capture cut short by control changing hands ends with the next frame; the same failure under the new owner
        // is a real one.
        const changed = !!summary && shown !== undefined && summary.generation !== shown
        if (summary) shown = summary.generation
        if (active && !changed) setFrameFailure(reason)
      } finally {
        if (active) timer = setTimeout(() => void tick(), failed ? 1500 : 100)
      }
    }
    void tick()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [invoke, taskId, live, canWrite, attempt])
  // The clock that says a picture stopped updating, or a first picture is slow, keeps running while requests wait.
  useEffect(() => {
    if (live) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [live])
  const stale = !live && !!frame && now - freshAt > COMPUTER_FRAME_STALE_MS
  const view = screenView({
    online: !offline,
    error: live ? null : frameFailure,
    video: live,
    hasFrame: !!frame,
    stale,
    waitedMs: now - attempt.at,
    device,
  })
  const retry = () => {
    setFrameFailure(null)
    setAttempt((previous) => ({ count: previous.count + 1, at: Date.now() }))
  }
  const nextStep = useScreenStep(device, retry, reload)
  // The video's own size, which changes when a test device turns; clicks are placed in it.
  const [videoSize, setVideoSize] = useState<{ width: number; height: number } | null>(null)
  const measureVideo = (event: { currentTarget: HTMLVideoElement }) => {
    const { videoWidth: width, videoHeight: height } = event.currentTarget
    if (width > 0 && height > 0) setVideoSize({ width, height })
  }
  const surface = live && video.width ? (videoSize ?? { width: video.width, height: video.height }) : frame
  // Input goes out one action at a time, so a typed word or a shortcut never arrives out of order.
  const queue = useRef<Promise<void>>(Promise.resolve())
  // Text typed while earlier input is still on its way joins one action, so a password does not cost a round trip per
  // character. Anything else closes the run, which keeps keys in the order they were pressed.
  const typing = useRef<{ text: string } | null>(null)
  const send = (action: ComputerAction) => {
    if (!canWrite() || !human) return
    if (!live && !frame) return
    const generation = live ? liveSession.generation : frame!.generation
    const capturedAt = live ? Date.now() : frame!.capturedAt
    if (
      action.kind === 'type' &&
      typing.current &&
      typing.current.text.length + action.text.length <= MAX_COMPUTER_TEXT
    ) {
      typing.current.text += action.text
      return
    }
    // Straight to the host: input reloads nothing, so the next action is not held behind a refresh of the whole state.
    // Control changing hands under a click is no error to show: the control line says who has the screen.
    const deliver = async (next: ComputerAction) => {
      if (!open.current || !canWrite()) return
      try {
        await sendComputerInput({
          generation,
          send: (at) => invoke('computer.input', taskId, at, capturedAt, next),
          session: async () => {
            const now = await invoke('computer.session', taskId)
            if (now && open.current) setLiveSession(now)
            return now
          },
        })
        setSendFailure(null)
      } catch (reason) {
        setSendFailure(reason)
      }
    }
    if (action.kind === 'type') {
      const pending = { text: action.text }
      typing.current = pending
      queue.current = queue.current.then(() => {
        if (typing.current === pending) typing.current = null
        return deliver({ kind: 'type', text: pending.text })
      })
      return
    }
    typing.current = null
    queue.current = queue.current.then(() => deliver(action))
  }
  // The pointer follows the person's as they move it. Only the latest point waits, so a fast hand never builds a backlog,
  // and moves share the queue, so a click never overtakes the move before it. A lost move is not worth an error.
  const moving = useRef<{ x: number; y: number } | null>(null)
  const follow = (at: { x: number; y: number }) => {
    if (!canWrite() || !human || (!live && !frame)) return
    const waiting = moving.current !== null
    moving.current = at
    if (waiting) return
    const generation = live ? liveSession.generation : frame!.generation
    queue.current = queue.current.then(async () => {
      const next = moving.current
      moving.current = null
      if (next && open.current)
        await invoke('computer.input', taskId, generation, Date.now(), { kind: 'move', ...next }).catch(() => {})
    })
  }
  const videoElement = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (videoElement.current) videoElement.current.srcObject = live ? video.stream : null
  }, [live, video.stream])
  const screen = useRef<HTMLDivElement>(null)
  // The picture as drawn, zoomed or not: points are read from it, so a click lands where it is seen.
  const layer = useRef<HTMLDivElement>(null)
  const zoom = useScreenZoom(!human)
  const taps = useTapMarks()
  const agentPointer = useAgentPointer(session.screen)
  /** The computer pixel under the pointer; the picture is letterboxed inside the screen area. */
  const point = (event: { clientX: number; clientY: number }) => {
    const box = (layer.current ?? screen.current)?.getBoundingClientRect()
    if (!box || !surface) return null
    return frameOffset({ x: event.clientX - box.left, y: event.clientY - box.top }, box, surface)
  }
  const press = useRef<{ x: number; y: number; clientX: number; clientY: number; button: number; at: number } | null>(
    null,
  )
  const wheel = useRef({ dx: 0, dy: 0, at: { x: 0, y: 0 }, timer: 0 as ReturnType<typeof setTimeout> | 0 })
  const flushWheel = () => {
    const pending = wheel.current
    pending.timer = 0
    if (!surface || !screen.current) return
    const box = (layer.current ?? screen.current).getBoundingClientRect()
    const scale = surface.width / Math.max(1, Math.min(box.width, (box.height * surface.width) / surface.height))
    const dx = Math.round(pending.dx * scale)
    const dy = Math.round(pending.dy * scale)
    pending.dx = 0
    pending.dy = 0
    if (dx || dy) send({ kind: 'scroll', ...pending.at, dx, dy })
  }
  // The notice on the screen explains a problem; the line under the name only says where the picture stands.
  const status = t(view.label)
  const shortcuts = device ? testDeviceShortcuts() : computerShortcuts(current.os)
  const words = screenWords(session.runtime.id)
  const takeControl = () =>
    void run(async () => {
      if ((await takeOrRequest(invoke, taskId)) === 'asked') return setAsked(true)
      // With video the session is otherwise read once a second; read it now so the first click after this counts.
      const next = await invoke('computer.session', taskId)
      if (next) setLiveSession(next)
      screen.current?.focus()
    })
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-3">
      {/* Wraps in a narrow pane, so the controls stay reachable beside the thread. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-control font-medium">{session.target.name}</span>
          <span className="truncate text-caption text-muted-foreground">
            {session.runtime.name} · {status}
          </span>
        </div>
        <span role="status" className={human ? 'text-control text-foreground' : 'text-control text-muted-foreground'}>
          {viewOnly ? t('View only') : controllerLabel(current) && t(controllerLabel(current)!)}
        </span>
        <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
          {human && (
            <Menu
              standard
              label={t('Keys')}
              icon={<Keyboard />}
              align="end"
              items={[
                { key: 'keys-heading', heading: t('Keys') },
                ...shortcuts.keys.map((entry) => ({
                  key: entry.id,
                  label: t(entry.label),
                  onSelect: () => send(entry.action),
                })),
                { key: 'shortcuts-heading', heading: device ? t('Device') : t('Shortcuts') },
                ...shortcuts.shortcuts.map((entry) => ({
                  key: entry.id,
                  label: t(entry.label),
                  onSelect: () => send(entry.action),
                })),
              ]}
            />
          )}
          {!viewOnly &&
            (inControl ? (
              <Button size="sm" variant="ghost" onClick={() => void run(() => invoke('computer.giveToAgent', taskId))}>
                {t('Let the agent continue')}
              </Button>
            ) : (
              offersTakeOver(holder) && (
                <Button size="sm" onClick={takeControl}>
                  {t('Take over')}
                </Button>
              )
            ))}
          {!viewOnly && <StopMenu screen={taskId} words={words} run={run} />}
        </div>
      </div>
      {!viewOnly && <HandoffNotice taskId={taskId} session={current} run={run} />}
      {asked && <span className="text-caption text-muted-foreground">{t(ASKED_NOTICE)}</span>}
      <div
        ref={screen}
        tabIndex={human ? 0 : -1}
        role="application"
        aria-label={t(words.screen)}
        aria-description={human ? t(words.inputHint) : undefined}
        className={cn(
          'relative min-h-0 flex-1 overflow-hidden rounded-lg bg-black/80 outline-none select-none',
          human && 'cursor-default',
          capturing && 'ring-2 ring-primary',
        )}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPointerMove={(event) => {
          // Passing over a free screen is not using it: the pointer follows only once it is theirs.
          if (!inControl || press.current) return
          const at = point(event)
          if (at) follow(at)
        }}
        onContextMenu={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          if (!human) {
            if (event.button === 0) showBlocked()
            return
          }
          setBlocked(false)
          screen.current?.focus()
          const at = point(event)
          if (!at) return
          event.preventDefault()
          press.current = {
            ...at,
            clientX: event.clientX,
            clientY: event.clientY,
            button: event.button,
            at: event.timeStamp,
          }
        }}
        onPointerUp={(event) => {
          const start = press.current
          press.current = null
          if (!human || !start) return
          const end = point(event)
          const moved = Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > DRAG_SLOP
          if (moved && start.button === 0 && end) {
            send({ kind: 'drag', fromX: start.x, fromY: start.y, toX: end.x, toY: end.y })
            return
          }
          taps.mark(event, screen.current)
          const button = start.button === 2 ? 'right' : start.button === 1 ? 'middle' : 'left'
          // The second press of a double-click completes it; the first was already sent as a click.
          const clickCount = button === 'left' && event.detail >= 2 ? 2 : 1
          send({
            kind: 'click',
            x: start.x,
            y: start.y,
            ...(button === 'left' ? {} : { button }),
            ...(clickCount > 1 ? { clickCount } : {}),
            ...(button === 'left' ? longPress(current.touch, event.timeStamp - start.at) : {}),
          })
        }}
        onWheel={(event) => {
          if (!human) return
          const at = point(event)
          if (!at) return
          const pending = wheel.current
          pending.dx += event.deltaX
          pending.dy += event.deltaY
          pending.at = at
          if (!pending.timer) pending.timer = setTimeout(flushWheel, SCROLL_EVERY_MS)
        }}
        onKeyDown={(event) => {
          if (!human || !capturing) return
          // Paste types this computer's clipboard there instead of pasting the other computer's.
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v') return
          const action = computerKeyAction(event, { viewer: VIEWER_OS, target: current.os })
          if (!action) return
          event.preventDefault()
          event.stopPropagation()
          send(action)
        }}
        onPaste={(event) => {
          if (!human || !capturing) return
          const text = event.clipboardData.getData('text/plain').slice(0, 2000)
          event.preventDefault()
          if (text) send({ kind: 'type', text })
        }}
      >
        <div ref={zoom.attach} data-zoomed={zoom.zoomed || undefined} className="h-full w-full">
          <div ref={layer} className="relative h-full w-full" style={zoom.style}>
            {live ? (
              <video
                ref={videoElement}
                autoPlay
                muted
                playsInline
                aria-hidden
                onLoadedMetadata={measureVideo}
                onResize={measureVideo}
                className="pointer-events-none h-full w-full object-contain"
              />
            ) : frame ? (
              <img
                alt=""
                draggable={false}
                className={cn('pointer-events-none h-full w-full object-contain', view.problem && 'opacity-50')}
                src={`data:${frame.mimeType};base64,${frame.data}`}
              />
            ) : (
              <div className="flex h-full items-center justify-center p-6">
                {/* A card of its own, so the words read on the dark screen in either theme. */}
                <div
                  className="flex max-w-sm flex-col items-center gap-3 rounded-lg bg-popover px-5 py-4 text-center text-control text-popover-foreground shadow-sm ring-1 ring-border"
                  onPointerDown={(event) => event.stopPropagation()}
                >
                  {device ? (
                    <Smartphone aria-hidden className="size-6 text-muted-foreground" />
                  ) : (
                    <Monitor aria-hidden className="size-6 text-muted-foreground" />
                  )}
                  {view.problem ? (
                    <ScreenProblem layout="center" problem={view.problem} onNext={nextStep} />
                  ) : (
                    <span role="status">{status}</span>
                  )}
                </div>
              </div>
            )}
            <AgentPointerLayer pointer={agentPointer} picture={surface} />
          </div>
        </div>
        {taps.marks}
        {zoom.zoomed && (
          <div className="absolute right-3 bottom-3" onPointerDown={(event) => event.stopPropagation()}>
            <Button
              size="sm"
              variant="secondary"
              className="bg-popover text-popover-foreground shadow-sm ring-1 ring-border"
              onClick={zoom.reset}
            >
              {t('Fit screen')}
            </Button>
          </div>
        )}
        {(frame || live) && view.problem && (
          <div className="absolute inset-x-3 top-3 flex justify-center">
            <div
              className="max-w-md rounded-(--radius-s) bg-popover/95 px-3 py-2 text-popover-foreground shadow-sm ring-1 ring-border"
              onPointerDown={(event) => event.stopPropagation()}
            >
              <ScreenProblem problem={view.problem} onNext={nextStep} />
            </div>
          </div>
        )}
        {blockedNotice && (
          <div className="absolute inset-x-3 bottom-3 flex justify-center">
            <div
              role="status"
              className="flex max-w-md flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-(--radius-s) bg-popover/95 px-3 py-2 text-caption text-popover-foreground shadow-sm ring-1 ring-border"
              onPointerDown={(event) => event.stopPropagation()}
            >
              <span>{t(blockedNotice)}</span>
              {!asked && (
                <Button
                  size="sm"
                  onClick={() => {
                    setBlocked(false)
                    takeControl()
                  }}
                >
                  {t('Take over')}
                </Button>
              )}
            </div>
          </div>
        )}
        {human && !capturing && (frame || live) && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <span className="rounded-full bg-popover/90 px-3 py-1 text-caption text-popover-foreground ring-1 ring-border">
              {t('Click the screen to use your mouse and keyboard')}
            </span>
          </div>
        )}
      </div>
      {device && !viewOnly && (
        <DeviceKeys
          disabledReason={
            !surface ? t('The device’s screen is not showing yet.') : blockedReason ? t(blockedReason) : undefined
          }
          onKey={(action) => send(action)}
          onRotate={
            current.touch && surface
              ? () => void run(() => invoke('computer.rotate', taskId, current.generation, turnedOrientation(surface)))
              : undefined
          }
        />
      )}
      {viewOnly && (
        <p role="status" className="text-caption text-muted-foreground">
          {t(VIEW_ONLY_COMPUTER_NOTICE)}
        </p>
      )}
      {!viewOnly && showsLocalInputLimit(current) && (
        <span className="text-caption text-muted-foreground">{t(LOCAL_INPUT_LIMIT)}</span>
      )}
      {!keepAwake && <span className="text-caption text-muted-foreground">{t(KEEP_AWAKE_NOTICE)}</span>}
      <ComputerProblem failure={actionFailure ?? sendFailure} device={device} reload={reload} />
    </div>
  )
}

const DEVICE_KEY_ICONS = { back: ChevronLeft, home: House, appSwitcher: Layers, lock: Lock } as const

/**
 * The device's own Back, Home, app switcher and Lock, always in reach under its screen: a mirrored iPhone has no edge
 * to swipe from. Disabled, each still says why in its tooltip.
 */
function DeviceKeys({
  disabledReason,
  onKey,
  onRotate,
}: {
  disabledReason: string | undefined
  onKey(action: ComputerAction): void
  /** Absent on a host that cannot turn a device for the person. */
  onRotate?(): void
}) {
  return (
    <div
      role="toolbar"
      aria-label={t('Device buttons')}
      className="flex items-center justify-center gap-1 self-center rounded-lg bg-popover p-1 shadow-sm ring-1 ring-border"
    >
      {TEST_DEVICE_NAVIGATION.map((entry) => {
        const Icon = DEVICE_KEY_ICONS[entry.id as keyof typeof DEVICE_KEY_ICONS]
        return (
          <Button
            key={entry.id}
            variant="ghost"
            size="icon-sm"
            className="text-foreground"
            aria-label={t(entry.label)}
            title={disabledReason ?? t(entry.label)}
            disabled={!!disabledReason}
            onClick={() => onKey(entry.action)}
          >
            <Icon />
          </Button>
        )
      })}
      {onRotate && (
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-foreground"
          aria-label={t('Rotate')}
          title={disabledReason ?? t('Rotate')}
          disabled={!!disabledReason}
          onClick={onRotate}
        >
          <RotateCw />
        </Button>
      )}
    </div>
  )
}

/** Ending the agent's work, or this screen's access altogether: the screen's ⋯ menu, in its tray row and its tab. */
function StopMenu({
  screen,
  words,
  run,
}: {
  screen: string
  words: ReturnType<typeof screenWords>
  run: (work: () => Promise<unknown>) => Promise<unknown>
}) {
  const { invoke } = useHost()
  return (
    <Menu
      label={t(words.options)}
      icon={<Ellipsis />}
      align="end"
      items={[
        {
          key: 'stop-agent',
          label: t('Stop the agent'),
          title: t(words.stopAgentHelp),
          onSelect: () => void run(() => invoke('computer.stop', screen)),
        },
        {
          key: 'revoke',
          label: t(words.stop),
          title: t(words.stopHelp),
          danger: true,
          onSelect: () => void run(() => invoke('computer.revoke', screen)),
        },
      ]}
    />
  )
}

/**
 * A thread's computer or test device as a workspace tab: its live screen and controls while the tab shows. A tab whose
 * screen has ended, such as one restored after the session stopped, says so and shows the screen again once the thread
 * has one. Closing the tab ends nothing.
 */
export function ScreenView({ taskId, screen, visible }: { taskId: string; screen: ThreadScreen; visible: boolean }) {
  useLanguage()
  const { id: hostId, invoke } = useHost()
  const { viewOnly } = useHostWriteAccess()
  const { openView } = useWorkspaceActions()
  const state = useComputerActivity(taskId, visible)
  const session = screen === 'device' ? state.device : state.session
  const shown = visible && !!session
  useEffect(() => (shown ? showScreen(hostId, taskId, screen) : undefined), [shown, hostId, taskId, screen])
  if (!visible) return null
  if (!session)
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyMedia variant="icon">{screen === 'device' ? <Smartphone /> : <Monitor />}</EmptyMedia>
          <EmptyTitle>
            {!state.loaded
              ? t('Connecting…')
              : screen === 'device'
                ? t('This thread is not using a test device.')
                : t('This thread is not using the computer.')}
          </EmptyTitle>
        </EmptyHeader>
        {/* Agents start a test device themselves; the computer can be shared by hand. */}
        {state.loaded && screen === 'computer' && !viewOnly && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void openComputer(invoke as never, { openView }, taskId)}
          >
            {t('Share the computer')}
          </Button>
        )}
      </Empty>
    )
  return (
    <Viewer
      key={session.screen}
      taskId={session.screen}
      session={session}
      keepAwake={state.keepAwake}
      reload={state.reload}
    />
  )
}

/** A small, slowly refreshing picture of the shared screen; it stops while the screen's tab shows. */
function ScreenThumbnail({
  taskId,
  label,
  live,
  portrait,
  onOpen,
}: {
  taskId: string
  label: string
  live: boolean
  /** A phone's screen: a tall box, so the whole screen shows instead of a strip from its middle. */
  portrait?: boolean
  onOpen(): void
}) {
  const { invoke } = useHost()
  const [image, setImage] = useState<string | null>(null)
  useEffect(() => {
    if (!live) return
    let active = true
    let hash: string | undefined
    let timer: ReturnType<typeof setTimeout>
    const read = async () => {
      try {
        const next = await invoke('computer.frame', taskId, ...(hash ? [hash] : []))
        hash = next.hash
        if (active && !next.unchanged) setImage(`data:${next.mimeType};base64,${next.data}`)
      } catch {
        // A glance only: the viewer explains errors when opened.
      } finally {
        if (active) timer = setTimeout(() => void read(), 2500)
      }
    }
    void read()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [invoke, taskId, live])
  return (
    <Button
      variant="ghost"
      aria-label={label}
      onClick={onOpen}
      // A picture's small corner; this design's `rounded-md` is a pill.
      className={`${portrait ? 'h-20 w-[37px]' : 'h-16 w-28'} flex-none justify-center overflow-hidden rounded-(--radius-s) bg-muted p-0 ring-1 ring-border hover:ring-primary`}
    >
      {image ? (
        <img alt="" src={image} className="h-full w-full object-cover" />
      ) : portrait ? (
        <Smartphone className="size-5 text-muted-foreground" />
      ) : (
        <Monitor className="size-5 text-muted-foreground" />
      )}
    </Button>
  )
}

export type ComputerActivityState = {
  taskId: string | undefined
  /** The computer this thread was granted. */
  session: ComputerSessionSummary | null
  /** Its own test device, which it can use at the same time. */
  device: ComputerSessionSummary | null
  keepAwake: boolean
  /** The screens have been read once for this thread, so no screen means there is none. */
  loaded: boolean
  reload: () => Promise<void>
}

/** How often an open thread asks for its computer session while one is on, and while none is. */
const COMPUTER_SESSION_POLL_MS = 2000
const COMPUTER_IDLE_POLL_MS = 15_000

/** The thread's computer and test device, read while the chat is visible; the tray shows each only while it exists. */
export function useComputerActivity(taskId: string | undefined, visible: boolean): ComputerActivityState {
  const { invoke, id: hostId } = useHost()
  const { viewOnly } = useHostWriteAccess()
  const scope = `${hostId}:${taskId}`
  const current = useRef(scope)
  current.current = scope
  const requests = useRef(0)
  const [reading, setReading] = useState<{
    scope: string
    session: ComputerSessionSummary | null
    device: ComputerSessionSummary | null
    keepAwake: boolean
    loaded: boolean
  }>({ scope, session: null, device: null, keepAwake: true, loaded: false })
  const load = useCallback(async () => {
    if (!taskId || current.current !== scope) return
    const request = ++requests.current
    const valid = () => current.current === scope && requests.current === request
    // A test device works without turning computer use on.
    const { computer: session, device } = await readThreadScreens(invoke, taskId).catch(() => ({
      computer: null,
      device: null,
    }))
    if (!valid()) return
    rememberDeviceName(hostId, taskId, device?.target.name)
    const status = (session || device) && !viewOnly ? await invoke('computer.status').catch(() => null) : null
    if (valid()) setReading({ scope, session, device, keepAwake: status?.keepAwake ?? true, loaded: true })
  }, [invoke, hostId, taskId, viewOnly, scope])
  const events = useHostRuntime()
  const hasSession = useRef(false)
  hasSession.current = reading.scope === scope && !!(reading.session || reading.device)
  useEffect(() => {
    if (!taskId || !visible) return
    let active = true
    // Every 2 s while a session is on, so its controls follow it; otherwise every 15 s. A session the agent starts is
    // read at once from its computer and browser tool calls, as the browser chip does, so nothing waits for the poll.
    let timer: ReturnType<typeof setTimeout> | undefined
    const next = () => {
      if (!active) return
      timer = setTimeout(
        () => void load().finally(next),
        hasSession.current ? COMPUTER_SESSION_POLL_MS : COMPUTER_IDLE_POLL_MS,
      )
    }
    void load().finally(next)
    const calls = new Set<string>()
    const off = events.on('agent:event', ({ event }) => {
      if (event.kind === 'tool-use' && isDeviceTool(event.name)) {
        calls.add(event.toolUseId)
        void load()
      } else if (event.kind === 'tool-result' && calls.delete(event.toolUseId)) void load()
    })
    return () => {
      active = false
      clearTimeout(timer)
      off()
    }
  }, [load, taskId, visible, events])
  const mine = reading.scope === scope
  return {
    taskId,
    session: mine && taskId ? reading.session : null,
    device: mine && taskId ? reading.device : null,
    keepAwake: mine ? reading.keepAwake : true,
    loaded: mine && reading.loaded,
    reload: load,
  }
}

/** Runs a control action (take over, hand back, stop, grant) and keeps its failure until the next one. */
function useComputerRun(reload: () => Promise<void>) {
  const { canWrite } = useHostWriteAccess()
  const [failure, setFailure] = useState<unknown>(null)
  const run = async (work: () => Promise<unknown>) => {
    if (!canWrite()) return false
    setFailure(null)
    let done = true
    try {
      await work()
    } catch (reason) {
      done = false
      setFailure(reason)
    }
    await reload()
    return done
  }
  return { run, failure }
}

/** What a viewer's next step does on the desktop. A screen that ended is read again, so its tab or row says so. */
function useScreenStep(device: boolean, retry: () => void, reload: () => Promise<void>) {
  const { id: hostId, isLocal } = useHost()
  return (step: ScreenNextStep) => {
    if (step === 'retry') return retry()
    if (step === 'reconnect') {
      // Loaded when asked: the bridge it reaches is the window's, which this module must not need to load.
      if (!isLocal) void import('../ipc').then(({ invoke }) => invoke('computers.retry', hostId)).catch(() => {})
      return retry()
    }
    if (step === 'settings')
      return void window.dispatchEvent(
        new CustomEvent('ramu:settings', { detail: { section: device ? 'devices' : 'computer' } }),
      )
    void reload()
  }
}

/** A control action's failure: this device's missing permission with its request, or the problem and its next step. */
function ComputerProblem({
  failure,
  device,
  reload,
}: {
  failure: unknown
  device: boolean
  reload: () => Promise<void>
}) {
  const { id: hostId } = useHost()
  const next = useScreenStep(device, () => void reload(), reload)
  if (!failure) return null
  const needed = refusedPermission(errorText(failure))
  if (needed) return <PermissionNeeded host={hostId} permission={needed} />
  return (
    <ScreenProblem
      problem={screenViewerProblem(failure, { device })}
      onNext={next}
      steps={['settings', 'reconnect', 'close']}
    />
  )
}

/** A tray row for the thread's computer and one for its test device, each with its own control, viewer and Stop. */
export function ComputerActivity({ state }: { state: ComputerActivityState }) {
  const { taskId, session, device, keepAwake, reload } = state
  if (!taskId || (!session && !device)) return null
  return (
    <>
      {[session, device].map(
        (shown) =>
          shown && (
            <ScreenActivity
              key={shown === device ? 'device' : 'computer'}
              taskId={taskId}
              session={shown}
              keepAwake={keepAwake}
              reload={reload}
            />
          ),
      )}
    </>
  )
}

/** The compact row for one screen the thread is using: a glance at it, its tab, trading control and ending access. */
function ScreenActivity({
  taskId,
  session,
  keepAwake,
  reload,
}: {
  taskId: string
  session: ComputerSessionSummary
  keepAwake: boolean
  reload: () => Promise<void>
}) {
  useLanguage()
  const device = isTestDevice(session.runtime.id)
  const kind: ThreadScreen = device ? 'device' : 'computer'
  // Every call names this very screen, so none can reach the thread's other one.
  const screen = session.screen
  const liveView = useAppSettings().preferences.liveViewDesktop
  const { invoke, id: hostId } = useHost()
  const { viewOnly } = useHostWriteAccess()
  const { openView } = useWorkspaceActions()
  const showing = useScreenShowing(hostId, taskId, kind)
  const open = useCallback(() => openScreen({ openView }, taskId, kind), [openView, taskId, kind])
  const [asked, setAsked] = useState(false)
  const { run: runWork, failure } = useComputerRun(reload)
  const run = async (work: () => Promise<unknown>) => {
    setAsked(false)
    await runWork(work)
  }
  // A screen asked for where this host's workspace was not at hand (another host's thread in Needs you) opens its tab
  // here, once the thread shows it.
  useEffect(() => {
    if (takeWaitingScreen(taskId, kind)) open()
    const onAsk = (event: Event) => {
      const detail = (event as CustomEvent<{ taskId: string; device?: boolean }>).detail
      if (detail.taskId === taskId && !!detail.device === device && takeWaitingScreen(taskId, kind)) open()
    }
    window.addEventListener(OPEN_COMPUTER_EVENT, onAsk)
    return () => window.removeEventListener(OPEN_COMPUTER_EVENT, onAsk)
  }, [taskId, kind, device, open])
  const words = screenWords(session.runtime.id)
  return (
    <ComposerTraySection
      aria-label={t(words.name)}
      title={t(words.name)}
      live={session.controller.kind === 'agent'}
      icon={device ? <Smartphone /> : <Monitor />}
      actions={
        liveView ? (
          <Button
            variant="ghost"
            size="icon-xs"
            className="icon small-icon"
            aria-label={t('Float')}
            title={t('Float: keep a live view in the corner')}
            onClick={() => floatLiveView(hostId, taskId, { kind: device ? 'device' : 'computer' })}
          >
            <PictureInPicture2 size={14} />
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-2 text-control">
        {viewOnly && (
          <p role="status" className="text-caption text-muted-foreground">
            {t(VIEW_ONLY_COMPUTER_NOTICE)}
          </p>
        )}
        <div className="flex items-center gap-3">
          <ScreenThumbnail
            taskId={screen}
            label={t('Open {0}', { 0: session.target.name })}
            live={!showing}
            portrait={device}
            onOpen={open}
          />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="truncate text-control">{session.target.name}</span>
            <span className="text-caption text-muted-foreground">
              {viewOnly ? t('View only') : controllerLabel(session) && t(controllerLabel(session)!)}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={open}>
                {t(words.view)}
              </Button>
              {!viewOnly &&
                (screenHolder(session) === 'you' ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void run(() => invoke('computer.giveToAgent', screen))}
                  >
                    {t('Let the agent continue')}
                  </Button>
                ) : offersTakeOver(screenHolder(session)) ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      void run(async () => {
                        if ((await takeOrRequest(invoke, screen)) === 'asked') setAsked(true)
                        else open()
                      })
                    }
                  >
                    {t('Take over')}
                  </Button>
                ) : null)}
              {!viewOnly && <StopMenu screen={screen} words={words} run={run} />}
            </div>
          </div>
        </div>
        {!viewOnly && <HandoffNotice taskId={screen} session={session} run={run} />}
        {asked && <span className="text-caption text-muted-foreground">{t(ASKED_NOTICE)}</span>}
        {!keepAwake && <span className="text-caption text-muted-foreground">{t(KEEP_AWAKE_NOTICE)}</span>}
        <ComputerProblem failure={failure} device={device} reload={reload} />
      </div>
    </ComposerTraySection>
  )
}

/**
 * Granting this thread the computer by hand, opened from the header button or shortcut while nothing is shared.
 * Agents usually ask for it themselves through a permission request.
 */
export function ComputerGrantDialog({ state }: { state: ComputerActivityState }) {
  useLanguage()
  const { taskId, session, reload } = state
  const { invoke } = useHost()
  const { viewOnly, canWrite } = useHostWriteAccess()
  const { openView } = useWorkspaceActions()
  const [open, setOpen] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [ready, setReady] = useState(false)
  const [locked, setLocked] = useState(false)
  const [apps, setApps] = useState<string[]>([])
  const [appHint, setAppHint] = useState('')
  const [app, setApp] = useState('')
  const { run, failure } = useComputerRun(reload)
  useEffect(() => {
    const show = (event: Event) => {
      const detail = (event as CustomEvent<{ taskId: string; device?: boolean }>).detail
      if (detail.taskId !== taskId || detail.device || session || viewOnly) return
      setLoaded(false)
      setOpen(true)
    }
    window.addEventListener(OPEN_COMPUTER_EVENT, show)
    return () => window.removeEventListener(OPEN_COMPUTER_EVENT, show)
  }, [taskId, session, viewOnly])
  useEffect(() => {
    if (!open || !taskId) return
    let active = true
    void (async () => {
      const status = await invoke('computer.status').catch(() => null)
      if (!active || !canWrite()) return
      const appsReady = !!status?.apps?.available
      const apps = appsReady ? await invoke('computer.apps').catch(() => []) : []
      if (!active) return
      setReady(!!status && (status.runtime.available || appsReady))
      setLocked(!!status && !status.runtime.available && status.runtime.reason === 'locked')
      setAppHint(status?.apps && !status.apps.available ? (status.apps.detail ?? '') : '')
      setApps(apps)
      setLoaded(true)
    })()
    return () => {
      active = false
    }
  }, [open, taskId, invoke, canWrite])
  if (!taskId) return null
  // The person asked to see the computer, so once it is shared its tab opens beside the thread.
  const grant = (options: { app?: string }) =>
    void run(async () => {
      return invoke('computer.grant', taskId, { observe: true, input: true, ...options })
    }).then((done) => {
      if (!done) return
      setOpen(false)
      openScreen({ openView }, taskId, 'computer')
    })
  return (
    // A grant from anywhere, including the agent's own request, makes this dialog moot.
    <Dialog open={open && !session} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Computer')}</DialogTitle>
          <DialogDescription>
            {t(
              'Allow this thread to see and control your main display. You can revoke it any time. Ramu cannot tell when you use your own mouse or keyboard, so choose Take over first.',
            )}
          </DialogDescription>
        </DialogHeader>
        {loaded && (
          <div className="flex flex-col gap-2 text-control">
            {ready ? (
              <div className="flex flex-wrap items-center gap-2">
                {apps.length > 0 && (
                  <>
                    <Dropdown
                      label={t('App')}
                      value={app}
                      options={[
                        { value: '', label: t('Choose an app') },
                        ...apps.map((name) => ({ value: name, label: name })),
                      ]}
                      onChange={setApp}
                    />
                    <Button size="sm" disabled={!app} onClick={() => grant({ app })}>
                      {t('Allow this app')}
                    </Button>
                  </>
                )}
                {!locked && (
                  <Button size="sm" variant={apps.length ? 'secondary' : 'default'} onClick={() => grant({})}>
                    {t('Allow main display')}
                  </Button>
                )}
                {locked && (
                  <p className="m-0 basis-full text-caption text-muted-foreground" role="status">
                    {t(
                      'This Mac is locked, so its main display cannot be used. Allow one app instead. With “Keep working while the screen is locked” on, the agent works in it behind the lock screen.',
                    )}
                  </p>
                )}
              </div>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                className="self-start"
                onClick={() => {
                  setOpen(false)
                  window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'computer' } }))
                }}
              >
                {t('Open settings')}
              </Button>
            )}
            {appHint && <span className="text-caption text-muted-foreground">{t(appHint)}</span>}
            <ComputerProblem failure={failure} device={false} reload={reload} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
