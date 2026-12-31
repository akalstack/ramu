import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, MousePointerClick, Plus, RotateCw, X } from '@/icons'
import { LoadingIcon } from '@/components/loading-icon'
import { afterMenuCloses, Dialog } from '../Menu'
import { AddressField, backButton, BarMenu, toolButton, useBarLayout, type ToolItem } from './BrowserBar'
import { NAVIGATES, type BarTool } from '../lib/browserBar'
import type { BrowserDialog } from '@ramu/shared/browserBridge'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import type { ViewDescriptor } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { cn } from 'cn'
import { Input } from '@/components/desktop-input'
import { t, useLanguage } from '../i18n'
import { ramu, bridge } from '../ipc'
import { errorText } from '../lib/errors'
import {
  BROWSER_NEXT_STEP_LABEL,
  browserViewerProblem,
  isControlRefusal,
  isReplacedLoad,
  loadedSince,
  type FailedBrowserAction,
  type BrowserViewerProblem,
} from '@ramu/shared/browserViewerProblem'
import { addressFrom } from '@ramu/shared/browserLinks'
import { openOverlays, paneCovered } from './browserOverlay'
import { NEW_TAB, onWantedTab, seenPresented, takeWantedTab, usePresentedTab } from './browserPane'
import { onBrowserNavigation, takeBrowserNavigation } from './browserNavigation'
import { ControlBar, useControlNudge } from './ControlBar'
import { CONTROL_FIRST, controlBar, controlHolder, turnOpen } from '@ramu/shared/control/status'
import { BlankTabChip, BrowserTabChip, type BrowserTabActions } from './BrowserTabChip'
import { BrowserStart } from './BrowserStart'
import { focusAddress } from './browserStartFocus'
import { BrowserDownloads } from './BrowserDownloads'
import { hasClosedTab, rememberClosedTabs, takeClosedTab } from '@ramu/shared/closedBrowserTabs'
import { HostBrowserView } from './HostBrowserView'
import { useSearchEngine } from './searchEngine'
import { useAppSettings } from '../settings/AppSettings'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace, useWorkspaceTask } from '../workspace/workspace'
import { sendElementToChat } from '../chat/elementToChat'
import type { ElementAttachment } from '@ramu/shared/chat/elementContext'

/** A person controls the tab from this computer, rather than from another of their devices. */
const mine = (tab: BrowserTabInfo | null | undefined) => tab?.controller === 'human' && tab.controlledHere !== false
/** The person can use the page now: it is theirs here, or nobody drives it and using it makes it theirs. */
const usable = (tab: BrowserTabInfo | null | undefined) => !!tab && (tab.free || (mine(tab) && tab.inputReady))
const BLOCKED_NOTICE_MS = 5000

/**
 * One integrated-browser tab for this thread. The page itself is a native view the desktop shell places over this
 * pane's rectangle; this component owns the address bar and reports where the pane is. Hiding or closing the pane
 * never destroys the page: only the tab's own close does.
 */
export function BrowserView(props: {
  taskId: string
  view: Extract<ViewDescriptor, { kind: 'browser' }>
  visible: boolean
}) {
  const host = useHost()
  // The pane on screen is the person looking: the Browser chip stops saying a page is ready for them.
  const presented = usePresentedTab(host.id, props.taskId)
  useEffect(() => {
    if (props.visible && presented) seenPresented(host.id, props.taskId)
  }, [props.visible, presented, host.id, props.taskId])
  const [hosted, setHosted] = useState(!host.isLocal)
  const { taskId } = props
  const { tabId } = props.view
  useEffect(() => {
    let active = true
    const refresh = () => {
      void host
        .invoke('hostBrowser.status')
        .then(async (status) => {
          // This computer's own native browser, unless the host's Chromium is the engine in use (or the host is remote).
          const selected = !host.isLocal || (status.selected ?? true)
          // A page an agent opened while this app was closed is still in the background browser.
          const inBackground =
            !selected &&
            !!tabId &&
            (await host.invoke('hostBrowser.list', taskId)).some(
              (tab) => tab.id === tabId && tab.hostId === 'execution-host',
            )
          if (active) setHosted(selected || inBackground)
        })
        .catch(() => {})
    }
    refresh()
    const off = bridge.on('hostBrowser:changed', (_payload, from) => {
      if (from === host.id || (!from && host.isLocal)) refresh()
    })
    return () => {
      active = false
      off()
    }
  }, [host, taskId, tabId])
  return hosted ? <HostBrowserView key={`${host.id}:${props.taskId}`} {...props} /> : <LocalBrowserView {...props} />
}

export function LocalBrowserView({
  taskId,
  view,
  visible,
}: {
  taskId: string
  view: Extract<ViewDescriptor, { kind: 'browser' }>
  visible: boolean
}) {
  useLanguage()
  const executionHost = useHost()
  const host = executionHost.id
  const ws = useWorkspace()
  const scope = `${host}:${taskId}:${view.id}`
  const latestScope = useRef(scope)
  const viewEpoch = useRef(0)
  if (latestScope.current !== scope) {
    latestScope.current = scope
    viewEpoch.current += 1
  }
  // New tabs follow the profile chosen in Settings → Browser, unless the start page picked another for this one.
  const { preferences } = useAppSettings()
  const [picked, setPicked] = useState<string | null>(null)
  const profile = picked ?? view.profileId ?? preferences.agentBrowser?.defaultProfileId ?? 'default'
  const [listed, setListed] = useState(false)
  const [websiteDialog, setWebsiteDialog] = useState<BrowserDialog | null>(null)
  const dialogRef = useRef(websiteDialog)
  dialogRef.current = websiteDialog
  const [dialogText, setDialogText] = useState('')
  const [dialogBusy, setDialogBusy] = useState(false)
  const search = useSearchEngine()
  const [tab, setTabState] = useState<BrowserTabInfo | null>(null)
  // The tab the person last chose, readable by a list refresh that began before the choice and ends after it, so a
  // slow refresh never switches the pane back to the tab it was on.
  const chosen = useRef<string | undefined>(undefined)
  const navigationGeneration = useRef(0)
  const setTab = useCallback((next: BrowserTabInfo | null) => {
    chosen.current = next?.id
    setTabState(next)
  }, [])
  const editingAddress = useRef(false)
  const startingNew = useRef(false)
  const addressField = useRef<HTMLInputElement>(null)
  const barMenu = useRef<HTMLSpanElement>(null)
  const [downloadsOpen, setDownloadsOpen] = useState(false)
  const [downloadsWait, setDownloadsWait] = useState(false)
  const [threadTabs, setThreadTabs] = useState<BrowserTabInfo[]>([])
  const [listError, setListError] = useState<BrowserViewerProblem | null>(null)
  // Retry starts reading the thread's tabs over.
  const [attempt, setAttempt] = useState(0)
  const [address, setAddress] = useState(view.url ?? '')
  // A failure keeps its next step (Retry, Open again); a plain notice has none.
  const [problem, setProblem] = useState<BrowserViewerProblem | null>(null)
  const error = problem?.text ?? null
  // The action behind that failure, for Retry to repeat and for a page that loads later to clear.
  const failed = useRef<FailedBrowserAction | null>(null)
  const setError = useCallback((text: string | null) => {
    failed.current = null
    setProblem(text === null ? null : { text, next: null })
  }, [])
  const [nudged, nudge] = useControlNudge()
  const fail = useCallback(
    (reason: unknown, again?: () => void) => {
      const text = errorText(reason)
      if (isReplacedLoad(text)) return
      // Someone else having the page is what the control bar says; it stands out instead of a second message.
      if (isControlRefusal(text)) return nudge()
      const found = browserViewerProblem(text)
      failed.current = { error: text, again }
      setProblem({ text: t(found.text, found.values), next: found.next })
    },
    [nudge],
  )
  const [busy, setBusy] = useState(false)
  const [confirmClose, setConfirmClose] = useState<{ doomed: BrowserTabInfo[]; keep?: BrowserTabInfo } | null>(null)
  const area = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const [covered, setCovered] = useState(false)
  const tabId = tab?.id
  // The page is a native view over the pane, so what it refused can't be answered on top of it: the control bar stands
  // out for a moment instead. Only a click or a key while the pane is open counts.
  const blockedAt = tab?.blockedAt
  const seenBlock = useRef<{ tab?: string; at?: number }>({})
  useEffect(() => {
    const seen = seenBlock.current
    seenBlock.current = { tab: tabId, at: blockedAt }
    if (blockedAt && seen.tab === tabId && seen.at !== blockedAt) nudge()
  }, [tabId, blockedAt, nudge])
  const turn = turnOpen(useWorkspaceTask(host, taskId)?.status)
  const bar = controlBar({
    holder: tab ? controlHolder(tab) : 'free',
    thing: 'page',
    turn,
    mayUse: true,
    settling: !!tab && !tab.inputReady && !tab.crashed,
    doing: tab?.doing,
  })

  const run = useCallback(
    async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
      const epoch = viewEpoch.current
      setError(null)
      setBusy(true)
      try {
        const result = await work()
        return latestScope.current === scope && viewEpoch.current === epoch ? result : undefined
      } catch (reason) {
        if (latestScope.current === scope && viewEpoch.current === epoch) fail(reason, () => void run(work))
        return undefined
      } finally {
        if (latestScope.current === scope && viewEpoch.current === epoch) setBusy(false)
      }
    },
    [scope, setError, fail],
  )

  const open = useCallback(
    async (raw: string, as = profile) => {
      const url = addressFrom(raw, search.template)
      if (!url) return setError(t('Enter a web address or something to search for.'))
      if (tabId) {
        const next = await run(() => ramu.invoke('browser.navigate', host, taskId, tabId, url))
        if (next) {
          setTab(next)
          setAddress(next.url)
          // The page is what is used next, so its address goes to rest.
          addressField.current?.blur()
        }
        return
      }
      const opened = await run(() => ramu.invoke('browser.open', host, taskId, url, as))
      if (opened) {
        startingNew.current = false
        setPicked(null)
        setTab(opened.tab)
        setAddress(opened.tab.url)
        addressField.current?.blur()
        if (opened.profileFellBack)
          setError(t('The selected profile is no longer available. This tab opened in Default.'))
      }
    },
    [host, taskId, tabId, run, profile, search.template, setTab, setError],
  )

  // A new tab is the start page: nothing runs for it until it has an address, which opens in this same tab.
  const newTab = useCallback(() => {
    navigationGeneration.current++
    startingNew.current = true
    setPicked(null)
    setTab(null)
    setWebsiteDialog(null)
    setAddress('')
    setError(null)
    focusAddress(() => addressField.current)
  }, [setTab, setError])
  const newTabRef = useRef(newTab)
  newTabRef.current = newTab

  // Read native ownership/navigation changes. Fence late reads when this pane changes host or thread.
  useEffect(() => {
    if (!visible) return
    let active = true,
      revision = 0
    const refresh = async () => {
      const mine = ++revision
      try {
        const failure = failed.current
        const tabs = await ramu.invoke('browser.list', host, taskId)
        if (!active || mine !== revision) return
        // A page that has loaded since puts the failure behind it.
        if (
          failure &&
          failure === failed.current &&
          loadedSince(
            failure,
            tabs.find((entry) => entry.id === tabId),
          )
        )
          setError(null)
        setThreadTabs(tabs)
        setListed(true)
        setListError(null)
        const requestedURL = takeBrowserNavigation(view.id, taskId)
        if (requestedURL) {
          const generation = ++navigationGeneration.current
          const opened = await run(() => ramu.invoke('browser.open', host, taskId, requestedURL, profile))
          if (active && generation === navigationGeneration.current && opened) {
            startingNew.current = false
            setTab(opened.tab)
            setAddress(opened.tab.url)
          }
          return
        }
        const want = takeWantedTab(view.id)
        if (want === NEW_TAB) {
          newTabRef.current()
          return
        }
        const asked = want ? tabs.find((candidate) => candidate.id === want) : undefined
        if (asked) startingNew.current = false
        const current =
          asked ??
          (startingNew.current
            ? undefined
            : (tabs.find((candidate) => candidate.id === (chosen.current ?? tabId ?? view.tabId)) ??
              (!tabId && !view.tabId && !view.url ? tabs[0] : undefined)))
        setTab(current ?? null)
        if (!current) setWebsiteDialog(null)
        else {
          const dialog = await ramu.invoke('browser.dialog', host, taskId, current.id)
          if (!active || mine !== revision) return
          if (dialogRef.current?.id !== dialog?.id) setDialogText('')
          setWebsiteDialog(dialog)
        }
        if (current) {
          if (!editingAddress.current) setAddress(current.url)
        }
      } catch (reason) {
        if (active && mine === revision) {
          const found = browserViewerProblem(errorText(reason))
          setListError({ text: t(found.text, found.values), next: found.next })
        }
      }
    }
    const off = ramu.on('browser:changed', () => {
      void refresh()
    })
    const offWanted = onWantedTab(() => void refresh())
    const offNavigation = onBrowserNavigation(() => void refresh())
    void refresh()
    return () => {
      active = false
      off()
      offWanted()
      offNavigation()
    }
  }, [host, taskId, tabId, visible, view.id, view.tabId, view.url, profile, run, setTab, setError, attempt])

  // Restored panes retain their address without loading a website.
  useEffect(() => {
    setTab(null)
    setThreadTabs([])
    setListed(false)
    setWebsiteDialog(null)
    setDialogBusy(false)
    setListError(null)
    startingNew.current = false
    setPicked(null)
    setAddress(view.url ?? '')
    setError(null)
    setBusy(false)
    setConfirmClose(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [scope] by design; the values it reads beyond these are current as of that run
  }, [scope])
  // Dialogs, menus and popovers draw below the native page, so it steps aside while one reaches into the pane.
  useEffect(() => {
    const root = pane.current
    const element = area.current
    if (!visible || !tabId || !root || !element) return setCovered(false)
    let frame = 0
    const check = () => {
      frame = 0
      setCovered(paneCovered(element.getBoundingClientRect(), openOverlays(document, root)))
    }
    const routine = () => {
      if (!frame) frame = requestAnimationFrame(check)
    }
    check()
    const observer = new MutationObserver(routine)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['role', 'aria-modal', 'hidden', 'style'],
    })
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [visible, tabId])

  // Place the native page over the pane while it is visible; take it off screen when it is not.
  useEffect(() => {
    if (!tabId) return
    const element = area.current
    if (!visible || covered || !element) {
      void ramu.invoke('browser.hide', host, taskId, tabId).catch(() => {})
      return
    }
    const place = () => {
      const rect = element.getBoundingClientRect()
      void ramu
        .invoke('browser.show', host, taskId, tabId, { x: rect.x, y: rect.y, width: rect.width, height: rect.height })
        .catch(() => {})
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(element)
    window.addEventListener('resize', place)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
      void ramu.invoke('browser.hide', host, taskId, tabId).catch(() => {})
    }
  }, [visible, covered, tabId, host, taskId])

  const call = (method: 'browser.back' | 'browser.forward' | 'browser.reload') =>
    tabId && void run(() => ramu.invoke(method, host, taskId, tabId))
  // Closing a tab keeps the pane while the thread has other tabs; the last one closes the pane too.
  const performCloseOther = async (entry: BrowserTabInfo) => {
    // A close the host refused leaves the tab open, so the pane stays on it.
    const closed = await run(async () => {
      await ramu.invoke('browser.close', host, taskId, entry.id)
      return true
    })
    if (!closed) return
    rememberClosedTabs(host, taskId, [entry])
    const rest = threadTabs.filter((candidate) => candidate.id !== entry.id)
    if (entry.id !== tabId) return
    if (!rest.length) return ws.closeView(taskId, view.id)
    startingNew.current = false
    setTab(rest[0]!)
    setAddress(rest[0]!.url)
  }

  const select = (entry: BrowserTabInfo) => {
    navigationGeneration.current++
    startingNew.current = false
    setTab(entry)
    setAddress(entry.url)
    setError(null)
  }
  const performCloseMany = async (doomed: BrowserTabInfo[], keep: BrowserTabInfo) => {
    const gone: BrowserTabInfo[] = []
    await run(async () => {
      for (const entry of doomed) {
        await ramu.invoke('browser.close', host, taskId, entry.id)
        gone.push(entry)
      }
    })
    rememberClosedTabs(host, taskId, gone)
    if (gone.some((entry) => entry.id === tabId)) select(keep)
  }
  const requestClose = (doomed: BrowserTabInfo[], keep?: BrowserTabInfo) => {
    if (!doomed.length) return
    if (doomed.some((entry) => entry.controller === 'agent')) {
      setConfirmClose({ doomed, keep })
      return
    }
    if (keep) void performCloseMany(doomed, keep)
    else void performCloseOther(doomed[0]!)
  }
  const tabActions: BrowserTabActions = {
    select,
    close: (entry) => requestClose([entry]),
    closeOthers: (entry) =>
      requestClose(
        threadTabs.filter((other) => other.id !== entry.id),
        entry,
      ),
    closeToRight: (entry) =>
      requestClose(threadTabs.slice(threadTabs.findIndex((other) => other.id === entry.id) + 1), entry),
    duplicate: (entry) =>
      void run(() => ramu.invoke('browser.open', host, taskId, entry.url, entry.profileId)).then((opened) => {
        if (opened) select(opened.tab)
      }),
    reload: (entry) => {
      if (entry.id !== tabId) select(entry)
      void run(() => ramu.invoke('browser.reload', host, taskId, entry.id))
    },
    openExternal: (entry) => void run(() => ramu.invoke('app.openExternal', entry.url)),
    newTab,
    reopenClosed: hasClosedTab(host, taskId)
      ? () => {
          const page = takeClosedTab(host, taskId)
          if (!page) return
          void run(() => ramu.invoke('browser.open', host, taskId, page.url, page.profileId)).then((opened) => {
            if (opened) select(opened.tab)
          })
        }
      : undefined,
  }
  // The one step offered beside a failure: the action's own next step, Retry for a list that would not load, Reload for
  // a page that stopped working.
  const failedStep = problem?.next ?? listError?.next ?? null
  const nextStep: { label: string; run(): void } | null = failedStep
    ? {
        label: t(BROWSER_NEXT_STEP_LABEL[failedStep]),
        run: () => {
          const again = failed.current?.again
          setError(null)
          if (failedStep === 'reopen') return void (tabActions.reopenClosed ?? newTab)()
          if (failedStep === 'reload' && tab) return tabActions.reload(tab)
          if (failedStep === 'retry' && again) return again()
          setAttempt((value) => value + 1)
        },
      }
    : tab?.crashed && !error && !listError
      ? { label: t('Reload'), run: () => tabActions.reload(tab) }
      : null
  const take = async () => {
    if (!tabId) return
    const next = await run(() => ramu.invoke('browser.takeControl', host, taskId, tabId))
    if (next) setTab(next)
  }

  const release = async () => {
    if (!tabId) return
    const next = await run(() => ramu.invoke('browser.giveControl', host, taskId, tabId))
    if (next) setTab(next)
  }

  const [pickingHere, setPickingHere] = useState(false)
  const picking = pickingHere || !!tab?.picking
  const [pickNotice, setPickNotice] = useState<string | null>(null)
  useEffect(() => {
    if (!pickNotice) return
    const timer = setTimeout(() => setPickNotice(null), BLOCKED_NOTICE_MS)
    return () => clearTimeout(timer)
  }, [pickNotice])
  const cancelPick = useCallback(() => {
    if (tabId) void ramu.invoke('browser.cancelPick', host, taskId, tabId).catch(() => {})
  }, [host, taskId, tabId])
  // The page keeps focus with the app, so Escape reaches this window rather than the page while picking.
  useEffect(() => {
    if (!picking) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancelPick()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [picking, cancelPick])
  /** Picks an element in the page; it joins this thread's message box, or goes to the agent that asked for it. */
  const pick = async () => {
    if (!tabId) return
    if (picking) return cancelPick()
    const source = scope
    setPickNotice(null)
    setError(null)
    setPickingHere(true)
    try {
      const picked = await ramu.invoke('browser.pick', host, taskId, tabId)
      if (!picked || latestScope.current !== source) return
      if (picked.forAgent) return setPickNotice(t('Sent to the agent.'))
      const image = picked.image
        ? await executionHost
            .invoke('attachments.add', `${picked.element.tag}-element.jpg`, picked.image.data)
            .catch(() => undefined)
        : undefined
      const attachment: ElementAttachment = { ...picked.element, id: crypto.randomUUID(), ...(image ? { image } : {}) }
      const state = ws.taskUi[taskId]
      const chats = (state?.views ?? []).flatMap((entry) => (entry.kind === 'agent' ? [entry] : []))
      const chat = chats.find((entry) => entry.id === state?.activeAgentViewId) ?? chats.at(-1)
      if (!chat) return setError(t("Open this thread's conversation, then pick the element again."))
      if (!sendElementToChat(host, chat.sessionId, attachment)) ws.activateView(taskId, chat.id)
      setPickNotice(t('Added to the message box.'))
    } catch (reason) {
      if (latestScope.current === source) fail(reason)
    } finally {
      if (latestScope.current === source) setPickingHere(false)
    }
  }
  const declinePick = () => {
    if (tabId) void run(() => ramu.invoke('browser.declinePick', host, taskId, tabId))
  }

  const answerDialog = async (accept: boolean) => {
    if (!websiteDialog || !tabId || dialogBusy) return
    const source = scope,
      epoch = viewEpoch.current
    setDialogBusy(true)
    try {
      await ramu.invoke(
        'browser.handleDialog',
        host,
        taskId,
        tabId,
        websiteDialog.id,
        accept,
        websiteDialog.type === 'prompt' && accept ? dialogText : undefined,
      )
      if (latestScope.current === source && viewEpoch.current === epoch) setWebsiteDialog(null)
    } catch (reason) {
      if (latestScope.current === source && viewEpoch.current === epoch) fail(reason)
    } finally {
      if (latestScope.current === source && viewEpoch.current === epoch) setDialogBusy(false)
    }
  }

  // The start page beside the thread's other tabs is a tab of its own, which closing leaves for the last of them.
  const blank = listed && !tab && !busy && threadTabs.length > 0
  const newTabTool: ToolItem = {
    id: 'newTab',
    label: t('New browser tab'),
    icon: <Plus size={14} />,
    className: 'browser-tab-new',
    disabled: busy,
    onSelect: newTab,
  }
  const page: ToolItem[] = tab
    ? [
        {
          id: 'pick',
          label: picking ? t('Stop picking') : t('Pick element'),
          icon: <MousePointerClick size={14} className={picking ? 'text-primary' : undefined} />,
          pressed: picking,
          disabled: busy || tab.crashed || !!tab.resting,
          onSelect: () => void pick(),
        },
        {
          id: 'external',
          label: t('Open in system browser'),
          icon: <ArrowUpRight size={14} />,
          onSelect: () => void run(() => ramu.invoke('app.openExternal', tab.url)),
        },
      ]
    : []
  // With no strip there is no tab to close from, so the single page closes from the toolbar.
  const single: ToolItem[] =
    tab && threadTabs.length <= 1
      ? [
          newTabTool,
          {
            id: 'close',
            label: t('Close tab'),
            icon: <X size={14} />,
            disabled: busy,
            onSelect: () => requestClose([tab]),
          },
        ]
      : []
  const ids: BarTool[] = ['forward', 'reload', 'downloads', ...[...page, ...single].map(({ id }) => id)]
  const [layout, barRef] = useBarLayout({
    tools: ids,
    host: false,
    kept: downloadsWait ? 'downloads' : undefined,
  })
  const tools: ToolItem[] = [
    {
      id: 'forward',
      label: t('Forward'),
      icon: <ArrowRight size={14} />,
      disabled: !tabId || busy || !usable(tab),
      onSelect: () => call('browser.forward'),
    },
    {
      id: 'reload',
      label: t('Reload'),
      icon: <RotateCw size={14} />,
      disabled: !tabId || busy || !usable(tab),
      onSelect: () => call('browser.reload'),
    },
    {
      id: 'downloads',
      label: t('Downloads'),
      icon: null,
      onSelect: () => afterMenuCloses(() => setDownloadsOpen(true)),
      button: (
        <BrowserDownloads
          key={`${host}:${taskId}`}
          host={host}
          taskId={taskId}
          tabId={tabId}
          human={usable(tab)}
          place={{
            open: downloadsOpen,
            onOpenChange: setDownloadsOpen,
            menu: layout.menu.has('downloads') ? barMenu : null,
          }}
          onWaits={setDownloadsWait}
        />
      ),
    },
    ...page,
    ...single,
  ]
  // The downloads stay in the tree behind the menu, to say when one runs.
  const shown = tools.filter(({ id }) => id === 'downloads' || !layout.menu.has(id))
  return (
    <div ref={pane} className="browser-view flex min-h-0 min-w-0 flex-1 flex-col">
      {/* One page needs no strip under the pane's own Browser tab: New tab then sits in the toolbar. */}
      {(threadTabs.length > 1 || blank) && (
        <div
          role="tablist"
          aria-label={t('Browser tabs')}
          className="flex flex-none items-center gap-1 overflow-x-auto border-b border-(--line) px-2 py-1"
        >
          {threadTabs.map((entry, index) => (
            <BrowserTabChip
              key={entry.id}
              tab={entry}
              index={index}
              count={threadTabs.length}
              active={entry.id === tabId}
              disabled={busy}
              actions={tabActions}
            />
          ))}
          {blank ? <BlankTabChip onClose={() => select(threadTabs.at(-1)!)} /> : toolButton(newTabTool)}
        </div>
      )}
      {websiteDialog && (
        <div className="flex flex-none flex-col gap-2 border-b border-(--line) bg-fill p-3" role="alert">
          <strong className="text-control">{t('Website dialog')}</strong>
          <p className="m-0 whitespace-pre-wrap text-control">{websiteDialog.message}</p>
          <span className="text-caption text-muted-foreground">{t('This message comes from the website.')}</span>
          {websiteDialog.type === 'prompt' && (
            <Input
              aria-label={t('Website prompt answer')}
              value={dialogText}
              maxLength={20000}
              disabled={dialogBusy || !(mine(tab) || tab?.free)}
              onChange={(event) => setDialogText(event.target.value)}
            />
          )}
          <div className="flex gap-2">
            {mine(tab) || tab?.free ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={dialogBusy}
                  onClick={() => void answerDialog(false)}
                >
                  {t('Dismiss')}
                </Button>
                <Button type="button" size="sm" disabled={dialogBusy} onClick={() => void answerDialog(true)}>
                  {t('Accept')}
                </Button>
              </>
            ) : (
              <p className="m-0 text-caption text-muted-foreground">{t(CONTROL_FIRST.dialog)}</p>
            )}
          </div>
        </div>
      )}
      <form
        ref={barRef}
        className="flex flex-none items-center gap-1 border-b border-(--line) px-2 py-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          if (tab && !usable(tab)) return
          void open(address)
        }}
      >
        {backButton(!tabId || busy || !usable(tab), () => call('browser.back'))}
        {shown.filter(({ id }) => NAVIGATES.has(id)).map(toolButton)}
        <AddressField
          field={addressField}
          aria-label={t('Web address')}
          disabled={!!tab && !usable(tab)}
          value={address}
          onFocus={() => {
            editingAddress.current = true
          }}
          onBlur={() => {
            editingAddress.current = false
          }}
          onChange={(event) => setAddress(event.target.value)}
        >
          {tab && (
            <ControlBar
              bar={bar}
              nudged={nudged}
              busy={busy}
              words={layout.control}
              onTake={() => void take()}
              onRelease={() => void release()}
            />
          )}
        </AddressField>
        {shown.filter(({ id }) => !NAVIGATES.has(id)).map(toolButton)}
        <BarMenu tools={tools.filter(({ id }) => layout.menu.has(id))} anchor={barMenu} />
      </form>
      {tab?.pickRequest && !picking && (
        <div
          role="alert"
          className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-(--line) bg-accent px-3 py-1.5 text-caption text-accent-foreground"
        >
          <span className="min-w-0 flex-1">{t('The agent asks you to pick: {0}', { 0: tab.pickRequest })}</span>
          <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={declinePick}>
            {t('Not now')}
          </Button>
          <Button type="button" size="sm" disabled={busy} onClick={() => void pick()}>
            <MousePointerClick size={14} />
            {t('Pick element')}
          </Button>
        </div>
      )}
      {(picking || pickNotice) && (
        <div
          role="status"
          className="flex flex-none items-center gap-2 border-b border-(--line) px-3 py-1 text-caption text-muted-foreground"
        >
          <span className="min-w-0 flex-1">
            {picking ? t('Point at an element to see its box, then click it. Esc cancels.') : pickNotice}
          </span>
          {picking && (
            <Button type="button" size="xs" variant="secondary" onClick={cancelPick}>
              {t('Cancel')}
            </Button>
          )}
        </div>
      )}
      {(error || listError || tab?.crashed) && (
        <div className="flex flex-none items-center gap-2 px-3 py-1 text-caption text-muted-foreground" role="alert">
          <span className="min-w-0 flex-1">
            {error ?? listError?.text ?? t('This page stopped working. Reload it.')}
          </span>
          {nextStep && (
            <Button type="button" size="xs" variant="secondary" disabled={busy} onClick={nextStep.run}>
              {nextStep.label}
            </Button>
          )}
        </div>
      )}

      {/* The page is a view of the system above this one, so its outline is drawn in a gap that is always there. */}
      <div
        className={cn(
          'flex min-h-0 flex-1 flex-col border',
          tab?.controller === 'agent' && !tab.crashed ? 'border-brand' : 'border-transparent',
        )}
      >
        <div ref={area} className="min-h-0 flex-1" aria-label={t('Page')}>
          {tab && covered && (
            <p className="m-0 p-6 text-center text-muted-foreground">
              {t('The page returns when this dialog closes.')}
            </p>
          )}
          {!tab &&
            (!listed || busy ? (
              <div className="flex items-center justify-center gap-2 p-6 text-muted-foreground">
                <LoadingIcon />
                <span>{busy ? t('Opening page…') : t('Loading…')}</span>
              </div>
            ) : (
              <BrowserStart
                taskId={taskId}
                engine="desktop"
                profileId={profile}
                onProfile={setPicked}
                onOpen={(url, as) => void open(url, as)}
                onShown={() => focusAddress(() => addressField.current)}
              />
            ))}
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
            if (pending.keep) void performCloseMany(pending.doomed, pending.keep)
            else if (pending.doomed[0]) void performCloseOther(pending.doomed[0])
          }}
        >
          <p className="m-0 text-body text-muted-foreground">
            {t('The agent is currently using this browser tab. Closing it may interrupt what it is doing.')}
          </p>
        </Dialog>
      )}
    </div>
  )
}
