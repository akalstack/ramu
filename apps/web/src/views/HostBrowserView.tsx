import {
  BrowserViewerInput,
  browserControlNotice,
  QuietReads,
  readSettled,
  watchBrowserFrames,
} from '@ramu/shared/browserLiveViewer'
import {
  BROWSER_NEXT_STEP_LABEL,
  browserViewerProblem,
  isControlRefusal,
  isReplacedLoad,
  loadedSince,
  type BrowserNextStep,
  type FailedBrowserAction,
} from '@ramu/shared/browserViewerProblem'
import { ControlBar, useControlNudge } from './ControlBar'
import { CONTROL_FIRST, controlBar, controlHolder, turnOpen } from '@ramu/shared/control/status'
import { BlankTabChip, BrowserTabChip, type BrowserTabActions } from './BrowserTabChip'
import { BrowserStart } from './BrowserStart'
import { focusAddress } from './browserStartFocus'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Keyboard, Plus, RotateCw, Upload, X } from '@/icons'
import { LoadingIcon } from '@/components/loading-icon'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import type {
  BrowserDialog,
  BrowserHumanInput,
  BrowserInputModifier,
  BrowserLayout,
  BrowserScreenshot,
  BrowserPageSnapshot,
} from '@ramu/shared/browserBridge'
import { BROWSER_INPUT_KEY, browserShortcuts } from '@ramu/shared/browserBridge'
import type { ViewDescriptor } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { afterMenuCloses, Dialog, Dropdown } from '../Menu'
import { AddressField, backButton, BarMenu, toolButton, useBarLayout, type ToolItem } from './BrowserBar'
import { NAVIGATES, type BarTool } from '../lib/browserBar'
import { useHost, useHostConnection } from '../workspace/HostProvider'
import { statusText } from '../workspace/computers'
import { useWorkspaceTask } from '../workspace/workspace'
import { useAppSettings } from '../settings/AppSettings'
import { t } from '../i18n'
import { errorText, isOlderServiceError } from '../lib/errors'
import { OlderRamuNote } from '@/components/older-ramu-note'
import { notifyError } from '../chat/Notifications'
import { addressFrom, isHostLoopbackPage } from '@ramu/shared/browserLinks'
import { ramu } from '../ipc'
import { useSearchEngine } from './searchEngine'
import { takeBrowserNavigation, onBrowserNavigation } from './browserNavigation'
import { takeWantedTab, onWantedTab, NEW_TAB } from './browserPane'
import { HostBrowserDownloads } from './HostBrowserDownloads'
import { useScreenZoom, useTapMarks } from '../chat/screenZoom'
import { AgentOutline, AgentPointerLayer } from '../chat/AgentPointer'
import { onHostEvent } from '../workspace/workspace'
import { hasClosedTab, rememberClosedTabs, takeClosedTab } from '@ramu/shared/closedBrowserTabs'
import { PermissionNeeded, useMayUse } from '../settings/DevicePermissions'
import { refusedPermission, type DevicePermission } from '@ramu/shared/devicePermissions'

const MAC = navigator.platform.toUpperCase().includes('MAC')
/** How far a pressed pointer travels before it is a drag, in this window's pixels. */
const DRAG_SLOP = 5
/** Shortcuts that edit the page: select all, copy, cut, undo, redo, and word or line jumps with the arrows. */
const SHORTCUTS = browserShortcuts()
const PAGE_SHORTCUTS = /^([acxzy]|Arrow(Up|Down|Left|Right)|Backspace|Delete|Home|End)$/

/**
 * Whether the host's Ramu is too old for this: it has no browser to show, none for viewing from here, or none for a
 * repository's own panel, which it takes for a thread it does not know.
 */
const needsNewerHost = (error: unknown) =>
  isOlderServiceError(error) ||
  /^(Update this host for remote browser viewing|Unknown thread (project|worktree):)/.test(errorText(error))

/** Live compositor frames over the authenticated host connection. Native desktop tabs use BrowserView directly. */
export function HostBrowserView({
  taskId,
  view,
  visible,
}: {
  taskId: string
  view: Extract<ViewDescriptor, { kind: 'browser' }>
  visible: boolean
}) {
  const host = useHost()
  const { name: hostName, connecting } = useHostConnection()
  // Nothing is read or sent meanwhile; the reads start by themselves once it is back.
  const away = !host.isLocal && !!host.status && host.status !== 'connected'
  const { viewOnly, canWrite } = useHostWriteAccess()
  const { preferences } = useAppSettings()
  const search = useSearchEngine()
  const [tabs, setTabs] = useState<BrowserTabInfo[]>([])
  const [selected, setSelected] = useState(view.tabId ?? '')
  const [image, setImage] = useState<BrowserScreenshot | null>(null)
  const [owned, setOwned] = useState<number | null>(null)
  const [address, setAddress] = useState(view.url ?? '')
  const [dialog, setDialog] = useState<BrowserDialog | null>(null)
  const [dialogText, setDialogText] = useState('')
  const [observation, setObservation] = useState<BrowserPageSnapshot | null>(null)
  const [uploadPath, setUploadPath] = useState('')
  const [uploadRef, setUploadRef] = useState('')
  useEffect(() => {
    setImage(null)
    setDialog(null)
    setDialogText('')
    setObservation(null)
    setUploadPath('')
    setUploadRef('')
  }, [selected])
  const [failed, setFailed] = useState<FailedBrowserAction | null>(null)
  const error = failed?.error ?? ''
  const setError = useCallback((error: string) => setFailed(error ? { error } : null), [])
  const failedNow = useRef(failed)
  failedNow.current = failed
  // Why the page cannot be shown, which the next read clears. An action's own error stays above until the next action:
  // the page read every few hundred milliseconds cleared it before it could be read.
  const [screenError, setScreenError] = useState('')
  const [needed, setNeeded] = useState<DevicePermission | null>(null)
  const [older, setOlder] = useState(false)
  const mayControl = useMayUse('browser')
  const [frameError, setFrameError] = useState('')
  // Live frames were too heavy for this page, so it is shown from slower screenshots for now.
  const [reduced, setReduced] = useState(false)
  // Retry and Reconnect start the page reads and the frame stream over.
  const [attempt, setAttempt] = useState(0)
  const [frameReady, setFrameReady] = useState(false)
  const [foreground, setForeground] = useState(!document.hidden)
  const inputQueue = useRef<BrowserViewerInput | null>(null)
  const [busy, setBusy] = useState(false)
  const [listed, setListed] = useState(false)
  const [opening, setOpening] = useState(false)
  const [confirmClose, setConfirmClose] = useState<{ entries: BrowserTabInfo[]; keep?: BrowserTabInfo } | null>(null)
  const editing = useRef(false)
  const addressEdited = useRef(false)
  const invokeHost = host.invoke
  // A tab just asked for has no page: nothing runs for it until it has an address.
  const tab = selected === NEW_TAB ? undefined : (tabs.find((tab) => tab.id === selected) ?? tabs[0])
  const tabId = tab?.id
  const generation = tab?.generation
  const selectedRef = useRef(selected)
  selectedRef.current = selected
  const current = useRef(tab)
  current.current = tab
  // The host says whether a paired device is the one in control; this machine has no device id, so it goes by the generation this view took.
  const controlled =
    !viewOnly && !!tab && tab.controller === 'human' && (tab.controlledHere ?? tab.generation === owned) && !tab.paused
  const readyGeneration = useRef('')
  const controlKey = tab ? `${tab.id}:${tab.generation}` : ''
  if (tab?.inputReady) readyGeneration.current = controlKey
  const turn = turnOpen(useWorkspaceTask(host.id, taskId)?.status)
  const [nudged, nudge] = useControlNudge()
  const bar = controlBar({
    holder: tab ? controlHolder({ ...tab, controlledHere: tab.controlledHere ?? tab.generation === owned }) : 'free',
    thing: 'page',
    turn,
    mayUse: !viewOnly && mayControl,
    settling: controlled && readyGeneration.current !== controlKey,
    // A page that asks something first or cannot be shown may need the person to take it over.
    connecting: tab && !image && !dialog && !error && !screenError && !frameError ? 'Connecting…' : null,
    doing: tab?.doing,
  })
  // Control follows use: a page nobody uses takes this window's clicks and keys, and the host makes it the person's at
  // the first one. Looking at it takes nothing.
  const free = !viewOnly && !!tab?.free && mayControl
  const driving = controlled || free
  // The toolbar works without a picture: it is how a page that cannot be shown is left or loaded again.
  const steers =
    (free ||
      (controlled && readyGeneration.current === controlKey) ||
      (!viewOnly && mayControl && !!tab?.crashed && tab.controller === 'none')) &&
    visible &&
    foreground
  const own = steers && !tab?.crashed && frameReady
  const scope = `${host.id}:${taskId}`
  const latest = useRef(scope)
  latest.current = scope
  useEffect(() => {
    setListed(false)
    setOpening(false)
    setConfirmClose(null)
  }, [scope])
  const allowed = useCallback(() => latest.current === scope && canWrite(), [scope, canWrite])
  const act = async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
    if (!allowed()) return undefined
    setBusy(true)
    setError('')
    setNeeded(null)
    try {
      const result = await work()
      return allowed() ? result : undefined
    } catch (error) {
      if (latest.current === scope && !isReplacedLoad(errorText(error))) {
        setFailed({ error: errorText(error), again: () => void act(work) })
        setNeeded(refusedPermission(errorText(error)))
      }
      return undefined
    } finally {
      if (latest.current === scope) setBusy(false)
    }
  }
  const [picked, setPicked] = useState<string | null>(null)
  const profile = picked ?? preferences.agentBrowser?.defaultProfileId ?? 'default'
  const addressField = useRef<HTMLInputElement>(null)
  const barMenu = useRef<HTMLSpanElement>(null)
  const [downloadsOpen, setDownloadsOpen] = useState(false)
  const [downloadsWait, setDownloadsWait] = useState(false)
  /** Shows the start page as a tab; its first address opens in it. */
  const newTab = () => {
    if (!allowed()) return
    setSelected(NEW_TAB)
    setPicked(null)
    addressEdited.current = true
    setAddress('')
    setOwned(null)
    setImage(null)
    setError('')
    focusAddress(() => addressField.current)
  }
  const open = async (raw: string, fresh = false, as = profile) => {
    if (!allowed()) return
    const url = addressFrom(raw, search.template)
    if (!url) {
      setError('Enter a web address or something to search for.')
      return
    }
    if (tab && !fresh) {
      const next = await act(() => host.invoke('hostBrowser.navigate', taskId, tab.id, url))
      if (next) {
        setSelected(next.id)
        addressEdited.current = false
        setAddress(next.url)
        // The page is what is used next, so its address goes to rest.
        addressField.current?.blur()
      }
    } else {
      const result = await act(() => host.invoke('hostBrowser.open', taskId, url, as))
      if (result) {
        setPicked(null)
        setTabs((currentTabs) =>
          currentTabs.some((entry) => entry.id === result.tab.id) ? currentTabs : [...currentTabs, result.tab],
        )
        setSelected(result.tab.id)
        setOwned(result.tab.generation)
        addressEdited.current = false
        setAddress(result.tab.url)
        addressField.current?.blur()
      }
    }
  }
  const openAgain = useRef(open)
  openAgain.current = open
  // Closing or hiding the browser while in control hands the tab back to the thread's agent (or to its next run), so
  // nobody has to resume it later. Declared before the polling effect so this runs before its disconnect.
  const handBack = useRef({ controlled, tabId, host, taskId, allowed })
  handBack.current = { controlled, tabId, host, taskId, allowed }
  useEffect(() => {
    if (!visible) return
    return () => {
      const held = handBack.current
      if (held.controlled && held.tabId && held.allowed())
        void held.host.invoke('hostBrowser.release', held.taskId, held.tabId).catch(() => {})
    }
  }, [visible])
  useEffect(() => {
    if (!visible || !foreground || viewOnly) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    let requested = false
    const reads = new QuietReads()
    const poll = async () => {
      try {
        if (document.hidden || !allowed()) return
        const failure = failedNow.current
        const tabs = await host.invoke('hostBrowser.list', taskId)
        if (!active || !allowed()) return
        setTabs(tabs)
        // A page that has loaded since puts the failure behind it.
        if (
          failure &&
          loadedSince(
            failure,
            tabs.find((entry) => entry.id === current.current?.id),
          )
        )
          setFailed((now) => (now === failure ? null : now))
        setListed(true)
        const wanted = takeWantedTab(view.id)
        if (wanted && wanted !== NEW_TAB) {
          setSelected(wanted)
          selectedRef.current = wanted
          current.current = tabs.find((entry) => entry.id === wanted)
          // What was typed belonged to the tab left, as when another tab is chosen in the strip.
          addressEdited.current = false
        }
        if (wanted === NEW_TAB) {
          setSelected(NEW_TAB)
          selectedRef.current = NEW_TAB
          addressEdited.current = true
          setAddress('')
          current.current = undefined
          setOwned(null)
          setImage(null)
        }
        const navigation = takeBrowserNavigation(view.id, taskId)
        if (navigation) {
          setOpening(true)
          try {
            const result = await host.invoke(
              'hostBrowser.open',
              taskId,
              navigation,
              preferences.agentBrowser?.defaultProfileId,
            )
            if (!active || !allowed()) return
            setTabs((currentTabs) =>
              currentTabs.some((entry) => entry.id === result.tab.id) ? currentTabs : [...currentTabs, result.tab],
            )
            setSelected(result.tab.id)
            setAddress(result.tab.url)
            setOwned(result.tab.generation)
          } catch (error) {
            if (latest.current !== scope || isReplacedLoad(errorText(error))) return
            // The address stays in a tab of its own: the next look at the tabs would clear a read's message unread.
            setSelected(NEW_TAB)
            selectedRef.current = NEW_TAB
            current.current = undefined
            addressEdited.current = true
            setAddress(navigation)
            setFailed({ error: errorText(error), again: () => void openAgain.current(navigation, true) })
          } finally {
            // A host that dropped meanwhile ended these reads, not the pane.
            if (latest.current === scope) setOpening(false)
          }
        }
        const tab =
          selectedRef.current === NEW_TAB
            ? undefined
            : (tabs.find((tab) => tab.id === current.current?.id) ??
              tabs.find((tab) => tab.id === selectedRef.current) ??
              tabs[0])
        if (tab) {
          if (!editing.current && !addressEdited.current) setAddress(tab.url)
          const dialog = await host.invoke('hostBrowser.dialog', taskId, tab.id)
          if (!active || !allowed()) return
          setDialog((previous) => {
            if (previous?.id !== dialog?.id) setDialogText('')
            return dialog
          })
        } else setImage(null)
        reads.worked()
        setScreenError('')
        setNeeded(null)
        setOlder(false)
      } catch (error) {
        if (!active) return
        const permission = refusedPermission(errorText(error))
        if (permission) setNeeded(permission)
        else if (needsNewerHost(error)) setOlder(true)
        else if (reads.failed()) setScreenError(errorText(error))
      } finally {
        requested = false
        if (active && allowed())
          timer = setTimeout(() => {
            requested = true
            void poll()
          }, 750)
      }
    }
    const refresh = () => {
      if (!requested && allowed()) {
        clearTimeout(timer)
        requested = true
        void poll()
      }
    }
    const offNavigation = onBrowserNavigation(refresh)
    const offWanted = onWantedTab(refresh)
    // The agent acted, or the tabs changed: read them now rather than at the next look.
    const offChanged = onHostEvent(host.id, 'hostBrowser:changed', refresh)
    refresh()
    return () => {
      active = false
      clearTimeout(timer)
      offChanged()
      offNavigation()
      offWanted()
      if (allowed()) void host.invoke('hostBrowser.disconnect').catch(() => {})
    }
  }, [
    host,
    taskId,
    visible,
    foreground,
    view.id,
    preferences.agentBrowser?.defaultProfileId,
    viewOnly,
    canWrite,
    allowed,
    scope,
    attempt,
  ])
  useEffect(() => {
    const changed = () => setForeground(!document.hidden)
    document.addEventListener('visibilitychange', changed)
    return () => document.removeEventListener('visibilitychange', changed)
  }, [])
  useEffect(() => {
    setFrameReady(false)
    setImage(null)
    setFrameError('')
    setReduced(false)
    if (!visible || !foreground || viewOnly || !tabId || !allowed()) return
    return watchBrowserFrames({
      next: (after) => invokeHost('hostBrowser.nextFrame', taskId, tabId, after),
      fallback: () => invokeHost('hostBrowser.frame', taskId, tabId),
      show: (frame) => {
        if (allowed()) setImage(frame)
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
  }, [invokeHost, taskId, tabId, visible, foreground, viewOnly, allowed, attempt])
  useEffect(() => {
    if (!driving || !visible || !foreground || !frameReady || !tabId || generation === undefined) return
    const queue = new BrowserViewerInput(generation, {
      send: async (current, input) => {
        if (!allowed()) throw new Error(t('Browser control changed.'))
        await invokeHost('hostBrowser.input', taskId, tabId, current, input)
      },
      tab: async () => (await invokeHost('hostBrowser.list', taskId)).find((entry) => entry.id === tabId),
      resume: () => invokeHost('hostBrowser.take', taskId, tabId),
    })
    inputQueue.current = queue
    return () => {
      queue.close()
      if (inputQueue.current === queue) inputQueue.current = null
    }
    // A new generation goes to the open queue below, so input typed meanwhile is kept.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invokeHost, taskId, tabId, driving, visible, foreground, frameReady, allowed])
  useEffect(() => {
    if (generation !== undefined) inputQueue.current?.sync(generation)
  }, [generation])
  // A moment offline pauses this window's control; back in front, it takes it up again instead of asking.
  const resumed = useRef('')
  const pausedHere = !!tab?.pausedHere && visible && foreground && !viewOnly
  useEffect(() => {
    if (!pausedHere || !tabId || resumed.current === controlKey) return
    resumed.current = controlKey
    void invokeHost('hostBrowser.take', taskId, tabId).catch(() => {})
  }, [pausedHere, controlKey, invokeHost, taskId, tabId])
  // What this window may not use right now makes the control bar stand out, instead of doing nothing.
  const refused = () => {
    if (!driving && bar.status) nudge()
  }
  const input = (input: BrowserHumanInput) => {
    if (!allowed() || !own || busy || (input.kind === 'scroll' && !input.x && !input.y)) return
    const failure = failedNow.current
    void inputQueue.current?.push(input).then(
      () => {
        if (failure) setFailed((now) => (now === failure ? null : now))
      },
      (error) => {
        // Control changing hands shows in the control line; only a real failure is an error.
        if (allowed() && !browserControlNotice(error))
          setFailed({ error: errorText(error), again: () => sendInput.current(input) })
      },
    )
  }
  const sendInput = useRef(input)
  sendInput.current = input
  const selectTab = (entry: BrowserTabInfo) => {
    if (!allowed()) return
    setError('')
    setSelected(entry.id)
    addressEdited.current = false
    setAddress(entry.url)
    setImage(null)
    setOwned(null)
  }
  const performCloseTabs = (entries: BrowserTabInfo[], keep?: BrowserTabInfo) => {
    // Closing around a tab leaves that one on screen, not whichever is first.
    if (keep && entries.some((entry) => entry.id === tab?.id)) selectTab(keep)
    const gone: BrowserTabInfo[] = []
    void act(async () => {
      for (const entry of entries) {
        await host.invoke('hostBrowser.close', taskId, entry.id)
        gone.push(entry)
      }
    }).finally(() => rememberClosedTabs(host.id, taskId, gone))
  }
  const reopenClosed = async () => {
    const page = takeClosedTab(host.id, taskId)
    if (!page) return
    const result = await act(() => host.invoke('hostBrowser.open', taskId, page.url, page.profileId))
    if (!result) return
    setTabs((currentTabs) =>
      currentTabs.some((entry) => entry.id === result.tab.id) ? currentTabs : [...currentTabs, result.tab],
    )
    setSelected(result.tab.id)
    setOwned(result.tab.generation)
    addressEdited.current = false
    setAddress(result.tab.url)
  }
  const closeTabs = (entries: BrowserTabInfo[], keep?: BrowserTabInfo) => {
    if (entries.some((entry) => entry.controller === 'agent')) {
      setConfirmClose({ entries, keep })
      return
    }
    performCloseTabs(entries, keep)
  }
  const tabActions: BrowserTabActions = {
    select: selectTab,
    close: (entry) => closeTabs([entry]),
    closeOthers: (entry) =>
      closeTabs(
        tabs.filter((other) => other.id !== entry.id),
        entry,
      ),
    closeToRight: (entry) => closeTabs(tabs.slice(tabs.findIndex((other) => other.id === entry.id) + 1), entry),
    duplicate: (entry) => void open(entry.url, true),
    reload: (entry) => {
      if (entry.id !== tab?.id) selectTab(entry)
      void act(() => host.invoke('hostBrowser.history', taskId, entry.id, 'reload'))
    },
    // This computer's own localhost is a different page from the host's.
    canOpenExternal: (entry) => host.isLocal || !isHostLoopbackPage(entry.url),
    openExternal: (entry) => void act(() => ramu.invoke('app.openExternal', entry.url)),
    newTab,
    reopenClosed: hasClosedTab(host.id, taskId) ? () => void reopenClosed() : undefined,
  }
  const page = useRef<HTMLDivElement | null>(null)
  const picture = useRef<HTMLImageElement | null>(null)
  // Holds the keyboard over the picture, so an input method and dead keys have a field to compose in.
  const keys = useRef<HTMLTextAreaElement | null>(null)
  const typeComposed = () => {
    const field = keys.current
    if (!field?.value) return
    input({ kind: 'text', text: field.value.slice(0, 2000) })
    field.value = ''
  }
  /** Where the pointer is on the page, as fractions of the picture shown. */
  const pointOn = (event: { clientX: number; clientY: number }) => {
    const box = picture.current?.getBoundingClientRect()
    if (!box?.width || !box.height) return undefined
    const clamp = (value: number) => Math.max(0, Math.min(1, value))
    return {
      x: clamp((event.clientX - box.left) / box.width),
      y: clamp((event.clientY - box.top) / box.height),
    }
  }
  // A press that moves is a drag, not the click the browser reports after it.
  const press = useRef<{ x: number; y: number; point: { x: number; y: number }; on?: BrowserLayout } | null>(null)
  const pressed = useRef<{ point: { x: number; y: number }; on?: BrowserLayout } | undefined>(undefined)
  const dragged = useRef(false)
  const zoom = useScreenZoom(!own)
  const attachZoom = zoom.attach
  const taps = useTapMarks()
  const frameBox = useRef<HTMLDivElement | null>(null)
  const attachFrame = useCallback(
    (node: HTMLDivElement | null) => {
      frameBox.current = node
      attachZoom(node)
    },
    [attachZoom],
  )
  /** The page layout of the picture pressed on, so the host never presses what has taken its place since. */
  const seen = (on = image?.page) => (on ? { on } : {})
  const clickAt = (
    event: { clientX: number; clientY: number },
    button: 'left' | 'right' | 'middle',
    count = 1,
    { point, on }: { point?: { x: number; y: number }; on?: BrowserLayout } = { point: pointOn(event) },
  ) => {
    if (!point) return
    if (own) taps.mark(event, frameBox.current)
    else refused()
    input({ kind: 'click', ...point, button, clickCount: count >= 2 ? 2 : 1, ...seen(on) })
  }
  // The mouse's own back and forward buttons move the page's history, not the app's.
  const historyButton = (button: number) =>
    button === 3 ? ('back' as const) : button === 4 ? ('forward' as const) : null
  const wheelAction = useRef<(event: WheelEvent) => void>(() => {})
  wheelAction.current = (event) => {
    if (!own || busy) return
    event.preventDefault()
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? (image?.height ?? 768) : 1
    const at = pointOn(event)
    input({
      kind: 'scroll',
      x: Math.max(-2000, Math.min(2000, event.deltaX * unit)),
      y: Math.max(-2000, Math.min(2000, event.deltaY * unit)),
      ...(at ? { at } : {}),
      ...seen(),
    })
  }
  const wheelListener = useRef((event: WheelEvent) => wheelAction.current(event)).current
  const attachPage = useCallback(
    (node: HTMLDivElement | null) => {
      page.current?.removeEventListener('wheel', wheelListener)
      page.current = node
      node?.addEventListener('wheel', wheelListener, { passive: false })
    },
    [wheelListener],
  )
  useEffect(() => () => attachPage(null), [attachPage])
  const message = error || screenError || frameError
  // Someone else having the page is what the control bar says; it stands out instead of a second message.
  const controlRefused = !!message && isControlRefusal(message)
  const problem = message && !controlRefused ? browserViewerProblem(message) : null
  useEffect(() => {
    if (controlRefused) nudge()
  }, [controlRefused, nudge])
  const take = () =>
    act(async () => {
      const taken = await host.invoke('hostBrowser.take', taskId, tab!.id)
      if (latest.current === scope) setOwned(taken.generation)
    })
  const runNext = (next: BrowserNextStep) => {
    const again = failed?.again
    setError('')
    if (next === 'reopen') {
      // A tab still in the strip lost only its page: its address opens again, not the tab closed before it.
      if (tab?.url) return void open(tab.url, true, tab.profileId)
      return void (hasClosedTab(host.id, taskId) ? reopenClosed() : newTab())
    }
    if (next === 'reload' && tab) return tabActions.reload(tab)
    setScreenError('')
    setFrameError('')
    if ((next === 'retry' || next === 'setup') && again) return again()
    setAttempt((value) => value + 1)
  }
  // Its tabs were never read, for the reason said above the page.
  const blocked = !listed && (away || older || !!needed || !!problem)
  // The start page beside the thread's other tabs is a tab of its own, which closing leaves for the last of them.
  const blank = listed && !tab && !busy && !opening && tabs.length > 0
  const newTabTool: ToolItem = {
    id: 'newTab',
    label: t('New browser tab'),
    icon: <Plus size={14} />,
    className: 'browser-tab-new',
    onSelect: newTab,
  }
  const history = (direction: 'back' | 'forward' | 'reload') =>
    tab && void act(() => host.invoke('hostBrowser.history', taskId, tab.id, direction))
  const shortcut = (entry: (typeof SHORTCUTS.keys)[number]) => ({
    key: entry.id,
    label: t(entry.label),
    onSelect: () => input(entry.input),
  })
  // Keys and Upload stay, unusable, while someone else has the page: buttons that come and go would move the others.
  const using: ToolItem[] =
    tab && mayControl && !viewOnly
      ? [
          {
            id: 'keys',
            label: t('Keys'),
            icon: <Keyboard size={14} />,
            disabled: !own || busy,
            submenu: [
              { key: 'keys-heading', heading: t('Keys') },
              ...SHORTCUTS.keys.map(shortcut),
              { key: 'shortcuts-heading', heading: t('Shortcuts') },
              ...SHORTCUTS.shortcuts.map(shortcut),
            ],
          },
          {
            id: 'upload',
            label: t('Upload a file'),
            icon: <Upload size={14} />,
            disabled: !own || busy,
            onSelect: () =>
              void act(async () => {
                const snapshot = await readSettled(() => host.invoke('hostBrowser.read', taskId, tab.id))
                const field = snapshot.elements.find((element) => element.type === 'file')
                if (!field) throw new Error('This page has no file field.')
                setObservation(snapshot)
                setUploadRef(String(field.ref))
              }),
          },
        ]
      : []
  // With no strip there is no tab to close from, so the single page closes from the toolbar.
  const single: ToolItem[] =
    tab && tabs.length <= 1
      ? [
          newTabTool,
          {
            id: 'close',
            label: t('Close tab'),
            icon: <X size={14} />,
            disabled: busy,
            onSelect: () => closeTabs([tab]),
          },
        ]
      : []
  const ids: BarTool[] = ['forward', 'reload', ...using.map(({ id }) => id), 'downloads', ...single.map(({ id }) => id)]
  const [layout, barRef] = useBarLayout({
    tools: ids,
    host: !host.isLocal,
    kept: downloadsWait ? 'downloads' : undefined,
  })
  const tools: ToolItem[] = [
    {
      id: 'forward',
      label: t('Forward'),
      icon: <ArrowRight size={14} />,
      disabled: !steers || busy,
      onSelect: () => history('forward'),
    },
    {
      id: 'reload',
      label: t('Reload'),
      icon: <RotateCw size={14} />,
      disabled: !steers || busy,
      onSelect: () => history('reload'),
    },
    ...using,
    {
      id: 'downloads',
      label: t('Downloads'),
      icon: null,
      onSelect: () => afterMenuCloses(() => setDownloadsOpen(true)),
      button: (
        <HostBrowserDownloads
          key="downloads"
          canAccess={allowed}
          taskId={taskId}
          tabId={tab?.id}
          own={own}
          held={bar.action === 'take'}
          visible={visible && foreground}
          place={{
            open: downloadsOpen,
            onOpenChange: setDownloadsOpen,
            menu: layout.menu.has('downloads') ? barMenu : null,
          }}
          onWaits={setDownloadsWait}
        />
      ),
    },
    ...single,
  ]
  // The downloads stay in the tree behind the menu, to say when one runs.
  const shown = tools.filter(({ id }) => id === 'downloads' || !layout.menu.has(id))
  return (
    <>
      {viewOnly && (
        <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center p-6">
          <p role="status" className="max-w-md text-control text-muted-foreground">
            {t(
              'This device can view threads, but cannot open the host browser. Ask the host owner to pair it with full access.',
            )}
          </p>
        </div>
      )}
      <div
        hidden={viewOnly}
        inert={viewOnly}
        style={{ display: viewOnly ? 'none' : undefined }}
        className="flex min-h-0 min-w-0 flex-1 flex-col"
      >
        {/* One page needs no strip under the pane's own Browser tab: New tab then sits in the toolbar. */}
        {(tabs.length > 1 || blank) && (
          <div
            role="tablist"
            aria-label={t('Browser tabs')}
            className="flex flex-none items-center gap-1 overflow-x-auto border-b border-(--line) px-2 py-1"
          >
            {tabs.map((entry, index) => (
              <BrowserTabChip
                key={entry.id}
                tab={entry}
                index={index}
                count={tabs.length}
                active={entry.id === tab?.id}
                disabled={viewOnly || busy}
                actions={tabActions}
              />
            ))}
            {blank ? <BlankTabChip onClose={() => selectTab(tabs.at(-1)!)} /> : toolButton(newTabTool)}
          </div>
        )}
        <form
          ref={barRef}
          className="flex items-center gap-1 border-b border-(--line) p-2"
          onSubmit={(event) => {
            event.preventDefault()
            void open(address)
          }}
        >
          {backButton(!steers || busy, () => history('back'))}
          {shown.filter(({ id }) => NAVIGATES.has(id)).map(toolButton)}
          <AddressField
            field={addressField}
            aria-label={t('Address')}
            host={host.isLocal ? undefined : hostName}
            showHost={layout.hostName}
            value={address}
            onFocus={() => {
              editing.current = true
            }}
            onBlur={() => {
              editing.current = false
            }}
            onChange={(event) => {
              addressEdited.current = true
              setAddress(event.target.value)
            }}
            disabled={!!tab && !steers}
          >
            {tab && (
              <ControlBar
                bar={bar}
                nudged={nudged}
                busy={busy}
                words={layout.control}
                onTake={() => void take()}
                onRelease={() =>
                  void act(() => host.invoke('hostBrowser.release', taskId, tab.id)).then(() => {
                    if (latest.current === scope) setOwned(null)
                  })
                }
              />
            )}
          </AddressField>
          {shown.filter(({ id }) => !NAVIGATES.has(id)).map(toolButton)}
          <BarMenu tools={tools.filter(({ id }) => layout.menu.has(id))} anchor={barMenu} />
        </form>
        {away ? (
          <div role="status" className="flex items-center gap-2 px-3 py-1 text-caption">
            <span className="min-w-0 flex-1">
              {connecting
                ? t('Reconnecting to {host}…', { host: hostName })
                : host.status === 'offline'
                  ? t('{0} is offline', { 0: hostName })
                  : `${hostName} · ${statusText(host.status!)}`}
            </span>
            {host.status === 'offline' ? (
              <Button
                type="button"
                size="xs"
                variant="secondary"
                onClick={() =>
                  void ramu.invoke('computers.retry', host.id).catch((error) => notifyError(errorText(error)))
                }
              >
                {t('Try again')}
              </Button>
            ) : connecting ? null : (
              <Button
                type="button"
                size="xs"
                variant="secondary"
                onClick={() =>
                  window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'remote' } }))
                }
              >
                {t('Manage hosts…')}
              </Button>
            )}
          </div>
        ) : older ? (
          <OlderRamuNote hostId={host.id} />
        ) : needed || (tab && !controlled && !mayControl) ? (
          <div className="px-3 py-1">
            <PermissionNeeded host={host.id} permission={needed ?? 'browser'} />
          </div>
        ) : null}
        {away || older || needed ? null : problem ? (
          <div role="status" className="flex items-center gap-2 px-3 py-1 text-caption">
            <span className="min-w-0 flex-1">{t(problem.text, problem.values)}</span>
            {problem.next && (
              <Button
                type="button"
                size="xs"
                variant="secondary"
                disabled={busy}
                onClick={() => runNext(problem.next!)}
              >
                {t(BROWSER_NEXT_STEP_LABEL[problem.next])}
              </Button>
            )}
          </div>
        ) : reduced ? (
          <p role="status" className="m-0 px-3 py-1 text-caption text-muted-foreground">
            {t('Lower quality while the page is busy')}
          </p>
        ) : null}
        {own && observation?.elements.some((element) => element.type === 'file') && (
          <form
            className="flex items-center gap-2 border-b border-(--line) p-2"
            onSubmit={(event) => {
              event.preventDefault()
              if (tab && uploadRef)
                void act(async () => {
                  const result = await host.invoke(
                    'hostBrowser.upload',
                    taskId,
                    tab.id,
                    tab.generation,
                    observation.snapshot,
                    Number(uploadRef),
                    uploadPath,
                  )
                  if (!result.ok) throw new Error(result.reason ?? 'Read the page again before uploading.')
                  setObservation(null)
                  setUploadPath('')
                })
            }}
          >
            <Dropdown
              label={t('Website file input')}
              value={uploadRef}
              onChange={setUploadRef}
              options={observation.elements
                .filter((element) => element.type === 'file')
                .map((element) => ({ value: String(element.ref), label: element.name || t('Website file input') }))}
            />
            <Input
              aria-label={t('Upload from workspace path')}
              value={uploadPath}
              maxLength={4000}
              onChange={(event) => setUploadPath(event.target.value)}
              placeholder={t('Workspace file path (up to 8 MiB)')}
            />
            <Button size="sm" disabled={busy || !uploadPath || !uploadRef}>
              {t('Upload')}
            </Button>
          </form>
        )}

        {dialog && (
          <div role="alertdialog" aria-label={t('Website dialog')} className="border-b border-(--line) p-2">
            <p>{dialog.message}</p>
            {dialog.type === 'prompt' && (
              <Input
                aria-label={t('Website dialog answer')}
                value={dialogText}
                onChange={(event) => setDialogText(event.target.value)}
              />
            )}
            {driving ? (
              [false, true].map((accept) => (
                <Button
                  key={String(accept)}
                  disabled={busy}
                  onClick={() =>
                    tab &&
                    void act(() =>
                      host.invoke('hostBrowser.answerDialog', taskId, tab.id, dialog.id, accept, dialogText),
                    )
                  }
                >
                  {accept ? t('OK') : t('Cancel')}
                </Button>
              ))
            ) : (
              <p className="m-0 text-caption text-muted-foreground">{t(CONTROL_FIRST.dialog)}</p>
            )}
          </div>
        )}
        <div
          className="min-h-0 flex-1 overflow-auto bg-background outline-none"
          tabIndex={0}
          aria-label={t('Page')}
          onFocus={(event) => {
            if (own && event.target === event.currentTarget) keys.current?.focus({ preventScroll: true })
          }}
          // Typing goes straight to the page, as in a browser: characters as text, editing keys and shortcuts such as
          // ⌘A as keys (on the page's own computer's shortcut key), and pasting as text.
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (!own) {
              if (event.target === event.currentTarget && event.key.length === 1) refused()
              return
            }
            const primary = MAC ? event.metaKey : event.ctrlKey
            const other = MAC ? event.ctrlKey : event.metaKey
            if (other) return
            if (event.key.length === 1 && !primary && !event.altKey) {
              event.preventDefault()
              input({ kind: 'text', text: event.key })
              return
            }
            const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
            // ⌘V arrives as a paste event; Ramu's own shortcuts such as ⌘W stay with the app.
            if (!BROWSER_INPUT_KEY.test(key) || (primary && !PAGE_SHORTCUTS.test(key))) return
            if (key.length === 1 && !primary) return
            const modifiers: BrowserInputModifier[] = [
              ...(primary ? (['Primary'] as const) : []),
              ...(event.shiftKey ? (['Shift'] as const) : []),
              ...(event.altKey ? (['Alt'] as const) : []),
            ]
            event.preventDefault()
            input({ kind: 'key', key, ...(modifiers.length ? { modifiers } : {}) })
          }}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData('text/plain').slice(0, 2000)
            if (!own || !pasted) return
            event.preventDefault()
            input({ kind: 'text', text: pasted })
          }}
          ref={attachPage}
        >
          {own && (
            <textarea
              ref={keys}
              aria-label={t('Type on the page')}
              className="sr-only"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              onInput={(event) => {
                if (!(event.nativeEvent as InputEvent).isComposing) typeComposed()
              }}
              onCompositionEnd={typeComposed}
            />
          )}
          {image ? (
            <div ref={attachFrame} data-zoomed={zoom.zoomed || undefined} className="relative overflow-hidden">
              <img
                style={zoom.style}
                ref={picture}
                draggable={false}
                alt={t('Browser page on the execution host')}
                className="block w-full"
                src={`data:${image.mimeType};base64,${image.data}`}
                onPointerDown={(event) => {
                  dragged.current = false
                  const point = pointOn(event)
                  press.current =
                    event.button === 0 && point ? { x: event.clientX, y: event.clientY, point, on: image.page } : null
                  pressed.current = press.current ?? undefined
                  if (!own) return
                  keys.current?.focus({ preventScroll: true })
                  event.preventDefault()
                  if (press.current) event.currentTarget.setPointerCapture?.(event.pointerId)
                }}
                onPointerUp={(event) => {
                  const start = press.current
                  press.current = null
                  const move = historyButton(event.button)
                  if (move && own && tab)
                    return void act(() => host.invoke('hostBrowser.history', taskId, tab.id, move))
                  const end = pointOn(event)
                  if (!start || !end || !tab?.canDrag) return
                  if (Math.hypot(event.clientX - start.x, event.clientY - start.y) <= DRAG_SLOP) return
                  dragged.current = true
                  input({ kind: 'drag', ...start.point, toX: end.x, toY: end.y, ...seen(start.on) })
                }}
                onClick={(event) => {
                  // Where it was pressed, on the picture it was pressed on: a new one may have arrived since.
                  if (!dragged.current) clickAt(event, 'left', event.detail, pressed.current)
                }}
                onAuxClick={(event) => {
                  if (event.button === 1) clickAt(event, 'middle')
                }}
                onContextMenu={(event) => {
                  if (!own) return
                  event.preventDefault()
                  clickAt(event, 'right')
                }}
                onMouseDown={(event) => {
                  if (own && historyButton(event.button)) event.preventDefault()
                }}
              />
              {tab?.controller === 'agent' && <AgentOutline picture={image} style={zoom.style} />}
              <AgentPointerLayer pointer={tab?.pointer ?? null} picture={image} style={zoom.style} />
              {taps.marks}
              {zoom.zoomed && (
                <div className="absolute right-3 bottom-3">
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
            </div>
          ) : (tab || blocked) && !busy && !opening ? null : !listed || busy || opening ? (
            <div className="flex items-center justify-center gap-2 p-6 text-muted-foreground">
              <LoadingIcon />
              <span>{busy || opening ? t('Opening page…') : t('Loading…')}</span>
            </div>
          ) : (
            <BrowserStart
              taskId={taskId}
              engine="host"
              profileId={profile}
              onProfile={setPicked}
              onOpen={(url, as) => void open(url, true, as)}
              onShown={() => focusAddress(() => addressField.current)}
            />
          )}
        </div>
      </div>
      {confirmClose && (
        <Dialog
          title={t('Close tab while the agent is using it?')}
          confirmLabel={t('Close tab')}
          danger
          onCancel={() => setConfirmClose(null)}
          onConfirm={() => {
            const pending = confirmClose
            setConfirmClose(null)
            performCloseTabs(pending.entries, pending.keep)
          }}
        >
          <p className="m-0 text-body text-muted-foreground">
            {t('The agent is currently using this browser tab. Closing it may interrupt what it is doing.')}
          </p>
        </Dialog>
      )}
    </>
  )
}
