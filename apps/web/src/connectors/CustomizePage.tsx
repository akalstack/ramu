import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Blocks, BookOpen, Globe, Plug, type LucideIcon } from '@/icons'
import { t, useLanguage } from '../i18n'
import { useHost, useHostConnection } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { HostUnreachable } from '../workspace/HostUnreachable'
import { invokeUncachedOn } from '../ipc'
import { useHostRuntime } from '../workspace/workspace'
import { ListRow, SectionList, useSectionActive } from '../navigation/SectionLayout'
import { McpSection } from './McpSection'
import { BuiltInConnectors } from './BuiltInConnectors'
import { SkillsSection } from './SkillsSection'
import { ProviderFound } from './ProviderFound'
import { BrowseSection } from '../plugins/BrowseSection'
import { toolTabCounts } from './toolCounts'
import { ChangeNotice } from './ChangeNotice'
import { useToolSettingsTarget, type ToolSettingsSection } from './openToolSettings'

/**
 * Its sections: Browse, the one catalogue to find and install from, then what is added: what agents sign in to first
 * (Connectors, then MCP servers as the other kind of connection), then Skills.
 */
const PAGES: { id: ToolSettingsSection; label: string; Icon: LucideIcon }[] = [
  { id: 'browse', label: 'Browse', Icon: Blocks },
  { id: 'connectors', label: 'Connectors', Icon: Plug },
  { id: 'mcp', label: 'MCP servers', Icon: Globe },
  { id: 'skills', label: 'Skills', Icon: BookOpen },
]
const ALL: readonly ToolSettingsSection[] = PAGES.map((page) => page.id)
/** The lists the counts are taken from. */
const COUNTED = ['connectors.list', 'mcpConnectors.status', 'learning.get', 'plugins.installed'] as const

/**
 * Each section's count, from the lists the sections themselves read. They are read again when the host says connectors
 * or servers changed, and on each switch, since a section's own changes (a skill added) are made through its own calls.
 */
function useTabCounts(page: ToolSettingsSection) {
  const { id: hostId } = useHost()
  const { on } = useHostRuntime()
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
  const refresh = useCallback(() => {
    for (const method of COUNTED) void client.invalidateQueries({ queryKey: ['ipc', hostId, method] })
  }, [client, hostId])
  useEffect(() => {
    const offConnectors = on('connectors:changed', refresh)
    const offMcp = on('mcp:changed', refresh)
    const offMemory = on('memory:changed', refresh)
    return () => {
      offConnectors()
      offMcp()
      offMemory()
    }
  }, [on, refresh])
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
  })
}

/**
 * Customize: what agents reach beyond their own model. The list column holds Connectors, MCP servers and Skills with
 * each one's count; the center shows the chosen one under its title, with its search and Add actions, opening on
 * whatever a link asked for.
 */
export function CustomizePage() {
  useLanguage()
  const [target, taken] = useToolSettingsTarget(ALL)
  const [page, setPage] = useState<ToolSettingsSection>(() => target?.section ?? 'browse')
  useEffect(() => {
    if (target) setPage(target.section)
  }, [target])
  const counts = useTabCounts(page)
  // Everything here is the host's own, so a host that is down leaves one notice and the other hosts to choose.
  const { id: hostId } = useHost()
  const connection = useHostConnection()
  const down = connection.offline && !connection.connecting
  const { select } = useHostSelection()
  // A link still waiting on its lists is dropped on leaving, so it never opens over another place later.
  const active = useSectionActive()
  useEffect(() => {
    if (!active) taken()
  }, [active, taken])
  // A link's target applies only on the section it named; choosing another from the list starts that one clean.
  const asked = target?.section === page ? target : null
  const item = useMemo(() => (asked?.item ? { id: asked.item } : null), [asked])
  const add = useMemo(() => (asked?.addConnector ? { name: asked.addConnector } : null), [asked])
  const addServer = useMemo(() => (asked?.addServer ? { name: asked.addServer } : null), [asked])
  return (
    <>
      <SectionList label={t('Customize')} title={t('Customize')}>
        {PAGES.map(({ id, label, Icon }) => (
          <ListRow
            key={id}
            icon={<Icon aria-hidden="true" />}
            title={t(label)}
            trailing={
              counts[id] !== undefined && (
                <span className="flex-none text-caption text-muted-foreground tabular-nums">{counts[id]}</span>
              )
            }
            selected={page === id}
            onClick={() => {
              taken()
              setPage(id)
            }}
          />
        ))}
      </SectionList>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto scroll-fade-y">
          <div className="@container mx-auto flex w-full max-w-[920px] min-w-0 flex-col px-8 pt-6 pb-10">
            {down && (
              <HostUnreachable
                hostId={hostId}
                message={t("{0} is not reachable, so Customize can't be shown.", { 0: connection.name })}
                onChoose={(host) => select(host, { kind: 'host' })}
              />
            )}
            {!down && <ChangeNotice page={page} />}
            {!down && page === 'browse' && (
              <BrowseSection plugin={asked?.plugin ?? null} onTaken={taken} onOpen={setPage} />
            )}
            {!down && page === 'connectors' && <BuiltInConnectors open={item} add={add} onTaken={taken} />}
            {!down && page === 'mcp' && <McpSection open={item} add={addServer} onTaken={taken} />}
            {!down && page === 'skills' && (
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
          </div>
        </div>
      </div>
    </>
  )
}
