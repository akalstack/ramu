import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, Globe, Plug, Puzzle, type LucideIcon } from '@/icons'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { invokeUncachedOn } from '../ipc'
import { useHostRuntime } from '../workspace/workspace'
import { McpSection } from './McpSection'
import { BuiltInConnectors, PluginsSection } from '../plugins/PluginsSection'
import { SkillsSection } from './SkillsSection'
import { ProviderFound } from './ProviderFound'
import { ToolTabsContext } from './parts'
import { toolTabCounts } from './toolCounts'
import { useToolSettingsTarget, type ToolSettingsSection } from './openToolSettings'

/**
 * Its tabs: what agents sign in to first (Connectors, then MCP servers as the other kind of connection), then Plugins,
 * which bundle connections with skills, then Skills on their own.
 */
const PAGES: { id: ToolSettingsSection; label: string; Icon: LucideIcon }[] = [
  { id: 'connectors', label: 'Connectors', Icon: Plug },
  { id: 'mcp', label: 'MCP servers', Icon: Globe },
  { id: 'plugins', label: 'Plugins', Icon: Puzzle },
  { id: 'skills', label: 'Skills', Icon: BookOpen },
]
const ALL: readonly ToolSettingsSection[] = PAGES.map((page) => page.id)
/** The lists the tab counts are taken from. */
const COUNTED = ['plugins.list', 'mcpConnectors.status', 'learning.get'] as const

/**
 * Each tab's count, from the lists the tabs themselves read. They are read again when the host says plugins or servers
 * changed, and on each tab switch, since a tab's own changes (a skill added) are made through its own calls.
 */
function useTabCounts(page: ToolSettingsSection) {
  const { id: hostId } = useHost()
  const { on } = useHostRuntime()
  const client = useQueryClient()
  // Query functions take the uncached call: the cached `invoke` reads through this same key and would wait on itself.
  const plugins = useQuery({
    queryKey: ['ipc', hostId, 'plugins.list'],
    queryFn: () => invokeUncachedOn(hostId, 'plugins.list'),
  })
  const mcp = useQuery({
    queryKey: ['ipc', hostId, 'mcpConnectors.status'],
    queryFn: () => invokeUncachedOn(hostId, 'mcpConnectors.status'),
  })
  const learning = useQuery({
    queryKey: ['ipc', hostId, 'learning.get'],
    queryFn: () => invokeUncachedOn(hostId, 'learning.get'),
  })
  const refresh = useCallback(() => {
    for (const method of COUNTED) void client.invalidateQueries({ queryKey: ['ipc', hostId, method] })
  }, [client, hostId])
  useEffect(() => {
    const offPlugins = on('plugins:changed', refresh)
    const offMcp = on('mcp:changed', refresh)
    return () => {
      offPlugins()
      offMcp()
    }
  }, [on, refresh])
  // Only a tab switch reads them again here; mounting already read them.
  const shown = useRef(page)
  useEffect(() => {
    if (shown.current === page) return
    shown.current = page
    refresh()
  }, [page, refresh])
  return toolTabCounts({ plugins: plugins.data, mcp: mcp.data, skills: learning.data?.skills })
}

/**
 * Settings' Connectors and skills: what agents reach beyond their own model, one tab at a time. A segmented control
 * with each tab's count picks Connectors, MCP servers, Plugins or Skills, on the same line as that tab's search and Add
 * actions; each shows what is installed and what to add, opening on whatever a link asked for.
 */
export function CustomizeSection() {
  useLanguage()
  const target = useToolSettingsTarget(ALL)
  const [page, setPage] = useState<ToolSettingsSection>(() => target?.section ?? 'connectors')
  useEffect(() => {
    if (target) setPage(target.section)
  }, [target])
  const counts = useTabCounts(page)
  // A link's target applies only on the page it named; choosing another page from the list starts that page clean.
  const asked = target?.section === page ? target : null
  const item = asked?.item ? { id: asked.item } : null
  const tabs = (
    <SegmentedControl
      aria-label={t('Connectors and skills')}
      value={[page]}
      onValueChange={(values) => values[0] && setPage(values[0] as ToolSettingsSection)}
    >
      {PAGES.map(({ id, label, Icon }) => (
        <SegmentedItem key={id} value={id}>
          <Icon size={13} aria-hidden="true" />
          {t(label)}
          {counts[id] !== undefined && (
            <span className="text-micro font-medium text-(--text-3) tabular-nums">{counts[id]}</span>
          )}
        </SegmentedItem>
      ))}
    </SegmentedControl>
  )
  return (
    <ToolTabsContext.Provider value={tabs}>
      <div className="@container flex w-full min-w-0 flex-col">
        {page === 'connectors' && <BuiltInConnectors open={item} install={asked?.install ?? null} />}
        {page === 'mcp' && <McpSection open={item} />}
        {page === 'plugins' && (
          <PluginsSection
            open={item}
            install={asked?.install ?? null}
            kind={asked ? (asked.kind ?? null) : undefined}
          />
        )}
        {page === 'skills' && (
          <>
            <SkillsSection onOpenPlugins={() => setPage('plugins')} open={item} install={asked?.installSkill ?? null} />
            <ProviderFound kind="skills" />
          </>
        )}
      </div>
    </ToolTabsContext.Provider>
  )
}
