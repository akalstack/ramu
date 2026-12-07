import { useEffect, useState, type ReactNode } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { t, useLanguage } from '../i18n'
import { RulesSettings } from './RulesSettings'

export type SetupView = 'rules' | 'environment'

/**
 * Settings → Rules and environment: the instructions every agent gets (Rules) and the host's environment variables they run with.
 * MCP servers and skills, whoever declares them, are in Settings → Connectors and skills.
 */
export function AgentSetup({
  initialView = 'rules',
  show,
  environment,
}: {
  initialView?: SetupView
  /** A tab to switch to, such as Settings search opening Environment variables; a new object asks again. */
  show?: { view: SetupView }
  /** The Environment variables tab's content, owned by the settings panel so Save covers it. */
  environment?: ReactNode
}) {
  useLanguage()
  const [view, setView] = useState<SetupView>(() => show?.view ?? initialView)
  useEffect(() => {
    if (show) setView(show.view)
  }, [show])
  return (
    <Tabs value={view} onValueChange={(next) => setView(next as SetupView)} className="flex-col gap-5">
      <TabsList variant="line" className="h-9! w-full justify-start gap-4 border-b border-(--line) p-0">
        <TabsTrigger value="rules" className="flex-none px-0.5 text-control">
          {t('Rules')}
        </TabsTrigger>
        {environment && (
          <TabsTrigger value="environment" className="flex-none px-0.5 text-control">
            {t('Environment variables')}
          </TabsTrigger>
        )}
      </TabsList>
      <TabsContent value="rules" className="flex flex-col">
        <RulesSettings />
      </TabsContent>
      {environment && (
        <TabsContent value="environment" className="flex flex-col">
          {environment}
        </TabsContent>
      )}
    </Tabs>
  )
}
