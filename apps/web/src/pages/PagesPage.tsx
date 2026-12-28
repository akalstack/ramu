import { ClearFilters, ListToolbar, ToolbarButton, ToolbarFilter, ToolbarSearch } from '@/components/page-header'
import { ChipMenu } from '@/components/chip-menu'
import { PAGE_EMPTY_CLASS } from '@/components/page-tabs'
import { ListDetail } from '@/components/list-detail'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppWindow, CircleAlert, FileText, MoreHorizontal, Pin, Upload } from '@/icons'
import type { ArtifactInfo, ArtifactKind } from '@ramu/shared/artifacts'
import { declaredCapabilities } from '@ramu/shared/artifacts'
import { appendPage, mergedPages, PAGE_LIMIT_MAX } from '@ramu/shared/paging'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Row, RowSection } from '@/components/list-row'
import { PageHeader } from '@/components/page-header'
import { SearchField } from '@/components/search-field'
import { OfflineHostsLine, useOfflineEmpty } from '@/components/offline-hosts'
import { useAwayHosts } from '../workspace/awayHosts'
import { timeAgo } from '../Menu'
import { t, useLanguage } from '../i18n'
import { HostProvider, useHost } from '../workspace/HostProvider'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import { HostContent } from '../workspace/HostContent'
import { useHostSelection } from '../workspace/HostSelection'
import { useScopedHosts } from '../workspace/computers'
import { LoadingLine } from '@/components/loading-line'
import { useLoadState } from '../lib/useLoadState'
import { PageView } from './PageView'
import { takePendingPage, type PageTarget } from './openPage'
import { ImportPageDialog } from './ImportPageDialog'
import { useViewOnly } from '../composer/useViewOnly'
import { ArtifactKindMark, artifactKindLabel } from './ArtifactKindMark'
import { onHostChanges } from '../workspace/hostChanges'
import { Button } from '../components/desktop-button'
import { ArtifactRowMenu } from './ArtifactRowMenu'

/** Artifacts each host sends at a time. */
const ARTIFACT_PAGE = 50
/** A row's two lines and the line between rows; the list measures each row once it is drawn. */

type ShownArtifact = { page: ArtifactInfo; host: string }
const shownKey = ({ page, host }: ShownArtifact) => `${host}\n${page.id}`

/** The list's order, as the host keeps it: pinned first, then the newest change. */
const byListOrder = (a: ArtifactInfo, b: ArtifactInfo) =>
  Number(b.pinned) - Number(a.pinned) || b.changedAt - a.changedAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)

type ArtifactFilter = { query?: string; kind?: ArtifactKind; pinned?: boolean }

/**
 * This host's artifacts for a search and kind, a page at a time in the list's order. A host too old to page gives its
 * whole list, filtered here.
 */
function useArtifactPages(filter: ArtifactFilter) {
  const { invoke } = useHost()
  const { on } = useHostRuntime()
  const key = JSON.stringify(filter)
  const [state, setState] = useState<{
    key: string
    pages: ArtifactInfo[]
    next: string | null
    kinds: ArtifactKind[]
  } | null>(null)
  const latest = useRef(key)
  latest.current = key
  const busy = useRef(false)
  const shown = useRef(0)
  shown.current = state?.key === key ? state.pages.length : 0
  const read = useCallback(
    async (cursor: string | null) => {
      const asked = key
      const parsed = JSON.parse(asked) as ArtifactFilter
      // A list read again after a change keeps as many rows as it showed.
      const size = cursor ? ARTIFACT_PAGE : Math.min(PAGE_LIMIT_MAX, Math.max(ARTIFACT_PAGE, shown.current))
      const page = await invoke('artifacts.page', parsed, cursor, size).catch(async (error: unknown) => {
        if (cursor) throw error
        const all = await invoke('artifacts.list')
        const needle = parsed.query?.toLowerCase() ?? ''
        return {
          items: all.filter(
            (page) =>
              (!parsed.kind || page.kind === parsed.kind) &&
              (!parsed.pinned || page.pinned) &&
              page.title.toLowerCase().includes(needle),
          ),
          next: null,
          kinds: [...new Set(all.map((page) => page.kind))],
        }
      })
      if (asked !== latest.current) return
      setState((current) => ({
        key: asked,
        pages:
          cursor && current?.key === asked ? appendPage(current.pages, page.items, (entry) => entry.id) : page.items,
        next: page.next,
        kinds: page.kinds,
      }))
    },
    [invoke, key],
  )
  useEffect(() => {
    void read(null).catch(() => setState({ key, pages: [], next: null, kinds: [] }))
    const offs = [
      on('artifacts:changed', (payload) => {
        if (!payload.run) void read(null).catch(() => {})
      }),
      onHostChanges(on, [], () => void read(null).catch(() => {})),
    ]
    return () => offs.forEach((off) => off())
  }, [read, on, key])
  const next = state?.key === key ? state.next : null
  const loadMore = useCallback(() => {
    if (!next || busy.current) return
    busy.current = true
    void read(next)
      .catch(() => {})
      .finally(() => {
        busy.current = false
      })
  }, [next, read])
  return { pages: state ? state.pages : null, next, kinds: state?.kinds ?? [], loadMore }
}

/** One host's artifacts as the Artifacts page lists them, with the names of that host's projects. */
interface HostPages {
  pages: ArtifactInfo[] | null
  next: string | null
  kinds: ArtifactKind[]
  loadMore: () => void
  projects: Map<string, string>
  /** When this list was read. */
  at: number
}

/** Reads one host's artifacts for the Artifacts page, below that host's `HostContent`; it draws nothing itself. */
function HostPagesFeed({
  filter,
  onChange,
}: {
  filter: ArtifactFilter
  onChange(host: string, pages: Omit<HostPages, 'at'>): void
}) {
  const host = useHost().id
  const { pages, next, kinds, loadMore } = useArtifactPages(filter)
  const { projects } = useWorkspace()
  useEffect(() => {
    onChange(host, {
      pages,
      next,
      kinds,
      loadMore,
      projects: new Map(projects.map((project) => [project.id, project.name])),
    })
  }, [host, pages, next, kinds, loadMore, projects, onChange])
  return null
}

/**
 * Every artifact on the hosts the sidebar's host filter shows, in one list: newest first with pinned ones on top, each
 * saying which host keeps it when there are several. An artifact opens from its own host; a new one starts on the
 * filtered host, or the one on screen under All hosts.
 */
export function PagesPage() {
  useLanguage()
  const { activeHost } = useHostSelection()
  const hosts = useScopedHosts()
  const manyHosts = hosts.length > 1
  const [lists, setLists] = useState<Record<string, HostPages>>({})
  const report = useCallback(
    (host: string, entry: Omit<HostPages, 'at'>) =>
      setLists((current) => {
        const before = current[host]
        // A host that is back shows what it last gave until it has answered again.
        if (!entry.pages && before?.pages) return current
        return { ...current, [host]: { ...entry, at: before?.pages === entry.pages ? before.at : Date.now() } }
      }),
    [],
  )
  const [query, setQuery] = useState('')
  // Pinned narrows the list as a kind does, so the two are one choice.
  const [kind, setKind] = useState<'all' | 'pinned'>('all')
  // The search goes to each host as typing pauses, so one word is one request.
  const [searched, setSearched] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSearched(query.trim()), 250)
    return () => clearTimeout(timer)
  }, [query])
  const filter = useMemo(
    () => ({
      ...(searched ? { query: searched } : {}),
      ...(kind === 'pinned' ? { pinned: true } : {}),
    }),
    [searched, kind],
  )
  const [importing, setImporting] = useState(false)
  const viewOnly = useViewOnly()
  const connected = hosts.filter((entry) => entry.status === 'connected')
  // Import acts on the host the filter shows, or the one on screen under All hosts.
  const target = (manyHosts ? undefined : hosts[0]?.id) ?? activeHost
  const targetReady = connected.some((entry) => entry.id === target)
  const hostName = (id: string) => hosts.find((entry) => entry.id === id)?.name ?? ''
  // A page starts as a request to an agent: New chat outside any project, with the request begun in the box.
  const [open, setOpen] = useState<PageTarget | null>(() => takePendingPage())
  useEffect(() => {
    const choose = (event: Event) => {
      takePendingPage()
      setOpen((event as CustomEvent<PageTarget>).detail)
    }
    window.addEventListener('ramu:open-page', choose)
    return () => window.removeEventListener('ramu:open-page', choose)
  }, [])
  // The row whose menu is open: right click, the keyboard's menu key, or the button on the row.
  const [menu, setMenu] = useState<(ShownArtifact & { point: { x: number; y: number }; from: HTMLElement }) | null>(
    null,
  )
  const openMenu = (item: ShownArtifact, from: HTMLElement, at?: { x: number; y: number }) => {
    const box = from.getBoundingClientRect()
    setMenu({ ...item, from, point: at ?? { x: box.right, y: box.bottom } })
  }
  const feeds = connected.map((entry) => (
    <HostContent key={entry.id} host={entry.id}>
      <HostPagesFeed filter={filter} onChange={report} />
    </HostContent>
  ))
  const loaded = connected.filter((entry) => lists[entry.id]?.pages)
  const loading = loaded.length < connected.length
  const needle = query.trim().toLowerCase()
  const shown = mergedPages(
    hosts.map((entry) => ({
      items: (lists[entry.id]?.pages ?? []).map((page) => ({ page, host: entry.id })),
      // One that is away cannot hold back the others.
      next: entry.status === 'connected' ? (lists[entry.id]?.next ?? null) : null,
    })),
    (a, b) => byListOrder(a.page, b.page),
  ).filter(({ page }) => (kind === 'all' || page.pinned) && page.title.toLowerCase().includes(needle))
  // Whether any artifact is kept at all, beyond what this search and kind show.
  const any = hosts.some((entry) => lists[entry.id]?.kinds.length)
  const load = useLoadState({ hasData: any, loading })
  const away = useAwayHosts(hosts)
  const offline = {
    hosts,
    away,
    saved: (id: string) => (lists[id]?.pages ? { at: lists[id].at } : null),
  }
  const offlineEmpty = useOfflineEmpty(offline, <AppWindow />)
  // The list holds pinned ones first, so its first row says whether any is pinned.
  const anyPinned = kind === 'pinned' || hosts.some((host) => lists[host.id]?.pages?.[0]?.pinned)
  const loadMore = () => {
    for (const entry of connected) if (lists[entry.id]?.next) lists[entry.id]!.loadMore()
  }
  const row = (item: ShownArtifact) => {
    const { page, host } = item
    const uses = declaredCapabilities(page.capabilities)
    // Everything in the row's menu asks its host.
    const acts = connected.some((entry) => entry.id === host)
    return (
      <Row
        key={shownKey(item)}
        lead={<span aria-hidden>{page.icon}</span>}
        title={page.title}
        lines={2}
        reason={
          <span className="flex min-w-0 items-center gap-1.5">
            <ArtifactKindMark kind={page.kind} size={12} className="flex-none" named={false} />
            <span className="truncate">
              {[
                artifactKindLabel(page.kind),
                page.projectId ? lists[host]?.projects.get(page.projectId) : null,
                manyHosts ? hostName(host) : null,
                uses.includes('records') ? t('Records') : null,
                uses.includes('ai') ? t('AI') : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            {page.lastError && (
              <span className="flex flex-none items-center gap-1 text-(--bad)">
                · <CircleAlert size={11} aria-hidden="true" />
                {t('Has an error')}
              </span>
            )}
          </span>
        }
        meta={
          <span className="flex items-center justify-end gap-2">
            {page.pinned && <Pin size={12} className="flex-none" aria-label={t('Pinned')} />}
            {timeAgo(page.changedAt)}
          </span>
        }
        selected={open?.id === page.id && open.host === host}
        onClick={() => setOpen({ id: page.id, host })}
        onContextMenu={(event) => {
          event.preventDefault()
          if (!acts) return
          // The keyboard's menu key reports no pointer, so the menu opens at the row.
          const pointed = event.clientX || event.clientY
          openMenu(item, event.currentTarget, pointed ? { x: event.clientX, y: event.clientY } : undefined)
        }}
        offline={away.has(host)}
        action={
          acts && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('Actions for {title}', { title: page.title })}
              onClick={(event) => openMenu(item, event.currentTarget)}
            >
              <MoreHorizontal size={14} />
            </Button>
          )
        }
      />
    )
  }
  const pinnedShown = shown.filter((item) => item.page.pinned)
  const recentShown = shown.filter((item) => !item.page.pinned)
  // A count is only given once every host has sent its whole list; a partial one would read as the total.
  const complete = hosts.every((entry) => !lists[entry.id]?.next)
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {feeds}
      <PageHeader
        icon={FileText}
        title={t('Artifacts')}
        actions={
          <ToolbarButton
            title={t('Import an artifact…')}
            disabled={viewOnly || !targetReady}
            onClick={() => setImporting(true)}
          >
            <Upload size={13} />
            {t('Import')}
          </ToolbarButton>
        }
      />
      {menu && (
        <HostContent key={`${shownKey(menu)}\n${menu.point.x},${menu.point.y}`} host={menu.host}>
          <ArtifactRowMenu
            // The list's own copy of the artifact, so a rename or pin shows in the open dialog's facts.
            page={shown.find((item) => shownKey(item) === shownKey(menu))?.page ?? menu.page}
            point={menu.point}
            returnFocus={() => menu.from.focus()}
            onDeleted={() => {
              if (open?.id === menu.page.id && open.host === menu.host) setOpen(null)
              setMenu(null)
            }}
          />
        </HostContent>
      )}
      {importing && (
        <HostProvider hostId={target}>
          <ImportPageDialog onClose={() => setImporting(false)} />
        </HostProvider>
      )}
      <ListDetail
        label={t('Artifacts')}
        onClose={() => setOpen(null)}
        list={
          <>
            {(any || anyPinned) && (
              <ListToolbar>
                {any && (
                  <ToolbarSearch>
                    <SearchField value={query} onChange={setQuery} label={t('Search artifacts')} size="sm" />
                  </ToolbarSearch>
                )}
                {anyPinned && (
                  <ToolbarFilter
                    chosen={kind !== 'all'}
                    clearLabel={t('Clear {0} filter', { '0': t('Filter') })}
                    onClear={() => setKind('all')}
                  >
                    <ChipMenu
                      label={t('Filter')}
                      value={kind}
                      onChange={(value) => setKind(value === 'pinned' ? 'pinned' : 'all')}
                      options={[
                        { value: 'all', label: t('All artifacts') },
                        { value: 'pinned', label: t('Pinned') },
                      ]}
                    />
                  </ToolbarFilter>
                )}
                <ClearFilters
                  count={[!!query.trim(), kind !== 'all'].filter(Boolean).length}
                  onClear={() => {
                    setQuery('')
                    setKind('all')
                  }}
                />
              </ListToolbar>
            )}
            <div
              aria-label={t('Artifacts')}
              className="flex min-h-0 flex-1 flex-col overflow-auto px-3 pb-4 scroll-fade-y"
            >
              <OfflineHostsLine {...offline} />
              {offlineEmpty}
              {load.state === 'first-load' && <LoadingLine />}
              {any && !shown.length && (
                <p role="status" className="m-0 px-2 py-6 text-center text-control text-muted-foreground">
                  {t('No matches')}
                </p>
              )}
              {/* A plain list rather than a virtual one: a few hundred rows draw at once, and the virtual list fell into
                an endless layout loop here (React error 185) that left the page blank. The next page is on its way a
                screen before the end. */}
              {pinnedShown.length > 0 && (
                <RowSection title={t('Pinned')} count={pinnedShown.length}>
                  {pinnedShown.map(row)}
                </RowSection>
              )}
              {recentShown.length > 0 && (
                <RowSection title={t('Recent')} {...(complete ? { count: recentShown.length } : {})}>
                  {recentShown.map(row)}
                </RowSection>
              )}
              {load.state === 'empty' && !offlineEmpty && (
                <Empty className={PAGE_EMPTY_CLASS}>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <AppWindow />
                    </EmptyMedia>
                    <EmptyTitle>{t('No artifacts yet')}</EmptyTitle>
                    <EmptyDescription>
                      {t(
                        'Ask an agent for something to keep, like “a tracker for …”, or choose Keep as artifact on a page shown in a thread.',
                      )}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
              <EndSentinel onReach={loadMore} />
            </div>
          </>
        }
        detail={
          open ? (
            <HostContent
              key={`${open.host}\n${open.id}`}
              host={open.host}
              fallback={
                <div className="flex-1 p-6">
                  <LoadingLine />
                </div>
              }
            >
              <PageView artifactId={open.id} onBack={() => setOpen(null)} />
            </HostContent>
          ) : null
        }
      />
    </div>
  )
}

/** Asks for the next page once the end of the list comes within a screen of the view. */
function EndSentinel({ onReach }: { onReach: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const reach = useRef(onReach)
  reach.current = onReach
  useEffect(() => {
    const target = ref.current
    if (!target) return
    // The list's scroll area clips the sentinel, so the window's view is enough to see it come near.
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && reach.current(), {
      rootMargin: '0px 0px 100% 0px',
    })
    observer.observe(target)
    return () => observer.disconnect()
  }, [])
  return <div ref={ref} aria-hidden="true" className="h-px" />
}
