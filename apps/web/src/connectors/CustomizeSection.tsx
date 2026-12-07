import { useEffect, useState } from 'react'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { t, useLanguage } from '../i18n'
import { McpSection } from './McpSection'
import { BuiltInConnectors, PluginsSection } from '../plugins/PluginsSection'
import { SkillsSection } from './SkillsSection'
import { ProviderFound } from './ProviderFound'
import { useToolSettingsTarget, type ToolSettingsSection } from './openToolSettings'

/**
 * Its tabs: what agents sign in to first (Connectors, then MCP servers as the other kind of connection), then Plugins,
 * which bundle connections with skills, then Skills on their own.
 */
const PAGES: { id: ToolSettingsSection; label: string }[] = [
  { id: 'connectors', label: 'Connectors' },
  { id: 'mcp', label: 'MCP servers' },
  { id: 'plugins', label: 'Plugins' },
  { id: 'skills', label: 'Skills' },
]
const ALL: readonly ToolSettingsSection[] = PAGES.map((page) => page.id)

/**
 * Settings' Connectors and skills: what agents reach beyond their own model, one tab at a time. Its tabs pick
 * Connectors, MCP servers, Plugins or Skills; each shows what is installed and what to add, opening on whatever a link
 * asked for.
 */
export function CustomizeSection() {
  useLanguage()
  const target = useToolSettingsTarget(ALL)
  const [page, setPage] = useState<ToolSettingsSection>(() => target?.section ?? 'connectors')
  useEffect(() => {
    if (target) setPage(target.section)
  }, [target])
  // A link's target applies only on the page it named; choosing another page from the list starts that page clean.
  const asked = target?.section === page ? target : null
  const item = asked?.item ? { id: asked.item } : null
  return (
    <>
      <Tabs value={page} onValueChange={(next) => setPage(next as ToolSettingsSection)} className="mb-5">
        <TabsList variant="line" className="h-9! w-full justify-start gap-4 border-b border-(--line) p-0">
          {PAGES.map(({ id, label }) => (
            <TabsTrigger key={id} value={id} className="flex-none px-0.5 text-control">
              {t(label)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className="flex min-w-0 flex-col">
        <div className="@container flex w-full flex-col">
          {page === 'connectors' && <BuiltInConnectors open={item} install={asked?.install ?? null} />}
          {page === 'mcp' && (
            <>
              <McpSection open={item} />
              <ProviderFound kind="mcp" />
            </>
          )}
          {page === 'plugins' && (
            <PluginsSection
              open={item}
              install={asked?.install ?? null}
              kind={asked ? (asked.kind ?? null) : undefined}
            />
          )}
          {page === 'skills' && (
            <>
              <SkillsSection
                onOpenPlugins={() => setPage('plugins')}
                open={item}
                install={asked?.installSkill ?? null}
              />
              <ProviderFound kind="skills" />
            </>
          )}
        </div>
      </div>
    </>
  )
}
