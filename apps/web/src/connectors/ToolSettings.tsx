import { useEffect, useState } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { t, useLanguage } from '../i18n'
import { McpSection } from './McpSection'
import { BuiltInConnectors, PluginsSection } from '../plugins/PluginsSection'
import { ChannelsSection } from './ChannelsSection'
import { SkillsSection } from './SkillsSection'
import { ProviderFound } from './ProviderFound'
import { useToolSettingsTarget } from './openToolSettings'

type ConnectorView = 'services' | 'mcp' | 'channels'
const CONNECTOR_SECTIONS = ['connectors', 'mcp'] as const
const PLUGIN_SECTIONS = ['plugins'] as const
const SKILL_SECTIONS = ['skills'] as const

/**
 * Settings → Connectors: what Ramu signs in to. Services built into Ramu (Jira, Linear, Google, Microsoft), MCP servers
 * (added by hand or by a plugin, which each says), and channels (chat apps linked to Ramu's chat), with the servers each
 * agent's own config already declares beneath Ramu's own.
 */
export function ConnectorSettings({ show }: { show?: { view: ConnectorView } }) {
  useLanguage()
  const target = useToolSettingsTarget(CONNECTOR_SECTIONS)
  const [view, setView] = useState<ConnectorView>(() => show?.view ?? (target?.section === 'mcp' ? 'mcp' : 'services'))
  useEffect(() => {
    if (show) setView(show.view)
  }, [show])
  useEffect(() => {
    if (target) setView(target.section === 'mcp' ? 'mcp' : 'services')
  }, [target])
  const item = target?.item ? { id: target.item } : null
  return (
    <Tabs value={view} onValueChange={(next) => setView(next as ConnectorView)} className="flex-col gap-5">
      <TabsList variant="line" className="h-9! w-full justify-start gap-4 border-b border-(--line) p-0">
        <TabsTrigger value="services" className="flex-none px-0.5 text-control">
          {t('Services')}
        </TabsTrigger>
        <TabsTrigger value="mcp" className="flex-none px-0.5 text-control">
          {t('MCP servers')}
        </TabsTrigger>
        <TabsTrigger value="channels" className="flex-none px-0.5 text-control">
          {t('Channels')}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="services" className="@container flex flex-col">
        <BuiltInConnectors
          open={target?.section === 'connectors' ? item : null}
          install={target?.section === 'connectors' ? target.install : null}
        />
      </TabsContent>
      <TabsContent value="mcp" className="@container flex flex-col">
        <McpSection open={target?.section === 'mcp' ? item : null} />
        <ProviderFound kind="mcp" />
      </TabsContent>
      <TabsContent value="channels" className="@container flex flex-col">
        {view === 'channels' && <ChannelsSection />}
      </TabsContent>
    </Tabs>
  )
}

/** Settings → Plugins: packages from Ramu's plugin index and other indexes, installed and to install. */
export function PluginSettings() {
  useLanguage()
  const target = useToolSettingsTarget(PLUGIN_SECTIONS)
  return (
    <div className="@container flex flex-col">
      <PluginsSection
        open={target?.item ? { id: target.item } : null}
        install={target?.install ?? null}
        kind={target ? (target.kind ?? null) : undefined}
      />
    </div>
  )
}

/** Settings → Skills: Ramu's skills, the directory to add from, and what each agent's own folders already declare. */
export function SkillSettings({ onOpenPlugins }: { onOpenPlugins: () => void }) {
  useLanguage()
  const target = useToolSettingsTarget(SKILL_SECTIONS)
  return (
    <div className="@container flex flex-col">
      <SkillsSection
        onOpenPlugins={onOpenPlugins}
        open={target?.item ? { id: target.item } : null}
        install={target?.installSkill ?? null}
      />
      <ProviderFound kind="skills" />
    </div>
  )
}
