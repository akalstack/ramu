import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { usePanelRef } from 'react-resizable-panels'
import { HostPicker, type HostChoice } from '@/components/host-picker'
import { Row } from '@/components/list-row'
import { LoadingLine } from '@/components/loading-line'
import { PageHeader } from '@/components/page-header'
import { PageTabs } from '@/components/page-tabs'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { customizeRows, type CustomizeKind } from '@ramu/shared/customizeList'
import { Blocks, BookOpen, Brain, Globe, Plug, type LucideIcon } from '@/icons'
import { t, useLanguage } from '../i18n'
import { HostContent } from '../workspace/HostContent'
import { HostProvider } from '../workspace/HostProvider'
import { HostUnreachable } from '../workspace/HostUnreachable'
import { invokeUncachedOn } from '../ipc'
import { onHostChanges } from '../workspace/hostChanges'
import { onHostEvent } from '../workspace/workspace'
import { useListSize, usePanelWidth } from '../workspace/panelLayout'
import { BESIDE_SECTIONS, listRange, listWidth } from '../workspace/paneSizes'
import { useSectionActive } from '../navigation/SectionLayout'
import { McpSection } from './McpSection'
import { BuiltInConnectors } from './BuiltInConnectors'
import { SkillsSection } from './SkillsSection'
import { MemorySection } from '../memory/MemorySection'
import { ProviderFound } from './ProviderFound'
import { BrowseSection } from '../plugins/BrowseSection'
import { toolTabCounts } from './toolCounts'
import { AskedChanges } from './AskedChanges'
import { ChangeNotice } from './ChangeNotice'
import { useCustomizeHost } from './customizeHost'
import { EveryHostSection } from './EveryHostSection'
import { useHostSetups } from './hostSetups'
import { useToolSettingsTarget, type ToolSettingsSection } from './openToolSettings'

/**
 * Its sections: Browse, the one catalogue to find and install from, then what is added: what agents sign in to first
 * (Connectors, then MCP servers as the other kind of connection), then what they carry with them: Skills and Memory.
 */
const PAGES: { id: ToolSettingsSection; label: string; Icon: LucideIcon }[] = [
  { id: 'browse', label: 'Browse', Icon: Blocks },
  { id: 'connectors', label: 'Connectors', Icon: Plug },
  { id: 'mcp', label: 'MCP servers', Icon: Globe },
  { id: 'skills', label: 'Skills', Icon: BookOpen },
  { id: 'memory', label: 'Memory', Icon: Brain },
]
/** What each section lists over every host; Memory has a list of its own for that. */
const KIND: Record<Exclude<ToolSettingsSection, 'memory'>, CustomizeKind> = {
  browse: 'plugin',
  connectors: 'connector',
  mcp: 'mcp',
  skills: 'skill',
}
const ALL: readonly ToolSettingsSection[] = PAGES.map((page) => page.id)
/** Below this page width the sections are tabs above the content instead of a column beside it. */
const NARROW_PAGE = 720
const COLUMN = listRange('sections')
/** What the sections' column was before its width was automatic. */
const FORMER_COLUMN_DEFAULT = 240

/** The lists the counts are taken from. */
const COUNTED = ['connectors.list', 'mcpConnectors.status', 'learning.get', 'plugins.installed', 'memory.get'] as const

/**
 * Each section's count, from the lists the sections themselves read. They are read again when the host says connectors
 * or servers changed, and on each switch, since a section's own changes (a skill added) are made through its own calls.
 */
function useTabCounts(hostId: string, page: ToolSettingsSection) {
  const client = useQueryClient()
  // Query functions take the uncached call: the cached `invoke` reads through this same key and would wait on itself.
  const connectors = useQuery({
    queryKey: ['ipc', hostId, 'connectors.list'],
    queryFn: () => invokeUncachedOn(hostId, 'connectors.list'),
  })
  const mcp = useQuery({
    queryKey: ['ipc', hostId, 'mcpConnectors.status'],
    queryFn: () => invokeUncachedOn(hostId, 'mcpConnectors.status'),
  })
  const learning = useQuery({
    queryKey: ['ipc', hostId, 'learning.get'],
    queryFn: () => invokeUncachedOn(hostId, 'learning.get'),
  })
  const plugins = useQuery({
    queryKey: ['ipc', hostId, 'plugins.installed'],
    queryFn: () => invokeUncachedOn(hostId, 'plugins.installed'),
  })
  const memory = useQuery({
    queryKey: ['ipc', hostId, 'memory.get'],
    queryFn: () => invokeUncachedOn(hostId, 'memory.get'),
  })
  const refresh = useCallback(() => {
    for (const method of COUNTED) void client.invalidateQueries({ queryKey: ['ipc', hostId, method] })
  }, [client, hostId])
  useEffect(
    () =>
      onHostChanges(
        (channel, listener) => onHostEvent(hostId, channel, listener),
        ['connectors:changed', 'mcp:changed', 'memory:changed'],
        refresh,
      ),
    [hostId, refresh],
  )
  // Only a switch reads them again here; mounting already read them.
  const shown = useRef(page)
  useEffect(() => {
    if (shown.current === page) return
    shown.current = page
    refresh()
  }, [page, refresh])
  return toolTabCounts({
    connectors: connectors.data,
    mcp: mcp.data,
    skills: learning.data?.skills,
    plugins: plugins.data,
    memory: memory.data,
  })
}

/** Each section's rows over every host the person has, from the ones connected; read only while `every` is chosen. */
function useEveryHostRows(every: boolean, hosts: readonly HostChoice[]) {
  const connected = every ? hosts.filter((host) => host.status === 'connected').map((host) => host.id) : []
  const { setups, standing, reload } = useHostSetups(connected)
  // A connected host too old to take a change keeps it waiting until its Ramu is updated.
  const away = hosts.filter(
    ({ id, status }) =>
      status !== 'connected' || setups.some((setup) => setup.hostId === id && setup.sync && !setup.sync.asked),
  )
  const rows = Object.fromEntries(
    Object.entries(KIND).map(([section, kind]) => [section, customizeRows(kind, setups, hosts.length, t, away)]),
  ) as Record<keyof typeof KIND, ReturnType<typeof customizeRows>>
  return { rows, setups, standing, reload }
}

/**
 * Whether the page is too narrow for a column beside its content, and the column's automatic width. A hidden page has
 * no width and keeps its last answer.
 */
function usePageRoom() {
  const root = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)
  const [automatic, setAutomatic] = useState<number>(COLUMN.min)
  useLayoutEffect(() => {
    const page = root.current
    if (!page) return
    const measure = () => {
      if (page.clientWidth <= 0) return
      setNarrow(page.clientWidth < NARROW_PAGE)
      setAutomatic(listWidth('sections', page.clientWidth))
    }
    const observer = new ResizeObserver(() => flushSync(measure))
    observer.observe(page)
    measure()
    return () => observer.disconnect()
  }, [])
  return { root, narrow, automatic }
}

/**
 * Customize: what agents reach beyond their own model. Browse, Connectors, MCP servers, Skills and Memory stand in a
 * column beside the content, or as tabs above it in a narrow page, each with its count. The content is the chosen one's, with
 * its search and Add actions, opening on whatever a link asked for. All of it is one host's, which the header names and
 * changes, or every host's in one list; each host's content is its own, so a search, a draft or an answer still on its way never shows under another.
 */
export function CustomizePage() {
  useLanguage()
  const [target, taken] = useToolSettingsTarget(ALL)
  const [page, setPage] = useState<ToolSettingsSection>(() => target?.section ?? 'browse')
  useEffect(() => {
    if (target) setPage(target.section)
  }, [target])
  const active = useSectionActive()
  const { host: hostId, hosts, every, choose: chooseHost } = useCustomizeHost(target, active)
  const hostCounts = useTabCounts(hostId, page)
  const everyHost = useEveryHostRows(every, hosts)
  const counts: typeof hostCounts = every
    ? Object.fromEntries(Object.entries(everyHost.rows).map(([section, rows]) => [section, rows.length]))
    : hostCounts
  // Everything here is the host's own, so a host that is down leaves one notice and the other hosts to choose. Memory
  // lists the connected hosts' notes too, and goes on with those.
  const shown = hosts.find((host) => host.id === hostId)
  const down = !every && !!shown && shown.status !== 'connected' && shown.status !== 'connecting'
  const others = hosts.some((host) => host.id !== hostId && host.status === 'connected')
  // A link still waiting on its lists is dropped on leaving, so it never opens over another place later.
  useEffect(() => {
    if (!active) taken()
  }, [active, taken])
  // A link's target applies only on the section it named; choosing another from the list starts that one clean.
  const asked = target?.section === page ? target : null
  const item = useMemo(() => (asked?.item ? { id: asked.item } : null), [asked])
  const note = useMemo(() => (asked?.item ? { id: asked.item, host: asked.host } : null), [asked])
  const add = useMemo(() => (asked?.addConnector ? { name: asked.addConnector } : null), [asked])
  const addServer = useMemo(() => (asked?.addServer ? { name: asked.addServer } : null), [asked])
  const choose = (id: ToolSettingsSection) => {
    taken()
    setPage(id)
  }
  const showHost = (host: string) => {
    if (host === (every ? '' : hostId)) return
    taken()
    chooseHost(host)
  }
  const { root, narrow, automatic } = usePageRoom()
  const column = usePanelRef()
  const [chosen, setChosen] = useListSize('customize-sections', FORMER_COLUMN_DEFAULT)
  const width = chosen ?? automatic
  usePanelWidth(column, width, !narrow)
  // Its own layer, so the column's divider never shows through Resources when that opens over the page.
  return (
    <div ref={root} className="isolate flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader
        icon={Blocks}
        title={t('Customize')}
        after={
          hosts.length > 1 && (
            <HostPicker
              label={t('Host Customize shows')}
              hosts={hosts}
              value={every ? '' : hostId}
              onChange={showHost}
              every={t('All hosts')}
            />
          )
        }
      />
      {narrow && (
        <div className="flex flex-none border-b border-(--line) px-6 py-2">
          <PageTabs
            label={t('Customize')}
            value={page}
            onChange={choose}
            tabs={PAGES.map(({ id, label }) => ({ value: id, label: t(label), count: counts[id] }))}
            className="max-w-full flex-initial flex-wrap"
          />
        </div>
      )}
      <ResizablePanelGroup
        orientation="horizontal"
        className="min-h-0 flex-1"
        onLayoutChanged={(_layout, { isUserInteraction }) => {
          const dragged = Math.round(column.current?.getSize().inPixels ?? 0)
          if (isUserInteraction && dragged > 0 && dragged !== width) setChosen(dragged)
        }}
      >
        {!narrow && (
          <ResizablePanel
            id="sections"
            panelRef={column}
            groupResizeBehavior="preserve-pixel-size"
            minSize={COLUMN.min}
            maxSize={COLUMN.max}
            defaultSize={width}
          >
            <nav aria-label={t('Customize')} className="flex h-full flex-col gap-1 overflow-y-auto px-3 pt-3 pb-3">
              {PAGES.map(({ id, label, Icon }) => (
                <Row
                  key={id}
                  lead={<Icon size={15} aria-hidden="true" />}
                  title={t(label)}
                  meta={counts[id]}
                  selected={page === id}
                  choice={{ group: 'customize', key: id }}
                  onClick={() => choose(id)}
                />
              ))}
            </nav>
          </ResizablePanel>
        )}
        {!narrow && (
          <ResizableHandle
            aria-label={t('Resize Customize sections')}
            className="bg-(--line)"
            // Back to the automatic width.
            onDoubleClick={() => setChosen(null)}
          />
        )}
        {/* The same panel in both layouts, so resizing the window never loses the content's search, drafts or scroll. */}
        <ResizablePanel id="content" minSize={narrow ? 0 : BESIDE_SECTIONS}>
          <div className="h-full overflow-y-auto scroll-fade-y">
            <div className="@container mx-auto flex w-full max-w-[920px] min-w-0 flex-col px-8 pt-6 pb-10">
              {every && page !== 'memory' && (
                <EveryHostSection
                  key={page}
                  kind={KIND[page]}
                  hosts={hosts}
                  rows={everyHost.rows[page]}
                  setups={everyHost.setups}
                  standing={everyHost.standing[KIND[page]]}
                  onRetry={everyHost.reload}
                />
              )}
              {every && page === 'memory' && (
                <HostProvider hostId={hostId}>
                  <MemorySection everyHost open={note} onTaken={taken} />
                </HostProvider>
              )}
              {!down && !every && (
                <HostContent key={hostId} host={hostId} fallback={<LoadingLine label={t('Connecting…')} />}>
                  <ChangeNotice page={page} />
                  {page !== 'memory' && <AskedChanges kind={KIND[page]} />}
                  {page === 'browse' && (
                    <BrowseSection plugin={asked?.plugin ?? null} onTaken={taken} onOpen={setPage} />
                  )}
                  {page === 'connectors' && <BuiltInConnectors open={item} add={add} onTaken={taken} />}
                  {page === 'mcp' && <McpSection open={item} add={addServer} onTaken={taken} />}
                  {page === 'skills' && (
                    <>
                      <SkillsSection
                        onOpenConnectors={() => setPage('connectors')}
                        open={item}
                        install={asked?.installSkill ?? null}
                        onTaken={taken}
                      />
                      <ProviderFound kind="skills" />
                    </>
                  )}
                  {page === 'memory' && <MemorySection open={note} onTaken={taken} />}
                </HostContent>
              )}
              {down &&
                (page === 'memory' && others ? (
                  <HostProvider key={hostId} hostId={hostId}>
                    <MemorySection open={note} onTaken={taken} />
                  </HostProvider>
                ) : (
                  <HostUnreachable
                    hostId={hostId}
                    message={t("{0} is not reachable, so Customize can't be shown.", { 0: shown.name })}
                    onChoose={showHost}
                  />
                ))}
            </div>
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  )
}
