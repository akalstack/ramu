import { keepReading, lastReading } from '../lib/lastReading'
import { StatusGlyph } from '@/components/status-glyph'
import { useEffect, useState } from 'react'
import { Globe, PictureInPicture2, Plus, X } from '@/icons'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import { controlHolder, controlRowText, turnOpen } from '@ramu/shared/control/status'
import { useHostTask } from '../workspace/workspace'
import { ramu } from '../ipc'
import { ownHostId } from '../hosts'
import { isDeviceTool } from '@ramu/shared/chat/deviceTools'
import { ramuTool } from '@ramu/shared/chat/ramuTools'
import { Dialog } from '../Menu'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace, useHostRuntime } from '../workspace/workspace'
import { Button } from '@/components/desktop-button'
import { openBrowser, seenPresented, usePresentedTab } from '../views/browserPane'
import { ComposerTraySection, TRAY_LIST_CLASS, TrayNote, TrayRow } from '../composer/ComposerTraySection'
import { floatLiveView } from '../liveView/liveViewStore'
import { OPEN_BROWSER_EVENT, takeWaitingBrowser } from './openActionPlace'
import { useAppSettings } from '../settings/AppSettings'

/**
 * The thread's browser tabs: the host browser's while it is on, otherwise this desktop's own browser for its own host.
 * One or the other, never both, so a tab is listed once.
 */
export async function readThreadTabs(
  invoke: ReturnType<typeof useHost>['invoke'],
  host: string,
  taskId: string,
): Promise<{ tabs: BrowserTabInfo[]; hostBrowser: boolean }> {
  const status = await invoke('hostBrowser.status').catch(() => null)
  // A host with its own browser reports an engine; a browserless one does not.
  if (status?.engine)
    return {
      tabs: (await invoke('hostBrowser.list', taskId)).map((tab) => ({ ...tab, hostId: host })),
      hostBrowser: true,
    }
  // Another host's agent uses that host's own desktop browser, which the host reports without a picture or control.
  return {
    tabs:
      host === ownHostId()
        ? await ramu.invoke('browser.list', host, taskId)
        : (await invoke('browser.activity', taskId)).tabs,
    hostBrowser: false,
  }
}

/** Native tabs remain discoverable after an agent turn, without activating background threads or hosts. */
export function useBrowserActivity(taskId: string | undefined, visible: boolean) {
  const { id: host, invoke } = useHost()
  const events = useHostRuntime()
  const scope = `${host}:${taskId ?? ''}`
  const [reading, setReading] = useState<{
    scope: string
    tabs: BrowserTabInfo[]
    stale: boolean
    hostBrowser?: boolean
  }>({
    scope,
    tabs: [],
    stale: false,
  })
  useEffect(() => {
    if (!taskId || !visible) return
    let active = true,
      revision = 0
    const load = async () => {
      const mine = ++revision
      try {
        const { tabs, hostBrowser } = await readThreadTabs(invoke, host, taskId)
        if (!active || mine !== revision) return
        keepReading('browser', scope, tabs)
        setReading({ scope, tabs, stale: false, hostBrowser })
      } catch {
        if (active && mine === revision)
          setReading((previous) =>
            previous.scope === scope ? { ...previous, stale: true } : { scope, tabs: [], stale: true },
          )
      }
    }
    void load()
    const off = ramu.on('browser:changed', () => {
      void load()
    })
    const offHost = events.on('hostBrowser:changed', () => void load())
    // Another host's desktop announces its browser only to itself; the agent's browser calls say when it changed.
    const calls = new Set<string>()
    const offCalls = events.on('agent:event', ({ event }) => {
      if (event.kind === 'tool-use' && isDeviceTool(ramuTool(event)?.name ?? event.name)) {
        calls.add(event.toolUseId)
        void load()
      } else if (event.kind === 'tool-result' && calls.delete(event.toolUseId)) void load()
    })
    return () => {
      active = false
      off()
      offHost()
      offCalls()
    }
  }, [scope, host, taskId, visible, invoke, events])
  const fresh = reading.scope === scope
  return {
    taskId,
    tabs: fresh ? reading.tabs : (lastReading<BrowserTabInfo[]>('browser', scope) ?? []),
    stale: !fresh || reading.stale,
    /** Closes one tab where it lives: the host's browser while it is on, otherwise this desktop's own. */
    close(tab: BrowserTabInfo): void {
      if (!taskId) return
      void (
        fresh && reading.hostBrowser
          ? invoke('hostBrowser.close', taskId, tab.id)
          : ramu.invoke('browser.close', host, taskId, tab.id)
      ).catch(() => {})
    },
  }
}

/** Shows a tab in the thread's browser pane, reusing the pane that already holds it. */
export const showBrowserTab = openBrowser

/** A tab nobody uses is named by its title and address alone. */
const tabDetail = (tab: BrowserTabInfo, waiting: boolean, turn: boolean) => {
  const status = waiting ? 'Ready for you to look' : controlRowText(controlHolder(tab), 'page', turn)
  return status ? `${t(status)} · ${tab.url}` : tab.url
}

function CloseBrowserTabButton({
  tab,
  disabled,
  onClose,
}: {
  tab: BrowserTabInfo
  disabled: boolean
  onClose: (tab: BrowserTabInfo) => void
}) {
  useLanguage()
  const [confirming, setConfirming] = useState(false)
  return (
    <>
      <Button
        variant="ghost"
        size="icon-xs"
        className="icon small-icon shrink-0"
        aria-label={t('Close tab')}
        title={t('Close tab')}
        disabled={disabled}
        onClick={() => (tab.controller === 'agent' ? setConfirming(true) : onClose(tab))}
      >
        <X size={14} />
      </Button>
      {confirming && (
        <Dialog
          title={t('Close tab while the agent is using it?')}
          confirmLabel={t('Close tab')}
          danger
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false)
            onClose(tab)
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

/**
 * Opens the browser tab a question asked for where this host's workspace was not at hand (another host's thread in
 * Needs you), once the thread shows; drawn apart from the tray, which shows only when the thread has tabs.
 */
export function OpenAskedBrowser({ taskId }: { taskId: string }) {
  const ws = useWorkspace()
  useEffect(() => {
    const show = () => {
      const tabId = takeWaitingBrowser(taskId)
      if (tabId !== undefined) openBrowser(ws, taskId, tabId ? { id: tabId } : undefined)
    }
    show()
    const onAsk = (event: Event) => {
      if ((event as CustomEvent<{ taskId: string }>).detail.taskId === taskId) show()
    }
    window.addEventListener(OPEN_BROWSER_EVENT, onAsk)
    return () => window.removeEventListener(OPEN_BROWSER_EVENT, onAsk)
  }, [taskId, ws])
  return null
}

export function BrowserActivity({ state }: { state: ReturnType<typeof useBrowserActivity> }) {
  useLanguage()
  const ws = useWorkspace()
  const { id: host } = useHost()
  const liveView = useAppSettings().preferences.liveViewDesktop
  const presented = usePresentedTab(host, state.taskId)
  const turn = turnOpen(useHostTask(state.taskId)?.status)
  if (!state.taskId || !state.tabs.length) return null
  const taskId = state.taskId
  const ready = !state.stale && state.tabs.some((tab) => tab.id === presented)
  return (
    <ComposerTraySection
      aria-label={t('Browser')}
      title={t('Browser')}
      count={state.tabs.length}
      live={!state.stale && state.tabs.some((tab) => tab.controller === 'agent')}
      needsYou={ready}
      icon={<Globe />}
      actions={
        !state.stale && (
          <>
            {liveView && (
              <Button
                variant="ghost"
                size="icon-xs"
                className="icon small-icon"
                aria-label={t('Float')}
                title={t('Float: keep a live view in the corner')}
                onClick={() => floatLiveView(host, taskId)}
              >
                <PictureInPicture2 size={14} />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-xs"
              className="icon small-icon"
              aria-label={t('New browser tab')}
              onClick={() => openBrowser(ws, taskId, 'new')}
            >
              <Plus size={14} />
            </Button>
          </>
        )
      }
    >
      {state.stale && <TrayNote>{t('Offline · last-known activity')}</TrayNote>}
      <ul className={TRAY_LIST_CLASS}>
        {state.tabs.map((tab) => {
          const waiting = ready && tab.id === presented
          return (
            <TrayRow
              key={tab.id}
              lead={
                waiting || (!state.stale && tab.controller === 'agent') ? (
                  <StatusGlyph status={waiting ? 'needs-you' : 'running'} size={12} label={null} />
                ) : (
                  <Globe size={14} />
                )
              }
              title={tab.title || tab.url}
              tooltip={tab.title ? `${tab.title}\n${tab.url}` : tab.url}
              detail={tabDetail(tab, waiting, turn)}
              disabled={state.stale}
              label={t('Open browser')}
              onClick={() => {
                seenPresented(host, taskId)
                showBrowserTab(ws, taskId, tab)
              }}
              actions={<CloseBrowserTabButton tab={tab} disabled={state.stale} onClose={state.close} />}
            />
          )
        })}
      </ul>
    </ComposerTraySection>
  )
}
