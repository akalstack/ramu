import { useEffect, useLayoutEffect, useState, type HTMLAttributes, type ReactNode } from 'react'
import { Ellipsis, ExternalLink, Globe, Monitor, PictureInPicture2, Smartphone, X } from '@/icons'
import { repeat } from '@ramu/shared/repeat'
import { readThreadScreens, screenWords } from '@ramu/shared/computerStatus'
import { livePlacement, livePosition, liveState, liveSurface, type LiveSurface } from '@ramu/shared/liveView'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { Menu, type MenuEntry } from '../Menu'
import { notifyError } from '../chat/Notifications'
import { readThreadTabs } from '../chat/BrowserActivity'
import { useViewOnly } from '../composer/useViewOnly'
import { t, useLanguage } from '../i18n'
import { ramu } from '../ipc'
import { useAppear } from '../lib/appear'
import { AgentPointerLayer, useAgentActs } from '../chat/AgentPointer'
import { errorText } from '../lib/errors'
import { useComputers } from '../workspace/computers'
import { useHostOverviews } from '../workspace/hostOverview'
import { HostProvider, useHost } from '../workspace/HostProvider'
import { onHostEvent } from '../workspace/workspace'
import { useHostSelection } from '../workspace/HostSelection'
import { useAppSettings } from '../settings/AppSettings'
import { closeLiveView, pinLiveSurface, placeLiveView, setLiveWindow, useLiveViewPin } from './liveViewStore'

const FRAME_MS = 1000
/** Inside Ramu's window the view keeps clear of its edges and of the title bar. */
const MARGIN = 16,
  TITLE_BAR = 56,
  NUDGE = 24
const boundsOf = () => ({ width: window.innerWidth, height: window.innerHeight, margin: MARGIN, top: TITLE_BAR })

/** What the thread has to show: its computer while granted, its test device, and its browser tabs. Read only while the view is open. */
function useSurfaces(taskId: string) {
  const { id: hostId, invoke } = useHost()
  const [screens, setScreens] = useState<Awaited<ReturnType<typeof readThreadScreens>>>({
    computer: null,
    device: null,
  })
  const [tabs, setTabs] = useState<(BrowserTabInfo & { host: boolean })[]>([])
  useEffect(() => {
    let live = true
    const read = async () => {
      const next = await readThreadScreens(invoke, taskId).catch(() => ({ computer: null, device: null }))
      const browser = await readThreadTabs(invoke, hostId, taskId).catch(() => ({ tabs: [], hostBrowser: false }))
      if (!live) return
      setScreens(next)
      setTabs(browser.tabs.map((tab) => ({ ...tab, host: browser.hostBrowser })))
    }
    void read()
    const stop = repeat(read, 3000)
    const offs = [
      onHostEvent(hostId, 'hostBrowser:changed', () => void read()),
      ramu.on('browser:changed', () => void read()),
    ]
    return () => {
      live = false
      for (const off of offs) off()
      stop()
    }
  }, [hostId, invoke, taskId])
  return { ...screens, tabs }
}

const pictureOf = (frame: { mimeType: string; data: string; width: number; height: number }) => ({
  src: `data:${frame.mimeType};base64,${frame.data}`,
  width: frame.width,
  height: frame.height,
})

/** The newest picture of the surface, sized for the view; nothing is read while the window is hidden. */
function useFrame(taskId: string, surface: LiveSurface | null, screen: string) {
  const { id: hostId, invoke } = useHost()
  const [image, setImage] = useState<{ src: string; width: number; height: number } | null>(null)
  const key = surface ? JSON.stringify(surface) : ''
  useEffect(() => {
    setImage(null)
    if (!surface) return
    let live = true
    let hash: string | undefined
    let timer: ReturnType<typeof setTimeout>
    const read = async () => {
      try {
        if (document.visibilityState === 'visible') {
          if (surface.kind !== 'browser') {
            const frame = await invoke('computer.frame', screen, ...(hash ? [hash] : []))
            hash = frame.hash
            if (live && !frame.unchanged) setImage(pictureOf(frame))
          } else {
            const frame = surface.host
              ? await invoke('hostBrowser.frame', taskId, surface.tabId)
              : await ramu.invoke('browser.preview', hostId, taskId, surface.tabId)
            if (live && frame) setImage(pictureOf(frame))
          }
        }
      } catch {
        // The header still says where things stand; the picture catches up on the next read.
      } finally {
        if (live) timer = setTimeout(() => void read(), FRAME_MS)
      }
    }
    void read()
    return () => {
      live = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the surface it shows
  }, [hostId, invoke, taskId, screen, key])
  return image
}

function Body({
  taskId,
  onOpen,
  onClose,
  inWindow,
  handle,
}: {
  taskId: string
  onOpen: () => void
  onClose: () => void
  inWindow: boolean
  /** Makes the header the handle that moves the view inside Ramu's window. */
  handle?: HTMLAttributes<HTMLDivElement>
}) {
  useLanguage()
  const pin = useLiveViewPin()
  const host = useHost()
  const viewOnly = useViewOnly()
  const computers = useComputers()
  const overview = useHostOverviews([host.id])[0]?.data
  const task = overview?.tasks.find((entry) => entry.id === taskId)
  const { computer, device, tabs } = useSurfaces(taskId)
  const surface = liveSurface(pin ?? {}, { computer: !!computer, device: !!device, tabs })
  // The screen on show, named exactly, so its picture is never the thread's other one.
  const session = surface?.kind === 'computer' ? computer : surface?.kind === 'device' ? device : null
  const image = useFrame(taskId, surface, session?.screen ?? taskId)
  const { pointer: screenPointer } = useAgentActs(session?.screen ?? null)
  const pointer =
    surface?.kind === 'browser' ? (tabs.find((tab) => tab.id === surface.tabId)?.pointer ?? null) : screenPointer
  const online = host.status === 'connected'
  const state = liveState(task, task?.goalState)
  const hostName = computers?.computers.find((entry) => entry.id === host.id)?.name ?? ''
  const stopAgent = async () => {
    try {
      const sessions = await host.invoke('agent.list', taskId)
      const session = sessions.filter((entry) => !entry.parentId).at(-1)
      if (session) await host.invoke('agent.stop', session.id)
    } catch (error) {
      notifyError(errorText(error))
    }
  }
  const stateText =
    state === 'needs-you'
      ? t('Needs you')
      : state === 'working'
        ? t('Working')
        : state === 'waiting'
          ? t('Waiting')
          : state === 'failed'
            ? t('Failed')
            : state === 'finished'
              ? t('Finished')
              : t('Idle')
  const surfaces: { key: string; label: string; icon: ReactNode; surface: LiveSurface; selected: boolean }[] = [
    ...(
      [
        ['computer', computer],
        ['device', device],
      ] as const
    ).flatMap(([kind, entry]) =>
      entry
        ? [
            {
              key: kind,
              label: entry.target.name || t(screenWords(entry.runtime.id).name),
              icon: kind === 'device' ? <Smartphone size={12} /> : <Monitor size={12} />,
              surface: { kind },
              selected: surface?.kind === kind,
            },
          ]
        : [],
    ),
    ...tabs.map((tab) => ({
      key: tab.id,
      label: tab.title || hostOf(tab.url) || t('Browser'),
      icon: <Globe size={12} />,
      surface: { kind: 'browser', tabId: tab.id, host: tab.host } as const,
      selected: surface?.kind === 'browser' && surface.tabId === tab.id,
    })),
  ]
  const shown = surfaces.find((entry) => entry.selected)
  const menu: MenuEntry[] = [
    ...(!viewOnly
      ? [
          {
            key: 'stop-agent',
            label: t('Stop the agent'),
            title: t('Stops the agent’s work in this thread.'),
            disabled: !online,
            onSelect: () => void stopAgent(),
          },
        ]
      : []),
    // Each screen in use keeps its own Stop, whichever one the view shows.
    ...(viewOnly ? [] : [computer, device]).flatMap((entry) =>
      entry
        ? [
            {
              key: `stop:${entry.runtime.id}`,
              label: t(screenWords(entry.runtime.id).stop),
              title: t(screenWords(entry.runtime.id).stopHelp),
              danger: true,
              onSelect: () =>
                void host.invoke('computer.revoke', entry.screen).catch((error) => notifyError(errorText(error))),
            },
          ]
        : [],
    ),
  ]
  const tone =
    state === 'needs-you'
      ? 'bg-need'
      : state === 'failed'
        ? 'bg-bad'
        : state === 'working'
          ? 'bg-brand'
          : 'bg-muted-foreground/50'
  return (
    <>
      <div {...handle} className={`flex items-start gap-2 px-3 pt-2.5 ${handle?.className ?? ''}`}>
        <span
          aria-hidden
          className={`mt-[7px] size-2 flex-none rounded-full ${online ? tone : 'bg-muted-foreground/50'} ${state === 'working' && online ? 'motion-safe:animate-pulse' : ''}`}
        />
        <div className="min-w-0 flex-1">
          <p className="m-0 truncate text-control font-medium leading-5">{task?.title ?? t('Thread')}</p>
          <p
            className={`m-0 truncate text-caption ${state === 'needs-you' ? 'text-need' : state === 'failed' ? 'text-bad' : 'text-muted-foreground'}`}
            role="status"
          >
            {[online ? stateText : t('Reconnecting…'), hostName].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="-mr-1 flex flex-none items-center">
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('Open')}
            title={t('Open the thread')}
            disabled={!online}
            onClick={onOpen}
          >
            <ExternalLink size={13} />
          </Button>
          {!inWindow && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('Keep on top of other apps')}
              onClick={() => {
                setLiveWindow(true)
                void ramu.invoke('live.window', true, pin?.hideFromSharing ?? true).catch((error) => {
                  setLiveWindow(false)
                  notifyError(errorText(error))
                })
              }}
            >
              <PictureInPicture2 size={13} />
            </Button>
          )}
          <Button variant="ghost" size="icon-xs" aria-label={t('Close live view')} onClick={onClose}>
            <X size={14} />
          </Button>
        </div>
      </div>
      <div
        className={`relative mx-2.5 mt-2 overflow-hidden rounded-(--radius-s) bg-muted ${inWindow ? 'min-h-0 flex-1' : 'aspect-video'}`}
      >
        {image && online ? (
          <>
            <img
              alt={t('Live view of {0}', { 0: task?.title ?? '' })}
              src={image.src}
              className="h-full w-full object-contain"
            />
            <AgentPointerLayer pointer={pointer} picture={image} />
          </>
        ) : (
          <p className="m-0 grid h-full place-items-center p-3 text-center text-caption text-muted-foreground">
            {!online
              ? t('Reconnecting…')
              : surface
                ? t('Waiting for a picture…')
                : t('Nothing to show yet. The view follows Browser and Computer when the agent uses them.')}
          </p>
        )}
        {shown && surfaces.length === 1 && (
          <span className="pointer-events-none absolute bottom-1.5 left-1.5 inline-flex max-w-[calc(100%-12px)] items-center gap-1 rounded-(--radius-xs) bg-card/85 px-1.5 py-0.5 text-caption text-foreground backdrop-blur-sm">
            {shown.icon}
            <span className="truncate">{shown.label}</span>
          </span>
        )}
      </div>
      <div className="flex items-center gap-1 px-2.5 py-2">
        {surfaces.length > 1 ? (
          <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto scrollbar-none" role="group" aria-label={t('Show')}>
            {surfaces.map((entry) => (
              <Button
                key={entry.key}
                variant={entry.selected ? 'secondary' : 'ghost'}
                size="xs"
                className="min-w-0 max-w-[132px] flex-none"
                aria-pressed={entry.selected}
                title={entry.label}
                onClick={() => pinLiveSurface(entry.surface)}
              >
                {entry.icon}
                <span className="truncate">{entry.label}</span>
              </Button>
            ))}
          </div>
        ) : inWindow ? (
          <label className="flex min-w-0 flex-1 items-center gap-1.5 text-caption text-muted-foreground">
            <Checkbox
              checked={pin?.hideFromSharing ?? true}
              onCheckedChange={(checked) => {
                setLiveWindow(true, !!checked)
                void ramu.invoke('live.window', true, !!checked).catch(() => {})
              }}
            />
            {t('Hide from screen sharing')}
          </label>
        ) : (
          <span className="flex-1" />
        )}
        {menu.length > 0 && (
          <Menu label={t('Live view options')} icon={<Ellipsis size={14} />} align="end" items={menu} />
        )}
      </div>
      {inWindow && surfaces.length > 1 && (
        <label className="flex items-center gap-1.5 px-3 pb-2 text-caption text-muted-foreground">
          <Checkbox
            checked={pin?.hideFromSharing ?? true}
            onCheckedChange={(checked) => {
              setLiveWindow(true, !!checked)
              void ramu.invoke('live.window', true, !!checked).catch(() => {})
            }}
          />
          {t('Hide from screen sharing')}
        </label>
      )}
    </>
  )
}

/** A tab's site for its label when the page has no title. */
const hostOf = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

/** One small view of a thread's Browser or Computer that stays in a corner while the person works elsewhere in Ramu. */
export function LiveView() {
  const pinned = useLiveViewPin()
  // What it showed stays drawn while it leaves.
  const [pin, setPin] = useState(pinned)
  if (pinned && pinned !== pin) setPin(pinned)
  const { preferences } = useAppSettings()
  const { select } = useHostSelection()
  useEffect(() => {
    const offClosed = ramu.on('live:closed', () => setLiveWindow(false))
    const offOpen = ramu.on('live:open', ({ hostId, taskId }) => select(hostId, { kind: 'task', taskId }))
    return () => {
      offClosed()
      offOpen()
    }
  }, [select])
  const [size, setSize] = useState({ width: 320, height: 320 })
  const [, setViewport] = useState(0)
  // While dragged, the view follows the pointer; on release it saves its share of the free space.
  const [drag, setDrag] = useState<{ left: number; top: number } | null>(null)
  const { shown, props: appear } = useAppear<HTMLElement>(!!pinned && !pinned.window && preferences.liveViewDesktop)
  const box = appear.ref
  useLayoutEffect(() => {
    const element = box.current
    if (!shown || !element) return
    const measure = () => setSize({ width: element.offsetWidth, height: element.offsetHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    const resize = () => setViewport((n) => n + 1)
    window.addEventListener('resize', resize)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', resize)
    }
  }, [shown, box])
  if (!pin || !shown) return null
  const at = drag ?? livePlacement(pin.position, boundsOf(), size)
  const drop = (left: number, top: number) => placeLiveView(livePosition(left, top, boundsOf(), size))
  const handle: HTMLAttributes<HTMLDivElement> = {
    className: drag ? 'cursor-grabbing' : 'cursor-grab',
    tabIndex: 0,
    role: 'group',
    'aria-label': t('Live view. Drag, or use the arrow keys, to move it.'),
    onPointerDown: (event) => {
      if (event.button !== 0 || (event.target as HTMLElement).closest('button, a, input, [role="checkbox"]')) return
      event.preventDefault()
      const start = { x: event.clientX, y: event.clientY, ...at }
      const header = event.currentTarget
      header.setPointerCapture(event.pointerId)
      let last = { left: start.left, top: start.top }
      const move = (next: PointerEvent) => {
        const free = livePlacement({ x: 1, y: 1 }, boundsOf(), size)
        last = {
          left: Math.min(free.left, Math.max(MARGIN, start.left + next.clientX - start.x)),
          top: Math.min(free.top, Math.max(TITLE_BAR, start.top + next.clientY - start.y)),
        }
        setDrag(last)
      }
      const end = () => {
        header.removeEventListener('pointermove', move)
        header.removeEventListener('pointerup', end)
        header.removeEventListener('pointercancel', end)
        drop(last.left, last.top)
        setDrag(null)
      }
      header.addEventListener('pointermove', move)
      header.addEventListener('pointerup', end)
      header.addEventListener('pointercancel', end)
    },
    onKeyDown: (event) => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
      if (!step || event.target !== event.currentTarget) return
      event.preventDefault()
      drop(at.left + step[0]! * NUDGE, at.top + step[1]! * NUDGE)
    },
  }
  return (
    <aside
      {...appear}
      className="fixed z-50 w-[340px] max-w-[calc(100vw-32px)] overflow-hidden rounded-(--radius-m) bg-card text-foreground shadow-(--shadow-float)"
      style={{ left: at.left, top: at.top }}
      aria-label={t('Live view')}
    >
      <HostProvider hostId={pin.hostId}>
        <Body
          key={`${pin.hostId}:${pin.taskId}`}
          taskId={pin.taskId}
          inWindow={false}
          onOpen={() => select(pin.hostId, { kind: 'task', taskId: pin.taskId })}
          onClose={closeLiveView}
          handle={handle}
        />
      </HostProvider>
    </aside>
  )
}

/** The live view in its own window above other apps: the same view, filling the window. */
export function LiveWindowView() {
  const pin = useLiveViewPin()
  useEffect(() => {
    if (!pin) void ramu.invoke('live.close').catch(() => {})
  }, [pin])
  if (!pin) return null
  return (
    <main className="flex h-screen flex-col bg-card text-foreground" aria-label={t('Live view')}>
      <HostProvider hostId={pin.hostId}>
        <Body
          key={`${pin.hostId}:${pin.taskId}`}
          taskId={pin.taskId}
          inWindow
          onOpen={() => void ramu.invoke('live.open', pin.hostId, pin.taskId).catch(() => {})}
          onClose={() => {
            closeLiveView()
            void ramu.invoke('live.close').catch(() => {})
          }}
        />
      </HostProvider>
    </main>
  )
}
