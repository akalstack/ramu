import { useCallback, useEffect, useRef, useState } from 'react'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { InteractiveDocument, InteractiveState } from '@ramu/shared/interactive'
import type { ArtifactInfo, ArtifactStat } from '@ramu/shared/artifacts'
import { cn } from 'cn'
import { DragHandle } from '@/components/drag-handle'
import { RowButton } from '@/components/row-button'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'
import { HostContent } from '../workspace/HostContent'
import { useScopedHosts } from '../workspace/computers'
import { useViewOnly } from '../composer/useViewOnly'
import { ContentFrame } from '../interactive/ContentFrame'
import { useContentDocument } from '../interactive/useContentDocument'
import { appThemeVariables } from '../interactive/appTheme'
import { usePageBridge } from '../pages/usePageBridge'
import { openPage } from '../pages/openPage'
import { updatedText, useMinuteTick } from '../pages/RefreshStatus'

const TONE: Record<NonNullable<ArtifactStat['tone']>, string> = {
  primary: 'text-primary',
  success: 'text-ok',
  warning: 'text-need',
  danger: 'text-bad',
}

/**
 * Work's Pinned row: each pinned page as a small live card with its own summary, the stat tiles it last showed on any
 * device. While the overview is on screen, each card runs its page out of sight, so a page that refreshes keeps its card
 * current. Opening a card opens the page; dragging reorders the cards of one host.
 */
export function PinnedArtifacts() {
  useLanguage()
  const hosts = useScopedHosts().filter((host) => host.status === 'connected')
  const [counts, setCounts] = useState<Record<string, number>>({})
  const report = useCallback((host: string, count: number) => {
    setCounts((current) => (current[host] === count ? current : { ...current, [host]: count }))
  }, [])
  const many = hosts.length > 1
  const shown = hosts.some((host) => counts[host.id])
  return (
    <section aria-label={t('Pinned')} className={cn('flex flex-col gap-1.5', !shown && 'hidden')}>
      <h3 className="m-0 px-2 text-caption font-medium text-muted-foreground">{t('Pinned')}</h3>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-2">
        {hosts.map((host) => (
          <HostContent key={host.id} host={host.id}>
            <HostPinned host={host.id} hostName={many ? host.name : null} onCount={report} />
          </HostContent>
        ))}
      </div>
    </section>
  )
}

function HostPinned({
  host,
  hostName,
  onCount,
}: {
  host: string
  hostName: string | null
  onCount(host: string, count: number): void
}) {
  const { invoke } = useHost()
  const { on } = useHostRuntime()
  const viewOnly = useViewOnly()
  const [pages, setPages] = useState<ArtifactInfo[]>([])
  const load = useCallback(
    () =>
      void invoke('artifacts.pinned')
        .then(setPages)
        .catch(() => setPages([])),
    [invoke],
  )
  useEffect(() => {
    load()
    return on('artifacts:changed', (payload) => {
      if (!payload.run) load()
    })
  }, [load, on])
  useEffect(() => onCount(host, pages.length), [host, pages.length, onCount])
  useEffect(() => () => onCount(host, 0), [host, onCount])
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const drop = (event: DragEndEvent) => {
    const from = pages.findIndex((page) => page.id === event.active.id)
    const to = pages.findIndex((page) => page.id === event.over?.id)
    if (from < 0 || to < 0 || from === to) return
    const next = arrayMove(pages, from, to)
    setPages(next)
    void invoke(
      'artifacts.reorderPinned',
      next.map((page) => page.id),
    ).catch(load)
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={drop}>
      <SortableContext items={pages.map((page) => page.id)} strategy={rectSortingStrategy}>
        {pages.map((page) => (
          <PinnedCard
            key={page.id}
            page={page}
            host={host}
            hostName={hostName}
            canMove={!viewOnly && pages.length > 1}
            live={!viewOnly}
          />
        ))}
      </SortableContext>
    </DndContext>
  )
}

function PinnedCard({
  page,
  host,
  hostName,
  canMove,
  live,
}: {
  page: ArtifactInfo
  host: string
  hostName: string | null
  canMove: boolean
  live: boolean
}) {
  useLanguage()
  useMinuteTick()
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: page.id,
    disabled: !canMove,
  })
  const stats = page.summary?.stats ?? []
  return (
    <div
      ref={setNodeRef}
      className="relative flex min-w-0 flex-col rounded-(--radius-m) border border-border bg-raised"
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        opacity: isDragging ? 0.6 : undefined,
        zIndex: isDragging ? 1 : undefined,
      }}
    >
      <RowButton
        stacked
        className="min-h-[104px] gap-2 rounded-(--radius-m) p-3 pr-7 hover:bg-accent"
        aria-label={t('Open {title}', { title: page.title })}
        onClick={() => openPage(page.id, host)}
      >
        <span className="flex w-full min-w-0 items-center gap-2">
          <span aria-hidden className="text-[15px] leading-none">
            {page.icon}
          </span>
          <span className="min-w-0 flex-1 truncate font-medium text-foreground">{page.title}</span>
        </span>
        {stats.length ? (
          <span className="flex w-full min-w-0 gap-2.5">
            {stats.map((stat) => (
              <span key={stat.label} className="flex min-w-0 flex-1 flex-col">
                <span
                  className={cn(
                    'truncate text-[18px] leading-tight font-semibold tabular-nums',
                    stat.tone ? TONE[stat.tone] : 'text-foreground',
                  )}
                >
                  {stat.value}
                </span>
                <span className="line-clamp-2 text-caption leading-tight text-muted-foreground">{stat.label}</span>
              </span>
            ))}
          </span>
        ) : (
          <span className="text-caption text-muted-foreground">
            {page.pendingGrants.length
              ? t('Open it to allow what it reads.')
              : t('Its numbers show here once it has run.')}
          </span>
        )}
        <span className="mt-auto w-full truncate text-caption text-muted-foreground">
          {[page.summary ? updatedText(page.summary.at) : null, hostName].filter(Boolean).join(' · ')}
        </span>
      </RowButton>
      {canMove && (
        <DragHandle
          ref={setActivatorNodeRef}
          className="absolute top-2 right-1.5"
          aria-label={t('Drag {title} to reorder', { title: page.title })}
          title={t('Drag to reorder')}
          {...attributes}
          {...listeners}
        />
      )}
      {live && page.kind === 'page' && !page.pendingGrants.length && <PinnedRunner page={page} />}
    </div>
  )
}

/**
 * The pinned page itself, running out of sight while its card is shown, so its reads and refresh keep the card's
 * numbers current. It saves nothing of its own and reports no errors: the page open full-window does that.
 */
function PinnedRunner({ page }: { page: ArtifactInfo }) {
  const { invoke } = useHost()
  const [document, setDocument] = useState<InteractiveDocument | null>(null)
  const state = useRef<InteractiveState | null>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const revision = useRef(0)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let current = true
    void Promise.all([invoke('artifacts.document', page.id), invoke('artifacts.state', page.id)])
      .then(([doc, saved]) => {
        if (!current) return
        state.current = saved.state
        revision.current = saved.revision
        setDocument(doc)
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [invoke, page.id, page.version])
  const instance = `pinned:${page.id}:${document?.reference.version ?? 0}`
  const { url } = useContentDocument(document?.html, instance, !!document, state, document?.reference.network)
  usePageBridge({
    artifactId: page.id,
    version: document?.reference.version ?? 1,
    frame,
    instance,
    stateRevision: revision,
    quiet: true,
    onPicked: noop,
    onError: noop,
    onStartThread: refuse,
    onSummary: useCallback(
      (stats: ArtifactStat[]) => void invoke('artifacts.saveSummary', page.id, stats).catch(() => {}),
      [invoke, page.id],
    ),
  })
  useEffect(() => {
    const post = (type: string, value: unknown) =>
      frame.current?.contentWindow?.postMessage({ ramuInteractive: 1, instance, type, value }, '*')
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return
      const m = event.data as { ramuInteractive?: number; instance?: string; type?: string }
      if (m?.ramuInteractive !== 1 || m.instance !== instance || m.type !== 'ready') return
      post('theme', appThemeVariables())
      post('active', !window.document.hidden)
      setReady(true)
    }
    const visibility = () => post('active', !window.document.hidden)
    window.addEventListener('message', receive)
    window.document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('message', receive)
      window.document.removeEventListener('visibilitychange', visibility)
    }
  }, [instance])
  if (!url) return null
  return (
    <div aria-hidden inert className="pointer-events-none absolute top-0 -left-[10000px] h-[640px] w-[420px]">
      <ContentFrame ref={frame} url={url} title={page.title} ready={ready} onLoad={noop} />
    </div>
  )
}

const noop = () => {}
const refuse = () => Promise.resolve(false)
