import { useEffect, useState } from 'react'
import { BookOpen, Plug, Puzzle, Server } from '@/icons'
import { t, useLanguage } from '../i18n'
import { ListRow, SectionList } from '../navigation/SectionLayout'
import { McpSection } from './McpSection'
import { BuiltInConnectors, PluginsSection } from '../plugins/PluginsSection'
import { SkillsSection } from './SkillsSection'
import { ProviderFound } from './ProviderFound'
import { useToolSettingsTarget, type ToolSettingsSection } from './openToolSettings'

/**
 * Customize's list: what agents sign in to first (Connectors, with MCP servers under it as the other kind of
 * connection), then Plugins, which bundle connections with skills, then Skills on their own.
 */
const PAGES: { id: ToolSettingsSection; label: string; detail: string; Icon: typeof Plug; depth?: number }[] = [
  { id: 'connectors', label: 'Connectors', detail: 'Services built into Ramu', Icon: Plug },
  { id: 'mcp', label: 'MCP servers', detail: 'Tools from other servers', Icon: Server, depth: 1 },
  { id: 'plugins', label: 'Plugins', detail: 'Skills and servers in one install', Icon: Puzzle },
  { id: 'skills', label: 'Skills', detail: 'Instructions for a kind of task', Icon: BookOpen },
]
const ALL: readonly ToolSettingsSection[] = PAGES.map((page) => page.id)

/**
 * Customize: what agents reach beyond their own model, one page at a time. Its list picks Connectors, MCP servers,
 * Plugins or Skills; the center shows what is installed and what to add, opening on whatever a link asked for.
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
      <SectionList label={t('Customize')}>
        {PAGES.map(({ id, label, detail, Icon, depth }) => (
          <ListRow
            key={id}
            depth={depth}
            icon={<Icon />}
            title={t(label)}
            status={t(detail)}
            selected={page === id}
            onClick={() => setPage(id)}
          />
        ))}
      </SectionList>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto scroll-fade-y">
        <div className="@container mx-auto flex w-full max-w-[920px] flex-col px-8 pt-5 pb-10">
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
