import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, Hand, LoaderCircle, MousePointerClick, Plus, RotateCw, X } from '@/icons'
import { Dialog } from '../Menu'
import type { BrowserDialog } from '@ramu/shared/browserBridge'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import type { ViewDescriptor } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { t, useLanguage } from '../i18n'
import { ramu, bridge } from '../ipc'
import { errorText } from '../lib/errors'
import {
  BROWSER_NEXT_STEP_LABEL,
  browserViewerProblem,
  type BrowserViewerProblem,
} from '@ramu/shared/browserViewerProblem'
import { addressFrom } from '@ramu/shared/browserLinks'
import { openOverlays, paneCovered } from './browserOverlay'
import { NEW_TAB, onWantedTab, seenPresented, takeWantedTab, usePresentedTab } from './browserPane'
import { onBrowserNavigation, takeBrowserNavigation } from './browserNavigation'
import { BrowserTabChip, type BrowserTabActions } from './BrowserTabChip'
import { BrowserDownloads } from './BrowserDownloads'
import { hasClosedTab, rememberClosedTabs, takeClosedTab } from '@ramu/shared/closedBrowserTabs'
import { HostBrowserView } from './HostBrowserView'
import { useSearchEngine } from './searchEngine'
import { useAppSettings } from '../settings/AppSettings'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { sendElementToChat } from '../chat/elementToChat'
import type { ElementAttachment } from '@ramu/shared/chat/elementContext'

/** A person controls the tab from this computer, rather than from another of their devices. */
const mine = (tab: BrowserTabInfo | null | undefined) => tab?.controller === 'human' && tab.controlledHere !== false
/** The person can use the page now: it is theirs here, or nobody drives it and using it makes it theirs. */
const usable = (tab: BrowserTabInfo | null | undefined) => !!tab && (tab.free || (mine(tab) && tab.inputReady))
const controllerText = (tab: BrowserTabInfo) =>
  tab.controller === 'agent'
    ? t('The agent is using this page. Take over to use it now.')
    : tab.controller === 'human'
      ? mine(tab)
        ? t('You are using this page. The agent picks it up again when it needs it and you have stopped.')
        : t('Another of your devices has control. Take over to use it here.')
      : tab.released
        ? t('You handed this page back. Take over to use it yourself.')
        : ''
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
  // New tabs follow the profile chosen in Settings → Browser; it is not picked per tab here.
  const { preferences } = useAppSettings()
  const profile = view.profileId ?? preferences.agentBrowser?.defaultProfileId ?? 'default'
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
  const [threadTabs, setThreadTabs] = useState<BrowserTabInfo[]>([])
  const [listError, setListError] = useState<BrowserViewerProblem | null>(null)
  // Retry starts reading the thread's tabs over.
  const [attempt, setAttempt] = useState(0)
  const [address, setAddress] = useState(view.url ?? '')
  // A failure keeps its next step (Retry, Open again, Take over); a plain notice has none.
  const [problem, setProblem] = useState<BrowserViewerProblem | null>(null)
  const error = problem?.text ?? null
  const setError = useCallback((text: string | null) => setProblem(text === null ? null : { text, next: null }), [])
  const fail = useCallback((reason: unknown) => {
    const found = browserViewerProblem(errorText(reason))
    setProblem({ text: t(found.text), next: found.next })
  }, [])
  const [busy, setBusy] = useState(false)
  const [confirmClose, setConfirmClose] = useState<{ doomed: BrowserTabInfo[]; keep?: BrowserTabInfo } | null>(null)
  const area = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const [covered, setCovered] = useState(false)
  const tabId = tab?.id
  // The page is a native view over the pane, so a click it refused can't be answered on top of it. The control line
  // above it stands out for a moment instead, with Take over beside it. Only a click made while the pane is open counts.
  const [nudged, setNudged] = useState(false)
  const blockedAt = tab?.blockedAt
  const seenBlock = useRef<{ tab?: string; at?: number }>({})
  useEffect(() => {
    const seen = seenBlock.current
    seenBlock.current = { tab: tabId, at: blockedAt }
    if (!blockedAt || seen.tab !== tabId || seen.at === blockedAt) return
    setNudged(true)
    const timer = setTimeout(() => setNudged(false), BLOCKED_NOTICE_MS)
    return () => clearTimeout(timer)
  }, [tabId, blockedAt])
  const blockedNotice = nudged && tab && !usable(tab) && !tab.paused ? controllerText(tab) : ''

  const run = useCallback(
    async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
      const epoch = viewEpoch.current
      setError(null)
      setBusy(true)
      try {
        const result = await work()
        return latestScope.current === scope && viewEpoch.current === epoch ? result : undefined
      } catch (reason) {
        if (latestScope.current === scope && viewEpoch.current === epoch) fail(reason)
        return undefined
      } finally {
        if (latestScope.current === scope && viewEpoch.current === epoch) setBusy(false)
      }
    },
    [scope, setError, fail],
  )

  const open = useCallback(
    async (raw: string) => {
      const url = addressFrom(raw, search.template)
      if (!url) return setError(t('Enter a web address or something to search for.'))
      if (tabId) {
        const next = await run(() => ramu.invoke('browser.navigate', host, taskId, tabId, url))
        if (next) {
          setTab(next)
          setAddress(next.url)
        }
        return
      }
      const opened = await run(() => ramu.invoke('browser.open', host, taskId, url, profile))
      if (opened) {
        startingNew.current = false
        setTab(opened.tab)
        setAddress(opened.tab.url)
        if (opened.profileFellBack)
          setError(t('The selected profile is no longer available. This tab opened in Default.'))
      }
    },
    [host, taskId, tabId, run, profile, search.template, setTab, setError],
  )

  // A new tab opens the search engine's own page, ready to search from, rather than an empty pane.
  const newTab = useCallback(async () => {
    let home: string
    try {
      home = new URL(search.template).origin
    } catch {
      home = 'https://duckduckgo.com'
    }
    startingNew.current = false
    const opened = await run(() => ramu.invoke('browser.open', host, taskId, home, profile))
    if (!opened) return
    setTab(opened.tab)
    setAddress('')
    editingAddress.current = false
  }, [host, taskId, profile, run, search.template, setTab])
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
        const tabs = await ramu.invoke('browser.list', host, taskId)
        if (!active || mine !== revision) return
        setThreadTabs(tabs)
        setListed(true)
        setListError(null)
        const requestedURL = takeBrowserNavigation(view.id, taskId)
        if (requestedURL) {
          const generation = ++navigationGeneration.current
          const opened = await run(() => ramu.invoke('browser.open', host, taskId, requestedURL, profile))
          if (active && generation === navigationGeneration.current && opened) {
            setTab(opened.tab)
            setAddress(opened.tab.url)
          }
          return
        }
        const want = takeWantedTab(view.id)
        if (want === NEW_TAB) {
          void newTabRef.current()
          return
        }
        const current =
          (want ? tabs.find((candidate) => candidate.id === want) : undefined) ??
          tabs.find((candidate) => candidate.id === (chosen.current ?? tabId ?? view.tabId)) ??
          (!tabId && !view.tabId && !view.url && !startingNew.current ? tabs[0] : undefined)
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
          setListError({ text: t(found.text), next: found.next })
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
  }, [host, taskId, tabId, visible, view.id, view.tabId, view.url, profile, run, setTab, attempt])

  // Restored panes retain their address without loading a website.
  useEffect(() => {
    setTab(null)
    setThreadTabs([])
    setListed(false)
    setWebsiteDialog(null)
    setDialogBusy(false)
    setListError(null)
    startingNew.current = false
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
    newTab: () => void newTab(),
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
          setError(null)
          if (failedStep === 'reopen') return void (tabActions.reopenClosed ?? (() => void newTab()))()
          if (failedStep === 'take') return void take()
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

  const newTabButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className="browser-tab-new"
      aria-label={t('New browser tab')}
      title={t('New browser tab')}
      disabled={busy}
      onClick={() => void newTab()}
    >
      <Plus size={14} />
    </Button>
  )
  return (
    <div ref={pane} className="browser-view flex min-h-0 min-w-0 flex-1 flex-col">
      {/* One page needs no strip under the pane's own Browser tab: New tab then sits in the toolbar. */}
      {threadTabs.length > 1 && (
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
          {newTabButton}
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
              <Button type="button" variant="secondary" size="sm" onClick={() => void take()}>
                {t('Take over')}
              </Button>
            )}
          </div>
        </div>
      )}
      <form
        className="@container/bar flex flex-none items-center gap-1 border-b border-(--line) px-2 py-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          if (tab && !usable(tab)) return
          void open(address)
        }}
      >
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('Back')}
          disabled={!tabId || busy || !usable(tab)}
          onClick={() => call('browser.back')}
        >
          <ArrowLeft size={14} />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('Forward')}
          disabled={!tabId || busy || !usable(tab)}
          onClick={() => call('browser.forward')}
        >
          <ArrowRight size={14} />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('Reload')}
          disabled={!tabId || busy || !usable(tab)}
          onClick={() => call('browser.reload')}
        >
          <RotateCw size={14} />
        </Button>
        <Input
          size="sm"
          aria-label={t('Web address')}
          placeholder={t('Search or enter a web address')}
          disabled={!!tab && !usable(tab)}
          value={address}
          onFocus={() => {
            editingAddress.current = true
          }}
          onBlur={() => {
            editingAddress.current = false
          }}
          onChange={(event) => setAddress(event.target.value)}
          className="min-w-0 flex-1"
        />
        <BrowserDownloads key={`${host}:${taskId}`} host={host} taskId={taskId} tabId={tabId} human={usable(tab)} />
        {tab && (
          <Button
            type="button"
            variant={picking ? 'secondary' : 'ghost'}
            size="icon-sm"
            aria-label={picking ? t('Stop picking') : t('Pick element')}
            title={picking ? t('Stop picking') : t('Pick element')}
            aria-pressed={picking}
            disabled={busy || tab.crashed || !!tab.resting}
            onClick={() => void pick()}
          >
            <MousePointerClick size={14} className={picking ? 'text-primary' : undefined} />
          </Button>
        )}
        {/* A free tab needs no step: using it makes it yours. Taking over is for a page the agent or another device holds. */}
        {tab && !tab.free && (!mine(tab) || tab.paused) && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            title={t('Take over')}
            onClick={() => void take()}
          >
            <Hand size={14} />
            <span className="@max-[520px]/bar:sr-only">{t('Take over')}</span>
          </Button>
        )}
        {mine(tab) && tab?.inputReady && (
          // Shown while this person holds the page: the filled hand says so, beside the step that hands it back.
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            title={t('Let the agent continue')}
            onClick={() => void release()}
          >
            <Hand size={14} className="text-primary" fill="currentColor" aria-hidden />
            <span className="@max-[520px]/bar:sr-only">{t('Let the agent continue')}</span>
          </Button>
        )}
        {tab && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('Open in system browser')}
            onClick={() => void run(() => ramu.invoke('app.openExternal', tab.url))}
          >
            <ArrowUpRight size={14} />
          </Button>
        )}
        {threadTabs.length <= 1 && newTabButton}
        {/* With no strip there is no tab to close from, so the single page closes from the toolbar. */}
        {tab && threadTabs.length <= 1 && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('Close tab')}
            title={t('Close tab')}
            disabled={busy}
            onClick={() => requestClose([tab])}
          >
            <X size={14} />
          </Button>
        )}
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
      {blockedNotice && !error && !listError && !tab?.crashed ? (
        <div
          role="alert"
          className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-(--line) bg-accent px-3 py-1.5 text-caption text-accent-foreground"
        >
          <span className="min-w-0 flex-1">{blockedNotice}</span>
          <Button type="button" size="sm" disabled={busy} onClick={() => void take()}>
            <Hand size={14} />
            {t('Take over')}
          </Button>
        </div>
      ) : (
        (error || listError || tab?.crashed || (tab && (tab.free || tab.released || controllerText(tab)))) && (
          <div
            className="flex flex-none items-center gap-2 px-3 py-1 text-caption text-muted-foreground"
            role={error || listError || tab?.crashed ? 'alert' : 'status'}
          >
            <span className="min-w-0 flex-1">
              {error ??
                listError?.text ??
                (tab?.paused
                  ? t('Control disconnected. Use the page to continue.')
                  : tab?.free
                    ? t('Free to use. The agent picks it up again when it needs it.')
                    : tab?.released
                      ? t('Handed back. The agent takes over on its next run.')
                      : tab?.crashed
                        ? t('This page stopped working. Reload it.')
                        : mine(tab) && !tab?.inputReady
                          ? t('Waiting for the current browser action to finish')
                          : tab
                            ? controllerText(tab)
                            : '')}
            </span>
            {nextStep && (
              <Button type="button" size="xs" variant="secondary" disabled={busy} onClick={nextStep.run}>
                {nextStep.label}
              </Button>
            )}
          </div>
        )
      )}

      <div ref={area} className="min-h-0 flex-1" aria-label={t('Page')}>
        {tab && covered && (
          <p className="m-0 p-6 text-center text-muted-foreground">{t('The page returns when this dialog closes.')}</p>
        )}
        {!tab &&
          (!listed || busy ? (
            <div className="flex items-center justify-center gap-2 p-6 text-muted-foreground">
              <LoaderCircle size={15} className="spin [animation:spin_0.9s_linear_infinite]" aria-hidden />
              <span>{busy ? t('Opening page…') : t('Loading…')}</span>
            </div>
          ) : (
            <p className="m-0 p-6 text-center text-muted-foreground">
              {t('Choose a tab or enter an address to open a page.')}
            </p>
          ))}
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
