import { useTapMarks } from './TapMarks'
import { AgentOutline, AgentPointerLayer } from './AgentPointer'
import { LONG_PRESS_MS } from '@ramu/shared/computerControl'
import {
  BrowserViewerInput,
  browserControlNotice,
  QuietReads,
  readSettled,
  watchBrowserFrames,
} from '@ramu/shared/browserLiveViewer'
import {
  BROWSER_NEXT_STEP_LABEL,
  isControlRefusal,
  isReplacedLoad,
  loadedSince,
  type BrowserNextStep,
  type FailedBrowserAction,
} from '@ramu/shared/browserViewerProblem'
import { hasClosedTab, rememberClosedTabs, takeClosedTab } from '@ramu/shared/closedBrowserTabs'
import { PermissionNeeded, RequestPermission } from './DevicePermissions'
import { VIEW_ONLY_BROWSER_NOTICE } from '../runtime/viewerAccess'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, AppState, PanResponder, Platform, StyleSheet, TextInput, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Command,
  Download,
  Ellipsis,
  Keyboard as KeyboardIcon,
  Plus,
  RotateCcw,
  RotateCw,
  Upload,
  X,
  Globe,
  Minus,
  RefreshCcwDot,
  SunMoon,
  Smartphone,
  Search,
  Trash2,
  Minimize2,
} from '../icons'
import type {
  BrowserDialog,
  BrowserFieldFocus,
  BrowserHumanInput,
  BrowserLayout,
  BrowserTabAdjust,
  BrowserDownloadInfo,
  BrowserPageSnapshot,
} from '@ramu/shared/browserBridge'
import { browserShortcuts } from '@ramu/shared/browserBridge'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import { translate } from '@ramu/shared/i18n'
import {
  CUSTOM_SEARCH,
  SEARCH_ENGINES,
  addressFrom,
  isHostLoopbackPage,
  phoneBrowserUrl,
  phoneForwardUrl,
  searchTemplateFrom,
  validSearchTemplate,
} from '@ramu/shared/browserLinks'
import type { Chat } from '../runtime/types'
import type { RemoteKey } from '../runtime/remoteKeyboard'
import { useStore } from '../runtime/store'
import { font, radius, space, useTheme } from '../theme'
import { Button, IconButton, Segmented, Sheet, T, TextField } from './ui'
import { SheetGroup, SheetOption, SheetPanelGroup } from './SheetOptions'
import {
  ControlPill,
  RemoteKeyboard,
  type RemoteKeyboardHandle,
  ViewerBanner,
  ViewerHeader,
  ViewerMenu,
  useViewerMenu,
  type ViewerMenuItem,
} from './ViewerChrome'
import { ControlBar, useControlNudge } from './ControlBar'
import { CONTROL_FIRST, turnOpen } from '@ramu/shared/control/status'
import PhoneBrowser from './PhoneBrowser'
import {
  browserMenu,
  viewerControlBar,
  controlState,
  fitSize,
  zoomStep,
  frameGesture,
  frameScroll,
  profileLabel,
  tabTitle,
  viewerProblem,
  addressLabel,
  frameLayout,
  framePoint,
  pagePoint,
  pageRect,
  panView,
  pinchView,
  fieldPoint,
  typingView,
  type PageRect,
  type PageView,
} from '../runtime/browserViewerState'
import { BrowserStart } from './BrowserStart'
import { SmoothImage } from './SmoothImage'
import { PickSheet } from './PickSheet'

/** This device's choice of page layout. Phone layout is the default; Desktop layout is remembered once chosen. */
const SHORTCUTS = browserShortcuts()
const LAYOUT_KEY = 'pref-device:browserLayout'
/** This device's search for typed words, as the desktop's Settings → Browser → Search engine. */
const SEARCH_KEY = 'pref-device:searchEngine'
const SEARCH_CUSTOM_KEY = 'pref-device:searchCustom'

/**
 * The phone views the owning host's browser; it never substitutes a phone WebView or copies credentials. Laid out as a
 * mobile browser: one toolbar (close, back, the address, the keyboard and control toggles, tabs and more), a line saying
 * why the page will not take taps when it will not, then the page.
 */
/** How long the area must stay one size before the host lays the page out for it: long enough to skip the keyboard's
 * own animation frames, short enough that the page follows the keyboard and a turn of the phone promptly. */
const FIT_SETTLE_MS = 150
/** When to ask again which field has focus after a tap that found none: at once, then as late-focusing pages settle. */
const FOCUS_RECHECK_MS = [0, 150, 400]
/** The toolbar's and the typing dock's controls; with their hit slop each takes a 48-point touch. */
const TOOLBAR_PILL = 40

export function BrowserViewer({
  chat,
  onClose,
  hostManaged,
  openUrl,
  openTabId,
  onOpened,
}: {
  chat: Chat
  onClose(): void
  /** A page to open as a new tab once the viewer is up, such as a server the thread started. */
  openUrl?: string | null
  /** The tab to show, such as the one a question asked the person to sign in on. */
  openTabId?: string | null
  onOpened?(): void
  /**
   * The host-managed browser, rather than the attached desktop's: only it handles file transfers and phone layout,
   * because a desktop page is also on the person's screen at the computer.
   */
  hostManaged: boolean
}) {
  const store = useStore()
  const viewOnly = store.computers?.find((host) => host.id === chat.computerId)?.access === 'viewer'
  const target = `${chat.computerId}:${chat.taskId}`
  const currentTarget = useRef(target)
  currentTarget.current = target
  const { c: theme } = useTheme()
  const insets = useSafeAreaInsets()
  const t = (text: string, values?: Record<string, string>) => translate(store.language, text, values)
  const [tabs, setTabs] = useState<BrowserTabInfo[]>([])
  const [selected, setSelected] = useState(openTabId ?? '')
  useEffect(() => {
    if (openTabId) setSelected(openTabId)
  }, [openTabId])
  const [owned, setOwned] = useState<number | null>(null)
  const [frame, setFrame] = useState('')
  const [frameSize, setFrameSize] = useState<{ width: number; height: number; page?: BrowserLayout }>({
    width: 4,
    height: 3,
  })
  // The address field shows the tab's URL until the person types; an unsent address is kept as a draft.
  const [draft, setDraft] = useState<string | null>(null)
  const draftValue = useRef(draft)
  draftValue.current = draft
  const keyboard = useRef<RemoteKeyboardHandle>(null)
  const [typing, setTyping] = useState(false)
  const [failed, setFailed] = useState<FailedBrowserAction | null>(null)
  const error = failed?.error ?? ''
  const setError = useCallback((error: string) => setFailed(error ? { error } : null), [])
  const failedNow = useRef(failed)
  failedNow.current = failed
  // Why the page cannot be shown, which the next read clears. An action's error (Take over, a page change) stays
  // until it is closed or the next action: the page read every 750 ms cleared it before it could be read.
  const [screenError, setScreenError] = useState('')
  const [frameError, setFrameError] = useState('')
  const [frameReady, setFrameReady] = useState(false)
  // Live frames were too heavy for this page, so it is shown from slower screenshots for now.
  const [reduced, setReduced] = useState(false)
  // Retry and Reconnect start the page reads and the frame stream over.
  const [attempt, setAttempt] = useState(0)
  const inputQueue = useRef<BrowserViewerInput | null>(null)
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState<BrowserDialog | null>(null)
  const [dialogText, setDialogText] = useState('')
  const [observation, setObservation] = useState<BrowserPageSnapshot | null>(null)
  const [uploadPath, setUploadPath] = useState('')
  // A page on the host's loopback opens through a forward the host makes for this phone, closed with the page.
  const [phonePage, setPhonePage] = useState<{
    url: string
    forward?: { id: string; targetPort: number; expiresAt: number }
    fromTab?: BrowserTabInfo
  } | null>(null)
  const forwardId = phonePage?.forward?.id
  useEffect(() => {
    if (!forwardId) return
    return () => void io.current.invoke(chat.computerId, 'hostBrowser.phoneForwardClose', forwardId).catch(() => {})
  }, [forwardId, chat.computerId])
  const [panel, setPanel] = useState<'tabs' | 'upload' | 'downloads' | 'display' | 'search' | 'keys' | null>(null)
  const downloadsOpen = panel === 'downloads'
  const menu = useViewerMenu()
  const addressField = useRef<import('react-native').TextInputInstance>(null)
  const [addressFocused, setAddressFocused] = useState(false)
  const [area, setArea] = useState({ width: 0, height: 0 })
  const phoneLayout = store.drafts?.[LAYOUT_KEY] !== 'desktop'
  const fitted = useRef<{ key: string; size: { width: number; height: number } } | null>(null)
  const [downloads, setDownloads] = useState<BrowserDownloadInfo[]>([])
  const [paths, setPaths] = useState<Record<string, string>>({})
  const downloadsVisible = useRef(downloadsOpen)
  downloadsVisible.current = downloadsOpen
  const [active, setActive] = useState(AppState.currentState === 'active')
  const current = useRef<BrowserTabInfo | undefined>(undefined)
  const io = useRef(store)
  io.current = store
  const allowed = useCallback(
    () =>
      currentTarget.current === target &&
      io.current.computers?.find((host) => host.id === chat.computerId)?.access !== 'viewer' &&
      io.current.isOnline(chat.computerId),
    [target, chat.computerId],
  )
  // A tab just asked for has no page: the start page shows, and nothing runs for it until it has an address.
  const [newTab, setNewTab] = useState(false)
  const blank = useRef(newTab)
  blank.current = newTab
  const [listed, setListed] = useState(false)
  const [profile, setProfile] = useState<string>()
  const tab = newTab ? undefined : (tabs.find((tab) => tab.id === selected) ?? tabs[0])
  const tabId = tab?.id
  const generation = tab?.generation
  const online = store.isOnline(chat.computerId)
  current.current = tab
  const controlled =
    !viewOnly &&
    !!tab &&
    tab.controller === 'human' &&
    (tab.controlledHere ?? tab.generation === owned) &&
    !tab.paused &&
    active &&
    store.isOnline(chat.computerId)
  const readyGeneration = useRef('')
  const controlKey = tab ? `${tab.id}:${tab.generation}` : ''
  if (tab?.inputReady) readyGeneration.current = controlKey
  const own = controlled && readyGeneration.current === controlKey && frameReady && !tab?.crashed
  // Control follows use: a tab nobody drives takes this phone's presses, and the host makes it the person's at the
  // first one. Looking at it takes nothing.
  const free = !viewOnly && !!tab?.free && store.mayUse(chat.computerId, 'browser') && active && online
  const driving = controlled || free
  const fittedPage = !!tab?.fitted
  const usable = own || (free && frameReady)
  // The toolbar works without a picture: it is how a page that cannot be shown is left or loaded again.
  const steers =
    free ||
    (controlled && readyGeneration.current === controlKey) ||
    (!viewOnly &&
      active &&
      online &&
      !!tab?.crashed &&
      tab.controller === 'none' &&
      store.mayUse(chat.computerId, 'browser'))
  const state = tab
    ? controlState(tab, { online: store.isOnline(chat.computerId), active, ownedGeneration: owned })
    : null
  const invoke = store.invoke.bind(store)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setActive(state === 'active'))
    return () => subscription.remove()
  }, [])
  // Closing the viewer or leaving the app while in control hands the tab back to the thread's agent (or to its next
  // run), so nobody has to resume it later. What was held is read while the app was still active; declared before the
  // polling effect so this runs before its disconnect.
  const handBack = useRef<{ tabId?: string; controlled: boolean }>({ controlled: false })
  if (active) handBack.current = { tabId, controlled }
  useEffect(() => {
    if (!active) return
    return () => {
      const held = handBack.current
      if (held.controlled && held.tabId && chat.taskId && allowed())
        void io.current.invoke(chat.computerId, 'hostBrowser.release', chat.taskId, held.tabId).catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the viewer stops being in front; the rest is read at that moment
  }, [active])
  useEffect(() => {
    if (viewOnly || !active || !chat.taskId || !online) return
    let mounted = true
    let timer: ReturnType<typeof setTimeout>
    const reads = new QuietReads()
    const poll = async () => {
      if (!allowed()) return
      try {
        const failure = failedNow.current
        const listed = await io.current.invoke(chat.computerId, 'hostBrowser.list', chat.taskId!)
        if (!mounted || !allowed()) return
        setTabs(listed)
        // A page that has loaded since puts the failure behind it.
        if (
          failure &&
          loadedSince(
            failure,
            listed.find((entry) => entry.id === current.current?.id),
          )
        )
          setFailed((now) => (now === failure ? null : now))
        setListed(true)
        if (downloadsVisible.current) {
          const entries = await io.current.invoke(chat.computerId, 'hostBrowser.downloads', chat.taskId!)
          if (!mounted || !allowed()) return
          setDownloads(entries)
        }
        const tab = blank.current ? undefined : (listed.find((tab) => tab.id === current.current?.id) ?? listed[0])
        if (tab) {
          const websiteDialog = await io.current.invoke(chat.computerId, 'hostBrowser.dialog', chat.taskId!, tab.id)
          if (!mounted || !allowed()) return
          setDialog(websiteDialog)
        } else {
          setFrame('')
          setDialog(null)
        }
        reads.worked()
        setScreenError('')
      } catch (error) {
        if (mounted && reads.failed()) setScreenError(error instanceof Error ? error.message : String(error))
      } finally {
        if (mounted && allowed()) timer = setTimeout(() => void poll(), 750)
      }
    }
    void poll()
    return () => {
      mounted = false
      clearTimeout(timer)
      if (allowed()) void io.current.invoke(chat.computerId, 'hostBrowser.disconnect').catch(() => {})
    }
  }, [chat.computerId, chat.taskId, active, viewOnly, online, allowed, attempt])
  /** Whether the host can take an action now, saying so when it is away. */
  const hostReady = () => {
    if (allowed()) return true
    if (!viewOnly && !io.current.isOnline(chat.computerId))
      setError(t('This host is offline. Reconnect before taking this action.'))
    return false
  }
  /** Something worked after this failure, so its message goes. */
  const settled = (failure: FailedBrowserAction | null) => {
    if (failure) setFailed((now) => (now === failure ? null : now))
  }
  const act = async (work: () => Promise<unknown>) => {
    if (busy || !hostReady()) return
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (!isReplacedLoad(message)) setFailed({ error: message, again: () => void act(work) })
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    setFrameReady(false)
    setFrame('')
    setFrameError('')
    setReduced(false)
    // The host stops capturing while the page is open in this phone's own browser.
    if (viewOnly || !active || phonePage || !online || !chat.taskId || !tabId || !allowed()) return
    return watchBrowserFrames({
      next: (after) => io.current.invoke(chat.computerId, 'hostBrowser.nextFrame', chat.taskId!, tabId, after),
      fallback: () => io.current.invoke(chat.computerId, 'hostBrowser.frame', chat.taskId!, tabId),
      show: (image) => {
        if (!allowed()) return
        setFrame(`data:${image.mimeType};base64,${image.data}`)
        setFrameSize({ width: image.width, height: image.height, page: image.page })
      },
      ready: (value) => {
        if (allowed()) setFrameReady(value)
      },
      error: (message) => {
        if (allowed()) setFrameError(message)
      },
      reduced: (value) => {
        if (allowed()) setReduced(value)
      },
    })
  }, [chat.computerId, chat.taskId, tabId, active, phonePage, online, viewOnly, allowed, attempt])
  useEffect(() => {
    if (!driving || !frameReady || !tabId || generation === undefined || !chat.taskId) return
    const taskId = chat.taskId
    const queue = new BrowserViewerInput(generation, {
      send: async (current, input) => {
        if (!allowed()) throw new Error(translate(io.current.language, 'Browser control changed.'))
        await io.current.invoke(chat.computerId, 'hostBrowser.input', taskId, tabId, current, input)
      },
      tab: async () =>
        (await io.current.invoke(chat.computerId, 'hostBrowser.list', taskId)).find((entry) => entry.id === tabId),
      resume: () => io.current.invoke(chat.computerId, 'hostBrowser.take', taskId, tabId),
    })
    inputQueue.current = queue
    return () => {
      queue.close()
      if (inputQueue.current === queue) inputQueue.current = null
    }
    // A new generation goes to the open queue below, so input typed meanwhile is kept.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.computerId, chat.taskId, tabId, driving, frameReady, allowed])
  useEffect(() => {
    if (generation !== undefined) inputQueue.current?.sync(generation)
  }, [generation])
  // A moment offline pauses this phone's control; back in front and online, it takes it up again instead of asking.
  const resumed = useRef('')
  const pausedHere = !!tab?.pausedHere && active && online && !viewOnly
  useEffect(() => {
    if (!pausedHere || !chat.taskId || !tabId || resumed.current === controlKey) return
    resumed.current = controlKey
    void io.current.invoke(chat.computerId, 'hostBrowser.take', chat.taskId, tabId).catch(() => {})
  }, [pausedHere, controlKey, chat.computerId, chat.taskId, tabId])
  // While the phone controls a host-managed page, the host lays it out at the phone's size, as a phone browser would.
  // The host restores the default layout itself as soon as control changes, so the agent never inherits it.
  useEffect(() => {
    if (!hostManaged || !usable || !tabId || !chat.taskId) {
      if (!usable) fitted.current = null
      return
    }
    // A page nobody drives is laid out too, before its first tap, and stays so when that tap takes it.
    const key = `${tabId}:${generation}`
    const previous = fitted.current?.key === key ? fitted.current.size : null
    if (!phoneLayout) {
      if (!previous) return
      fitted.current = null
      void io.current.invoke(chat.computerId, 'hostBrowser.fit', chat.taskId, tabId, null).catch(() => {})
      return
    }
    const size = fitSize(area, previous)
    if (!size) return
    const timer = setTimeout(() => {
      if (!allowed()) return
      const asked = { key, size }
      fitted.current = asked
      // The host brings the field being typed into back into view in the same step. A page that kept its old size, such
      // as one an agent rests on, is asked again with the next change, and laid out by the first tap.
      const kept = () => {
        if (fitted.current === asked) fitted.current = null
      }
      void io.current
        .invoke(chat.computerId, 'hostBrowser.fit', chat.taskId!, tabId, size)
        .then((answer) => {
          if (answer && !answer.fitted) return kept()
          // The host moved the field into view on the page; a picture zoomed in here follows it.
          if (keyboard.current?.isOpen() && gestureState.current.view) return gestureState.current.placeField()
        })
        .catch(kept)
    }, FIT_SETTLE_MS)
    return () => clearTimeout(timer)
    // A new generation asks again: whoever had the page meanwhile got it back in its usual layout.
  }, [hostManaged, usable, tabId, generation, chat.computerId, chat.taskId, phoneLayout, area, allowed])
  // After a tap lands, ask which kind of field has focus: a text field raises the matching phone keyboard. Pages often
  // focus a field a moment after the click (a search box that opens first), so a tap that found none looks twice
  // more before putting the keyboard away; a newer tap takes over.
  const lastTap = useRef(0)
  const followFocus = async () => {
    if (!allowed() || !chat.taskId || !tabId) return
    const tap = ++lastTap.current
    for (const wait of FOCUS_RECHECK_MS) {
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
      if (tap !== lastTap.current || !allowed()) return
      try {
        const focus = await io.current.invoke(chat.computerId, 'hostBrowser.focus', chat.taskId, tabId)
        if (tap !== lastTap.current || !allowed()) return
        if (focus.editable) {
          field.current = focus.box ? fieldPoint(focus.box) : tapped.current
          if (keyboard.current?.isOpen()) showField()
          keyboard.current?.open(focus.kind)
          return
        }
      } catch {
        // Without an answer the keyboard stays as it is; Paste in the menu still types into the page.
        return
      }
    }
    if (tap === lastTap.current) keyboard.current?.close()
  }
  /** An older host has no such question, so one that never answered is not asked again. */
  const probes = useRef<'untried' | 'answers' | 'none'>('untried')
  /** What the finger is on, asked as it comes down, so the keyboard rises with the tap instead of after it. */
  const probe = (point: { x: number; y: number }, page?: BrowserLayout) => {
    if (!hostManaged || probes.current === 'none' || !allowed() || !chat.taskId || !tabId) return null
    return io.current
      .invoke(chat.computerId, 'hostBrowser.probe', chat.taskId, tabId, { ...point, ...(page ? { on: page } : {}) })
      .then(
        (found) => {
          probes.current = 'answers'
          return found
        },
        () => {
          if (probes.current === 'untried') probes.current = 'none'
          return null
        },
      )
  }
  /** `page` is the layout of the picture it was made on. In the phone layout the page gets a finger, not a mouse. */
  const input = (
    action: BrowserHumanInput,
    page?: BrowserLayout,
    probed?: Promise<BrowserFieldFocus | null> | null,
  ) => {
    if (!allowed() || !usable || busy || (action.kind === 'scroll' && !action.x && !action.y)) return
    const finger = hostManaged && phoneLayout
    const input: BrowserHumanInput =
      action.kind === 'click'
        ? {
            ...action,
            ...(page ? { on: page } : {}),
            ...(finger && action.button === 'left' ? { touch: true } : {}),
            // Not known to be laid out for this phone yet: the host does that first when it is not, then presses what was touched.
            ...(finger && !fittedPage ? { fit: fitSize(area, null) ?? undefined } : {}),
          }
        : action.kind === 'scroll'
          ? { ...action, ...(page ? { on: page } : {}), ...(finger ? { touch: true } : {}) }
          : action.kind === 'drag' && page
            ? { ...action, on: page }
            : action
    if (input.kind === 'click' && input.button === 'left') {
      const tap = lastTap.current
      void probed?.then((found) => {
        if (found?.editable && tap === lastTap.current && allowed()) keyboard.current?.open(found.kind)
      })
    }
    const failure = failedNow.current
    void inputQueue.current
      ?.push(input)
      .then(() => {
        settled(failure)
        if (input.kind === 'click' && input.button === 'left') void followFocus()
      })
      .catch((error) => {
        // Control changing hands shows in the control line; only a real failure is an error.
        if (allowed() && !browserControlNotice(error))
          setFailed({ error: String(error.message ?? error), again: () => sendInput.current(action, page) })
      })
  }
  const sendInput = useRef(input)
  sendInput.current = input
  const typeKeys = (keys: RemoteKey[]) => {
    const queue = inputQueue.current
    if (!allowed() || !queue) return
    const failure = failedNow.current
    for (const key of keys)
      void queue
        .push(key.kind === 'text' ? { kind: 'text', text: key.text.slice(0, 2000) } : { kind: 'key', key: key.key })
        .then(() => settled(failure))
        .catch((error) => {
          if (allowed() && !browserControlNotice(error))
            setFailed({ error: String(error.message ?? error), again: () => typeAgain.current([key]) })
        })
  }
  const typeAgain = useRef(typeKeys)
  typeAgain.current = typeKeys
  // Only the host-managed browser lays the page out for the phone; the desktop's own page keeps its size.
  const base = frameLayout(area, frameSize, hostManaged && phoneLayout && (own || fittedPage))
  // Pinch zooms and moves the picture on this phone only, with or without control; the website is not told.
  const [view, setView] = useState<PageView | null>(null)
  const placed = base ? pageRect(area, base, view) : null
  const zoomed = !!view && view.zoom > 1
  useEffect(() => setView(null), [tabId, phoneLayout, fittedPage])
  // The field being typed into, kept in sight when the keyboard takes part of the viewer: where the host says it is, or
  // where the finger was for a host that does not say. A page laid out for the phone is moved by the host instead, and
  // any other waits for the keyboard to settle, so the page moves once.
  const tapped = useRef<{ x: number; y: number } | null>(null)
  const field = useRef<{ x: number; y: number } | null>(null)
  const showField = () => {
    const { area, base, view, pageWidth, fills } = gestureState.current
    const point = field.current
    if (!base || !point || (fills && !view)) return
    setView(typingView(area, base, view, pageWidth, point))
  }
  const placeField = async () => {
    if (!chat.taskId || !tabId) return
    const focus = await io.current.invoke(chat.computerId, 'hostBrowser.focus', chat.taskId, tabId)
    if (!focus.editable || !allowed()) return
    if (focus.box) field.current = fieldPoint(focus.box)
    showField()
  }
  useEffect(() => {
    if (!typing || gestureState.current.fills) return
    const timer = setTimeout(showField, FIT_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [typing, area.width, area.height])
  const touch = useRef({
    at: 0,
    lastTap: 0,
    lastX: 0,
    lastY: 0,
    x: 0,
    y: 0,
    dx: 0,
    dy: 0,
    moved: false,
    dragging: false,
    origin: { x: 0, y: 0 },
    pinch: null as null | { distance: number; center: { x: number; y: number }; rect: PageRect },
    pinched: false,
    /** The picture as it was when the finger came down: what the person aimed at. */
    seen: null as null | { rect: PageRect; page?: BrowserLayout; pageWidth: number },
    probe: null as Promise<BrowserFieldFocus | null> | null,
  })
  // A phone without the host's Browser permission is offered a request instead of a control the host would refuse.
  const browserAllowed = store.mayUse(chat.computerId, 'browser')
  const turn = turnOpen(chat.status)
  const bar = viewerControlBar(state, {
    turn,
    mayUse: !viewOnly && browserAllowed,
    // A page that asks something first or cannot be shown may need the person to take it over.
    connecting: tab && !frame && !dialog && !frameError && !screenError ? 'Connecting…' : null,
    doing: tab?.doing,
  })
  // A tap on a page the agent or another device holds makes the control bar stand out, instead of doing nothing.
  const [nudged, nudge] = useControlNudge(bar.status ? t(bar.status) : null)
  const taps = useTapMarks()
  const latestGesture = {
    mark: taps.mark,
    input,
    area,
    base,
    rect: placed,
    view,
    pageWidth: frameSize.width,
    page: frameSize.page,
    fills: hostManaged && phoneLayout && (own || fittedPage),
    probe,
    placeField,
    enabled: usable && !busy && !!placed?.width,
    canDrag: !!tab?.canDrag,
    blocked: !viewOnly && (state === 'agent' || state === 'elsewhere'),
    nudge,
  }
  const gestureState = useRef(latestGesture)
  gestureState.current = latestGesture
  /** A host that does not number its layouts cannot place a tap made on an older picture, so none is sent. */
  const seenStill = () => {
    const seen = touch.current.seen
    const now = gestureState.current.rect
    return !!seen?.page || (seen?.rect.width === now?.width && seen?.rect.height === now?.height)
  }
  /** Moves the zoomed picture by this much, and scrolls the website by what the picture cannot move. */
  const drag = (dx: number, dy: number) => {
    const current = gestureState.current
    if (!current.base || !current.rect) return
    let rest = { x: dx, y: dy }
    let rect = current.rect
    if (current.view && current.view.zoom > 1) {
      const moved = panView(current.area, current.base, rect, dx, dy)
      rest = moved.rest
      rect = pageRect(current.area, current.base, moved.view)
      // Held for the next move, which may arrive before the viewer draws again.
      gestureState.current = { ...current, rect, view: moved.view }
      setView(moved.view)
    }
    if (current.enabled && (rest.x || rest.y))
      current.input(
        frameScroll(
          rest.x,
          rest.y,
          { width: rect.width, aspect: rect.width / rect.height, pageWidth: current.pageWidth },
          { x: touch.current.x - rect.left, y: touch.current.y - rect.top },
        ),
        current.page,
      )
  }
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !!gestureState.current.rect,
      onPanResponderGrant: (event) => {
        const { locationX, locationY, pageX, pageY } = event.nativeEvent
        const { rect, page, pageWidth, enabled, probe } = gestureState.current
        touch.current.seen = rect ? { rect, page, pageWidth } : null
        const under = rect && pagePoint({ x: locationX, y: locationY }, rect)
        touch.current.probe = enabled && under ? probe(under, page) : null
        touch.current.x = locationX
        touch.current.y = locationY
        touch.current.origin = { x: pageX - locationX, y: pageY - locationY }
        touch.current.at = Date.now()
        touch.current.dx = 0
        touch.current.dy = 0
        touch.current.moved = false
        touch.current.dragging = false
        touch.current.pinch = null
        touch.current.pinched = false
      },
      onPanResponderMove: (event, gesture) => {
        const current = gestureState.current
        if (!current.base || !current.rect) return
        const [a, b] = event.nativeEvent.touches
        if (gesture.numberActiveTouches >= 2 && a && b) {
          const { origin } = touch.current
          const distance = Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY)
          const center = { x: (a.pageX + b.pageX) / 2 - origin.x, y: (a.pageY + b.pageY) / 2 - origin.y }
          touch.current.pinched = true
          const pinch = touch.current.pinch
          if (!pinch?.distance) {
            touch.current.pinch = { distance, center, rect: current.rect }
            return
          }
          const next = pinchView(current.base, pinch.rect, pinch.center, center, distance / pinch.distance)
          gestureState.current = { ...current, view: next, rect: pageRect(current.area, current.base, next) }
          setView(next)
          return
        }
        // The finger left on the glass after a pinch moves nothing.
        if (touch.current.pinched) return
        if (!touch.current.moved && Math.hypot(gesture.dx, gesture.dy) <= 8) return
        // Held first and then moved drags on the page, as on the computer's screen; a plain drag scrolls.
        if (!touch.current.moved) {
          const { canDrag, enabled, view } = gestureState.current
          touch.current.dragging = canDrag && enabled && !view && Date.now() - touch.current.at >= LONG_PRESS_MS
        }
        touch.current.moved = true
        if (touch.current.dragging) return
        const dx = gesture.dx - touch.current.dx
        const dy = gesture.dy - touch.current.dy
        touch.current.dx = gesture.dx
        touch.current.dy = gesture.dy
        drag(dx, dy)
      },
      onPanResponderTerminate: () => {
        touch.current.lastTap = 0
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: (_event, gesture) => {
        const now = Date.now()
        const current = gestureState.current
        if (touch.current.pinched || touch.current.moved || Math.hypot(gesture.dx, gesture.dy) > 8) {
          touch.current.lastTap = 0
          if (!touch.current.pinched && touch.current.dragging) {
            const { rect, page } = touch.current.seen ?? { rect: null }
            const from = rect && pagePoint({ x: touch.current.x, y: touch.current.y }, rect)
            if (rect && from && current.enabled && seenStill()) {
              const at = (x: number, y: number) => framePoint(x, y, rect.width, rect.width / rect.height)
              const start = { x: touch.current.x - rect.left, y: touch.current.y - rect.top }
              const end = at(start.x + gesture.dx, start.y + gesture.dy)
              current.input({ kind: 'drag', ...at(start.x, start.y), toX: end.x, toY: end.y }, page)
            }
            return
          }
          // A flick can end before any move event reports it.
          if (!touch.current.pinched) drag(gesture.dx - touch.current.dx, gesture.dy - touch.current.dy)
          return
        }
        const x = touch.current.x + gesture.dx
        const y = touch.current.y + gesture.dy
        // Placed on the picture the finger came down on: one that arrived since is not what the person touched, and the
        // host finds the same spot on it, or presses nothing.
        const { rect, page, pageWidth } = touch.current.seen ?? { rect: null, pageWidth: 0 }
        const point = rect && pagePoint({ x, y }, rect)
        if (!point) return
        if (!current.enabled) {
          if (current.blocked) current.nudge()
          return
        }
        if (!seenStill()) return
        const result = frameGesture(
          {
            x: x - rect.left,
            y: y - rect.top,
            dx: gesture.dx,
            dy: gesture.dy,
            ms: now - touch.current.at,
            afterTapMs:
              touch.current.lastTap && Math.hypot(x - touch.current.lastX, y - touch.current.lastY) <= 20
                ? now - touch.current.lastTap
                : null,
          },
          { width: rect.width, aspect: rect.width / rect.height, pageWidth },
        )
        touch.current.lastTap = result.kind === 'click' && result.button === 'left' ? now : 0
        touch.current.lastX = x
        touch.current.lastY = y
        tapped.current = point
        current.mark(x, y)
        current.input(result, page, touch.current.probe)
      },
    }),
  ).current
  const computer = store.computers.find((entry) => entry.id === chat.computerId)
  const host = computer?.name
  const selectTab = (id: string) => {
    setSelected(id)
    setDraft(null)
    setNewTab(false)
    setOwned(null)
    setFrame('')
    setObservation(null)
    setPanel(null)
  }
  const startNewTab = () => {
    setPanel(null)
    setNewTab(true)
    setDraft(null)
    setProfile(undefined)
    setOwned(null)
    setFrame('')
    setDialog(null)
  }
  const searchEngine = store.drafts?.[SEARCH_KEY] || SEARCH_ENGINES[0].id
  const searchCustom = store.drafts?.[SEARCH_CUSTOM_KEY] ?? ''
  const searchTemplate = searchTemplateFrom(searchEngine, searchCustom)
  /** A tab the person opens is theirs: it starts under their control, listed at once rather than after the next poll. */
  const openHostTab = (url: string, as = profile) =>
    void act(async () => {
      const result = await invoke(chat.computerId, 'hostBrowser.open', chat.taskId!, url, as)
      setTabs((list) => [...list.filter((entry) => entry.id !== result.tab.id), result.tab])
      setSelected(result.tab.id)
      setOwned(result.tab.generation)
      setNewTab(false)
      setDraft(null)
    })
  /** The tab closed most recently in this thread, opened again with the profile its sign-ins came from. */
  const reopenClosed = () => {
    const page = chat.taskId ? takeClosedTab(chat.computerId, chat.taskId) : undefined
    if (!page) return startNewTab()
    setPanel(null)
    void act(async () => {
      const result = await invoke(chat.computerId, 'hostBrowser.open', chat.taskId!, page.url, page.profileId)
      setTabs((list) => [...list.filter((entry) => entry.id !== result.tab.id), result.tab])
      setSelected(result.tab.id)
      setOwned(result.tab.generation)
      setNewTab(false)
      setDraft(null)
    })
  }
  const opening = useRef<string | null>(null)
  useEffect(() => {
    if (!openUrl || opening.current === openUrl || !allowed()) return
    opening.current = openUrl
    openHostTab(openUrl)
    onOpened?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the URL asked for; `openHostTab` reads current state
  }, [openUrl])
  const openAddress = (value: string) => {
    // A submit retained from before an access change does nothing, here as for host actions.
    if (!hostReady()) return
    const url = addressFrom(value, searchTemplate)
    if (!url || !chat.taskId) {
      setDraft(null)
      return
    }
    // A new page the phone can reach itself, such as a website or a search, opens in this phone's own browser. A page
    // on the host's localhost stays on the host, where it runs.
    const reachable = computer ? phoneBrowserUrl(url, computer.address) : null
    if (!tab && reachable && new URL(reachable).host === new URL(url).host) {
      setPhonePage({ url: reachable })
      setNewTab(false)
      setDraft(null)
      return
    }
    if (tab)
      void act(async () => {
        await invoke(chat.computerId, 'hostBrowser.navigate', chat.taskId!, tab.id, url)
        setDraft(null)
      })
    else openHostTab(url)
  }
  const submitAddress = () => openAddress(draft ?? '')
  const toggleControl = () =>
    tab &&
    void act(async () => {
      const next = await invoke(
        chat.computerId,
        controlled ? 'hostBrowser.release' : 'hostBrowser.take',
        chat.taskId!,
        tab.id,
      )
      // Shown from this answer: the list read before it would still say this phone has, or lacks, control.
      setTabs((list) => list.map((entry) => (entry.id === next.id ? next : entry)))
      setOwned(controlled ? null : next.generation)
    })
  // Zoom and appearance stay with the tab for everyone who views it; the host answers with the updated tab.
  const adjust = (change: BrowserTabAdjust) =>
    tab &&
    void act(async () => {
      const next = await invoke(chat.computerId, 'hostBrowser.adjust', chat.taskId!, tab.id, change)
      setTabs((list) => list.map((entry) => (entry.id === next.id ? next : entry)))
    })
  // Upload needs the page's file fields as they are now, so they are read each time it opens.
  const openUpload = () => {
    setObservation(null)
    setPanel('upload')
    if (!tab) return
    void act(async () =>
      setObservation(await readSettled(() => invoke(chat.computerId, 'hostBrowser.read', chat.taskId!, tab.id))),
    )
  }
  const phoneUrl = tab && computer ? phoneBrowserUrl(tab.url, computer.address) : null
  const fileInputs = observation?.elements.filter((element) => element.type === 'file') ?? []
  const MENU_ITEMS: Record<ReturnType<typeof browserMenu>[number], Omit<ViewerMenuItem, 'key'>> = {
    forward: {
      title: t('Forward'),
      icon: ChevronRight,
      disabled: busy,
      onPress: () =>
        tab && void act(() => invoke(chat.computerId, 'hostBrowser.history', chat.taskId!, tab.id, 'forward')),
    },
    keys: { title: t('Keys and shortcuts'), icon: Command, onPress: () => setPanel('keys') },
    paste: {
      title: t('Paste'),
      icon: ClipboardPaste,
      onPress: () =>
        void act(async () => {
          const value = (await Clipboard.getStringAsync()).slice(0, 2000)
          if (!value) throw new Error(t('The clipboard is empty.'))
          if (!inputQueue.current) throw new Error(t('Take over to continue.'))
          await inputQueue.current.push({ kind: 'text', text: value })
        }),
    },
    hardReload: {
      title: t('Hard reload'),
      icon: RefreshCcwDot,
      onPress: () => adjust({ hardReload: true }),
    },
    display: {
      title: tab?.zoom ? `${t('Display')} (${Math.round(tab.zoom * 100)}%)` : t('Display'),
      icon: SunMoon,
      onPress: () => setPanel('display'),
    },
    newTab: { title: t('New tab'), icon: Plus, onPress: startNewTab },
    searchEngine: { title: t('Search engine'), icon: Search, onPress: () => setPanel('search') },
    openOnPhone: {
      title: t('Open on this device'),
      icon: Smartphone,
      onPress: () => {
        if (!tab || !phoneUrl) return
        if (!isHostLoopbackPage(tab.url)) return setPhonePage({ url: phoneUrl, fromTab: tab })
        void act(async () => {
          const forward = await invoke(chat.computerId, 'hostBrowser.phoneForward', tab.url)
          const url = computer ? phoneForwardUrl(computer.address, forward.port, forward.openPath) : null
          if (!url) {
            void invoke(chat.computerId, 'hostBrowser.phoneForwardClose', forward.id).catch(() => {})
            throw new Error(t('This device reaches the host through a tunnel, so the page cannot open here.'))
          }
          setPhonePage({ url, forward, fromTab: tab })
        })
      },
    },
    upload: {
      title: t('Upload a file'),
      icon: Upload,
      onPress: openUpload,
    },
    downloads: { title: t('Downloads'), icon: Download, onPress: () => setPanel('downloads') },
    closeTab: {
      title: t('Close tab'),
      icon: X,
      destructive: true,
      disabled: busy || !chat.taskId,
      onPress: () => {
        if (!tab) return
        const performClose = () =>
          void act(async () => {
            await invoke(chat.computerId, 'hostBrowser.close', chat.taskId!, tab.id)
            rememberClosedTabs(chat.computerId, chat.taskId!, [tab])
            selectTab('')
          })
        if (tab.controller === 'agent') {
          Alert.alert(
            t('Close tab while the agent is using it?'),
            t('The agent is currently using this browser tab. Closing it may interrupt what it is doing.'),
            [
              { text: t('Cancel'), style: 'cancel' },
              { text: t('Close tab'), style: 'destructive', onPress: performClose },
            ],
          )
          return
        }
        performClose()
      },
    },
  }
  const menuItems = browserMenu({
    hasTab: !!tab,
    own: usable,
    hostManaged,
    phonePage: !!phoneUrl,
  }).map((key) => ({
    key,
    ...MENU_ITEMS[key],
  }))
  if (viewOnly)
    return (
      <View style={{ flex: 1 }}>
        <ViewerHeader title={t('Browser')} subtitle={host} closeLabel={t('Close browser')} onClose={onClose} />
        <View style={{ padding: space.l }}>
          <T tone="text2">{VIEW_ONLY_BROWSER_NOTICE[store.language]}</T>
        </View>
      </View>
    )
  if (phonePage)
    return (
      <PhoneBrowser
        url={phonePage.url}
        forward={phonePage.forward}
        searchTemplate={searchTemplate}
        onClose={() => setPhonePage(null)}
        onOpenOnHost={
          chat.taskId
            ? (url) => {
                const from = phonePage.fromTab
                setPhonePage(null)
                if (!from || !tabs.some((entry) => entry.id === from.id)) return openHostTab(url)
                // Back to the tab it came from, as the person's tab: no new tab, and a page that moved on the phone
                // moves there too (the host's own localhost address again, if the phone went through a forward).
                const address = new URL(url)
                if (phonePage.forward && address.host === new URL(phonePage.url).host)
                  address.host = new URL(from.url).host
                selectTab(from.id)
                void act(async () => {
                  const taken = await invoke(chat.computerId, 'hostBrowser.take', chat.taskId!, from.id)
                  setOwned(taken.generation)
                  if (url !== phonePage.url)
                    await invoke(chat.computerId, 'hostBrowser.navigate', chat.taskId!, from.id, address.href)
                })
              }
            : undefined
        }
      />
    )
  const editable = steers || !tab
  // The domain stands in for the address until the person edits it or types one.
  const showDomain = !addressFocused && draft === null && !!addressLabel(tab?.url)
  const message = error || screenError || frameError
  // Someone else having the page is what the control bar says; it is not a second message.
  const problem = message && !isControlRefusal(message) ? viewerProblem(message) : null
  const runNext = (next: BrowserNextStep) => {
    const again = failed?.again
    setError('')
    if (next === 'reopen') {
      // A tab still in the list lost only its page: its address opens again, not the tab closed before it.
      if (tab?.url) return openHostTab(tab.url, tab.profileId)
      return reopenClosed()
    }
    if (next === 'reload' && tab)
      return void act(() => invoke(chat.computerId, 'hostBrowser.history', chat.taskId!, tab.id, 'reload'))
    setScreenError('')
    setFrameError('')
    if ((next === 'retry' || next === 'setup') && again) return again()
    setAttempt((value) => value + 1)
  }
  return (
    <View style={{ flex: 1 }}>
      {/* One toolbar row, so the page keeps the height: the page's title and where it runs are in the menu. */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          paddingHorizontal: space.s,
          paddingVertical: space.xs + 2,
          backgroundColor: theme.window,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.line2,
        }}
      >
        <ControlPill icon={X} label={t('Close browser')} size={TOOLBAR_PILL} solid onPress={onClose} />
        <ControlPill
          icon={ChevronLeft}
          label={t('Back')}
          size={TOOLBAR_PILL}
          solid
          disabled={!steers || busy}
          onPress={() =>
            tab && void act(() => invoke(chat.computerId, 'hostBrowser.history', chat.taskId!, tab.id, 'back'))
          }
        />
        <View
          style={{
            flex: 1,
            minWidth: 0,
            height: TOOLBAR_PILL,
            flexDirection: 'row',
            alignItems: 'center',
            borderRadius: radius.full,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: addressFocused ? theme.accent : theme.line2,
            backgroundColor: theme.raised2,
          }}
        >
          <TextInput
            ref={addressField}
            accessibilityLabel={t('Address')}
            value={draft ?? tab?.url ?? ''}
            onChangeText={setDraft}
            onFocus={() => setAddressFocused(true)}
            onBlur={() => {
              setAddressFocused(false)
              // A typed address is a draft and stays until it is opened or the tab changes; an empty one cancels.
              if (!draftValue.current?.trim()) setDraft(null)
            }}
            onSubmitEditing={submitAddress}
            editable={editable}
            placeholder={showDomain ? '' : t('Search or enter a web address')}
            placeholderTextColor={theme.text3}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType={Platform.OS === 'ios' ? 'web-search' : 'url'}
            returnKeyType="go"
            selectTextOnFocus
            numberOfLines={1}
            style={{
              flex: 1,
              minWidth: 0,
              height: '100%',
              paddingLeft: space.m,
              paddingRight: showDomain ? 0 : space.m,
              // The whole address stays in the field, so a tap selects all of it; until then the domain is drawn over it.
              color: showDomain ? 'transparent' : editable ? theme.text : theme.text2,
              fontSize: font.control,
            }}
          />
          {showDomain ? (
            <View
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{ position: 'absolute', left: space.m, right: TOOLBAR_PILL, alignItems: 'center' }}
            >
              <T size={font.control} tone={editable ? 'text' : 'text2'} numberOfLines={1}>
                {addressLabel(tab?.url)}
              </T>
            </View>
          ) : null}
          {showDomain ? (
            <IconButton
              icon={RotateCw}
              label={t('Reload')}
              size={TOOLBAR_PILL - 4}
              disabled={!steers || busy}
              onPress={() =>
                tab && void act(() => invoke(chat.computerId, 'hostBrowser.history', chat.taskId!, tab.id, 'reload'))
              }
            />
          ) : null}
        </View>
        <ControlPill
          icon={Globe}
          badge={String(Math.max(tabs.length, 1))}
          label={t('Tabs')}
          size={TOOLBAR_PILL}
          solid
          onPress={() => setPanel('tabs')}
        />
        <ControlPill
          pillRef={menu.anchor}
          icon={Ellipsis}
          label={t('Browser options')}
          size={TOOLBAR_PILL}
          solid
          onPress={menu.open}
        />
      </View>
      {tab ? (
        <ControlBar
          bar={bar}
          turn={turn}
          nudged={nudged}
          disabled={busy || !active}
          t={t}
          onTake={toggleControl}
          onRelease={toggleControl}
        />
      ) : null}
      {!browserAllowed && tab ? (
        <ViewerBanner>
          <PermissionNeeded computerId={chat.computerId} permission="browser" />
        </ViewerBanner>
      ) : null}
      {problem ? (
        <ViewerBanner tone="bad" onDismiss={error ? () => setError('') : undefined} dismissLabel={t('Dismiss')}>
          <T size={font.control}>{t(problem.text, problem.values)}</T>
          <RequestPermission computerId={chat.computerId} message={message} />
          {problem.next ? (
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
              <Button
                kind="secondary"
                title={t(BROWSER_NEXT_STEP_LABEL[problem.next])}
                disabled={busy || !online}
                onPress={() => runNext(problem.next!)}
              />
            </View>
          ) : null}
        </ViewerBanner>
      ) : reduced ? (
        <T
          tone="text2"
          size={font.caption}
          numberOfLines={1}
          style={{ paddingHorizontal: space.l, paddingBottom: space.xs }}
        >
          {t('Lower quality while the page is busy')}
        </T>
      ) : null}
      {dialog && tab ? (
        <ViewerBanner tone="need">
          <T>{dialog.message}</T>
          {dialog.type === 'prompt' && controlled ? (
            <TextField
              accessibilityLabel={t('Website dialog answer')}
              value={dialogText}
              onChangeText={setDialogText}
            />
          ) : null}
          {driving ? (
            <View style={{ flexDirection: 'row', gap: space.s, justifyContent: 'flex-end' }}>
              {[false, true].map((accept) => (
                <Button
                  key={String(accept)}
                  kind={accept ? 'primary' : 'ghost'}
                  title={accept ? t('OK') : t('Cancel')}
                  disabled={busy}
                  onPress={() =>
                    void act(() =>
                      invoke(
                        chat.computerId,
                        'hostBrowser.answerDialog',
                        chat.taskId!,
                        tab.id,
                        dialog.id,
                        accept,
                        dialogText,
                      ),
                    )
                  }
                />
              ))}
            </View>
          ) : (
            <T tone="text2" size={font.caption}>
              {t(CONTROL_FIRST.dialog)}
            </T>
          )}
        </ViewerBanner>
      ) : null}
      <View
        style={{ flex: 1, overflow: 'hidden', backgroundColor: theme.surface }}
        onLayout={(event) => setArea(event.nativeEvent.layout)}
      >
        {frame && placed ? (
          <>
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: placed.left,
                top: placed.top,
                width: placed.width,
                height: placed.height,
              }}
            >
              <SmoothImage
                pointerEvents="none"
                uri={frame}
                fit="contain"
                live
                style={{ width: '100%', height: '100%' }}
              />
              {state === 'agent' ? <AgentOutline /> : null}
              <AgentPointerLayer pointer={tab?.pointer ?? null} size={placed} />
            </View>
            {/* One native hit target over the whole area: image descendants must never change touch coordinates. */}
            <View
              {...pan.panHandlers}
              accessible
              accessibilityRole="image"
              accessibilityLabel={t('Browser page on the execution host')}
              accessibilityHint={
                usable
                  ? t(
                      tab?.canDrag
                        ? 'Tap to click, hold to right-click, drag to scroll, hold then drag to move, pinch to zoom'
                        : 'Tap to click, hold to right-click, drag to scroll, pinch to zoom',
                    )
                  : t('Pinch to zoom')
              }
              pointerEvents="box-only"
              collapsable={false}
              style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}
            />
            {taps.marks}
            {zoomed ? (
              <View style={{ position: 'absolute', right: space.m, bottom: space.m }}>
                <ControlPill
                  icon={Minimize2}
                  label={t('Fit screen')}
                  size={TOOLBAR_PILL}
                  solid
                  onPress={() => setView(null)}
                />
              </View>
            ) : null}
          </>
        ) : listed && !tab && !busy && chat.taskId ? (
          <BrowserStart
            chat={chat}
            hostName={host ?? t('this host')}
            profileId={profile}
            onProfile={setProfile}
            onOpen={openAddress}
          />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.m }}>
            <Globe size={32} color={theme.text2} strokeWidth={1.5} />
            <T tone="text2" style={{ textAlign: 'center' }}>
              {busy ? t('Opening page…') : tab ? '' : t('Loading…')}
            </T>
            <T tone="text2" size={font.caption} style={{ textAlign: 'center' }}>
              {t('Browser runs on the selected execution host. Sign-ins stay there.')}
            </T>
          </View>
        )}
      </View>
      {own && tab ? (
        // Docked under the page, so it rides above the phone keyboard and never covers the page itself.
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.s,
            paddingHorizontal: space.s,
            paddingTop: space.xs + 2,
            paddingBottom: typing || addressFocused ? space.xs + 2 : Math.max(insets.bottom, space.xs + 2),
            backgroundColor: theme.window,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: theme.line2,
          }}
        >
          <ControlPill
            icon={KeyboardIcon}
            label={typing ? t('Hide keyboard') : t('Show keyboard')}
            selected={typing}
            size={TOOLBAR_PILL}
            solid
            onPress={() => (typing ? keyboard.current?.close() : keyboard.current?.open())}
          />
          <ControlPill
            icon={Command}
            label={t('Keys and shortcuts')}
            size={TOOLBAR_PILL}
            solid
            onPress={() => setPanel('keys')}
          />
          <ControlPill
            icon={ClipboardPaste}
            label={t('Paste')}
            size={TOOLBAR_PILL}
            solid
            disabled={busy}
            onPress={MENU_ITEMS.paste.onPress}
          />
          <T tone="text2" size={font.caption} numberOfLines={1} style={{ flex: 1, textAlign: 'right' }}>
            {typing ? t('Typing into the website') : ''}
          </T>
        </View>
      ) : null}
      {/* Mounted while a press can take the tab, so the first tap on a field already raises the keyboard. */}
      {driving ? (
        <RemoteKeyboard
          handle={keyboard}
          label={t('Typing into the website')}
          onFocusChange={setTyping}
          onKeys={typeKeys}
        />
      ) : null}
      <ViewerMenu
        at={menu.at}
        onClose={menu.close}
        items={menuItems}
        label={t('Close menu')}
        header={
          tab
            ? {
                title: tabTitle(tab, t),
                detail: [host, t(profileLabel(tab.profileId))].filter(Boolean).join(' · '),
              }
            : undefined
        }
      />
      {/* Keys a phone keyboard lacks, and everyday shortcuts; the sheet stays open for several presses in a row. */}
      <Sheet open={panel === 'keys' && own} onClose={() => setPanel(null)} title={t('Keys and shortcuts')}>
        {(
          [
            ['Keys', SHORTCUTS.keys],
            ['Shortcuts', SHORTCUTS.shortcuts],
          ] as const
        ).map(([heading, entries]) => (
          <View key={heading} style={{ paddingHorizontal: space.l, paddingBottom: space.m, gap: space.s }}>
            <T tone="text2" size={font.caption} weight="600">
              {t(heading)}
            </T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
              {entries.map((entry) => (
                <Button key={entry.id} kind="secondary" title={t(entry.label)} onPress={() => input(entry.input)} />
              ))}
            </View>
          </View>
        ))}
      </Sheet>
      <Sheet open={panel === 'search'} onClose={() => setPanel(null)} title={t('Search engine')}>
        <SheetGroup>
          {SEARCH_ENGINES.map((entry) => (
            <SheetOption
              key={entry.id}
              icon={Search}
              title={entry.name}
              selected={searchEngine === entry.id}
              onPress={() => store.setDraft(SEARCH_KEY, entry.id)}
            />
          ))}
          <SheetOption
            icon={Globe}
            title={t('Custom address')}
            selected={searchEngine === CUSTOM_SEARCH}
            onPress={() => store.setDraft(SEARCH_KEY, CUSTOM_SEARCH)}
          />
        </SheetGroup>
        {searchEngine === CUSTOM_SEARCH ? (
          <View style={{ paddingHorizontal: space.l, gap: space.s }}>
            <TextField
              accessibilityLabel={t('Custom search address')}
              value={searchCustom}
              onChangeText={(value) => store.setDraft(SEARCH_CUSTOM_KEY, value.trim())}
              placeholder="https://example.com/search?q=%s"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
            <T tone="text2" size={font.caption}>
              {validSearchTemplate(searchCustom)
                ? t('Searches use this address.')
                : t('Use a web address with %s where the search words go. DuckDuckGo is used until then.')}
            </T>
          </View>
        ) : null}
      </Sheet>
      <PickSheet open={panel === 'tabs'} onClose={() => setPanel(null)} title={t('Tabs')}>
        {tabs.length ? (
          <SheetGroup>
            {tabs.map((entry) => (
              <SheetOption
                key={entry.id}
                icon={Globe}
                title={tabTitle(entry, t)}
                help={`${entry.url}${entry.controller === 'agent' ? ` · ${t('Agent')}` : ''}`}
                selected={entry.id === tab?.id}
                onPress={() => selectTab(entry.id)}
              />
            ))}
          </SheetGroup>
        ) : (
          <T tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
            {t('No browser tabs in this thread.')}
          </T>
        )}
        <SheetGroup>
          <SheetOption icon={Plus} title={t('New tab')} onPress={startNewTab} />
          {chat.taskId && hasClosedTab(chat.computerId, chat.taskId) ? (
            <SheetOption icon={RotateCcw} title={t('Reopen closed tab')} disabled={busy} onPress={reopenClosed} />
          ) : null}
        </SheetGroup>
      </PickSheet>
      <Sheet open={panel === 'display'} onClose={() => setPanel(null)} title={t('Display')}>
        {hostManaged ? (
          <SheetPanelGroup title={t('Layout')}>
            <Segmented
              value={phoneLayout ? 'phone' : 'desktop'}
              onChange={(next) => store.setDraft(LAYOUT_KEY, next === 'desktop' ? 'desktop' : '')}
              options={[
                { key: 'phone', label: t('Phone') },
                { key: 'desktop', label: t('Desktop') },
              ]}
            />
            {controlled ? null : (
              <T tone="text2" size={font.caption}>
                {t('Applies while you control the page.')}
              </T>
            )}
          </SheetPanelGroup>
        ) : null}
        <SheetPanelGroup title={t('Appearance')}>
          <Segmented
            value={tab?.colorScheme ?? 'system'}
            onChange={(colorScheme) => adjust({ colorScheme })}
            options={[
              { key: 'system', label: t('System') },
              { key: 'light', label: t('Light') },
              { key: 'dark', label: t('Dark') },
            ]}
          />
        </SheetPanelGroup>
        <SheetPanelGroup title={t('Zoom')}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <ControlPill
              icon={Minus}
              label={t('Zoom out')}
              disabled={busy || (tab?.zoom ?? 1) <= 0.5}
              onPress={() => adjust({ zoom: zoomStep(tab?.zoom ?? 1, -1) })}
            />
            <Button
              kind="ghost"
              accessibilityLabel={t('Actual size')}
              title={`${Math.round((tab?.zoom ?? 1) * 100)}%`}
              onPress={() => adjust({ zoom: 1 })}
              style={{ flex: 1 }}
            />
            <ControlPill
              icon={Plus}
              label={t('Zoom in')}
              disabled={busy || (tab?.zoom ?? 1) >= 3}
              onPress={() => adjust({ zoom: zoomStep(tab?.zoom ?? 1, 1) })}
            />
          </View>
        </SheetPanelGroup>
        <SheetGroup footer={t('Clears saved page files only. Sign-ins and cookies stay.')}>
          <SheetOption
            icon={Trash2}
            title={t('Clear cache')}
            disabled={busy}
            onPress={() => adjust({ clearCache: true })}
          />
        </SheetGroup>
      </Sheet>
      <Sheet open={panel === 'upload'} onClose={() => setPanel(null)} title={t('Upload a file')}>
        <View style={{ paddingHorizontal: space.l, gap: space.s }}>
          <TextField
            accessibilityLabel={t('Upload from workspace path')}
            value={uploadPath}
            maxLength={4000}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setUploadPath}
            placeholder={t('Workspace file path (up to 8 MiB)')}
          />
          {fileInputs.length ? null : (
            <T tone="text2">{busy ? t('Reading the page…') : observation ? t('This page has no file field.') : ''}</T>
          )}
          {observation && tab
            ? fileInputs.map((element) => (
                <Button
                  key={element.ref}
                  title={`${t('Upload')} · ${element.name || t('Website file input')}`}
                  disabled={busy || !uploadPath || !own}
                  onPress={() =>
                    void act(async () => {
                      const result = await invoke(
                        chat.computerId,
                        'hostBrowser.upload',
                        chat.taskId!,
                        tab.id,
                        tab.generation,
                        observation.snapshot,
                        element.ref,
                        uploadPath,
                      )
                      if (!result.ok) throw new Error(result.reason ?? 'Read the page again before uploading.')
                      setObservation(null)
                      setUploadPath('')
                      setPanel(null)
                    })
                  }
                />
              ))
            : null}
        </View>
      </Sheet>
      <Sheet open={downloadsOpen} onClose={() => setPanel(null)} title={t('Downloads')}>
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          <T tone="text2" size={font.caption}>
            {t(
              'Downloads stay on the execution host. Save to a new file path in the workspace. Existing files are never overwritten.',
            )}
          </T>
          <Button
            kind="secondary"
            title={t('Allow next download')}
            disabled={!own || busy || !tab}
            onPress={() =>
              tab && void act(() => invoke(chat.computerId, 'hostBrowser.allowDownload', chat.taskId!, tab.id))
            }
          />
          {bar.action === 'take' ? (
            <T tone="text2" size={font.caption}>
              {t(CONTROL_FIRST.download)}
            </T>
          ) : null}
          {downloads.map((entry) => (
            <View key={entry.id} style={{ gap: space.s }}>
              <T>
                {entry.name} · {t(entry.state)} · {Math.ceil(entry.received / 1024)} KiB
              </T>
              {entry.state === 'completed' && (
                <>
                  <TextField
                    accessibilityLabel={t('Save to workspace path')}
                    value={paths[entry.id] ?? entry.name}
                    maxLength={4000}
                    autoCapitalize="none"
                    autoCorrect={false}
                    onChangeText={(value) => setPaths((paths) => ({ ...paths, [entry.id]: value }))}
                  />
                  <Button
                    title={t('Save')}
                    disabled={busy}
                    onPress={() =>
                      void act(async () => {
                        await invoke(
                          chat.computerId,
                          'hostBrowser.saveDownload',
                          chat.taskId!,
                          entry.id,
                          paths[entry.id] ?? entry.name,
                        )
                        setError(t('Saved to the thread workspace.'))
                      })
                    }
                  />
                </>
              )}
              <Button
                kind="ghost"
                title={entry.state === 'progressing' ? t('Cancel') : t('Remove')}
                disabled={busy}
                onPress={() =>
                  void act(() => invoke(chat.computerId, 'hostBrowser.cancelDownload', chat.taskId!, entry.id))
                }
              />
            </View>
          ))}
        </View>
      </Sheet>
    </View>
  )
}
