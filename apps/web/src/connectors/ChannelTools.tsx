import { useContext, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  chatAppName,
  chatAppTools,
  onlyHere,
  withChatApp,
  withOthers,
  type ChatAppTool,
} from '@ramu/shared/chatAppTools'
import type { McpConnectorManagement } from '@ramu/shared/mcp'
import type { ChannelInfo } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Combobox } from '@/components/combobox'
import { Switch } from '@/components/ui/switch'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { SettingsScopeContext, useSettingsEvents, useSettingsInvoke } from '../settings/SettingsScope'
import { SETTINGS_CARD_LINE } from '../settings/cards'

type ServerEntry = McpConnectorManagement['connections'][number]

/**
 * A chat app's Tools: the MCP servers and skills its threads use, each saying why (every thread has it, or it is kept
 * here), with a switch to use it here or not, "Others can use this too" for a server when the app has Can ask people,
 * and Add for one installed elsewhere. The same choices as a server's or skill's Where it works, seen from the app.
 */
export function ChannelTools({
  channel,
  channels,
  canAdminister,
}: {
  channel: ChannelInfo
  channels: ChannelInfo[]
  canAdminister: boolean
}) {
  useLanguage()
  const invoke = useSettingsInvoke()
  const on = useSettingsEvents()
  const hostKey = useContext(SettingsScopeContext)?.primaryId ?? ''
  const servers = useQuery({
    queryKey: ['channel-tools', hostKey, 'mcpConnectors.status'],
    queryFn: () => invoke('mcpConnectors.status'),
  })
  const skills = useQuery({
    queryKey: ['channel-tools', hostKey, 'learning.get'],
    queryFn: () => invoke('learning.get'),
  })
  const refetchServers = servers.refetch
  const refetchSkills = skills.refetch
  useEffect(() => on('mcp:changed', () => void refetchServers()), [on, refetchServers])
  useEffect(() => on('memory:changed', () => void refetchSkills()), [on, refetchSkills])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showEverywhere, setShowEverywhere] = useState(false)
  if (!servers.data) return null
  const entries = servers.data.connections
  // A device that may not read the skills library still sees and changes the servers.
  const library = skills.data?.skills ?? []
  const state = chatAppTools(channel.id, entries, library)
  const app = chatAppName(channel, channels)
  // Who else may talk here: only then is there anyone a server's "Others can use this too" lets in.
  const others = channel.canAsk.length > 0
  const disabled = busy || !canAdminister
  const run = (work: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    work()
      .then(() => Promise.all([refetchServers(), refetchSkills()]))
      .catch((reason: unknown) => setError(errorText(reason)))
      .finally(() => setBusy(false))
  }
  const serverOf = (id: string): ServerEntry['connection'] | undefined =>
    entries.find((entry) => entry.connection.id === id)?.connection
  const skillOf = (id: string) => library.find((skill) => skill.id === id)
  const setScope = (
    id: string,
    change: (scope: ServerEntry['connection']['scope']) => ServerEntry['connection']['scope'],
  ) => {
    const server = serverOf(id)
    if (server) run(() => invoke('mcpConnectors.setScope', id, change(server.scope)))
  }
  const setEnabled = (id: string, enabled: boolean) => {
    const server = serverOf(id)
    if (!server) return
    const { id: _id, hostId: _host, revision: _revision, ...definition } = server
    run(() => invoke('mcpConnectors.save', { ...definition, enabled }, id))
  }
  /** Off here: a tool kept to this app alone turns off; one shared with other places just leaves this app. */
  const use = (tool: ChatAppTool, wanted: boolean) => {
    if (tool.kind === 'server') {
      if (wanted || tool.reach === 'only-here') return setEnabled(tool.id, wanted)
      return setScope(tool.id, (scope) => withChatApp(scope, channel.id, false))
    }
    const skill = skillOf(tool.id)
    if (wanted || tool.reach === 'only-here')
      return run(() => invoke('learning.control', tool.id, wanted ? 'restore' : 'disable'))
    run(() =>
      invoke(
        'skills.setChannels',
        tool.id,
        (skill?.channels ?? []).filter((id) => id !== channel.id),
      ),
    )
  }
  const keepHere = (tool: ChatAppTool) =>
    tool.kind === 'server'
      ? setScope(tool.id, (scope) => onlyHere(scope, channel.id))
      : run(() => invoke('skills.setChannels', tool.id, [channel.id]))
  const add = (value: string) => {
    const [kind, id] = value.split(':') as ['server' | 'skill', string]
    if (kind === 'server') return setScope(id, (scope) => withChatApp(scope, channel.id, true))
    run(() => invoke('skills.setChannels', id, [...(skillOf(id)?.channels ?? []), channel.id]))
  }
  const reason = (tool: ChatAppTool) =>
    tool.reach === 'everywhere'
      ? t('Available everywhere')
      : tool.reach === 'only-here'
        ? t('Only in {0}', { 0: app })
        : t('In {0} and elsewhere', { 0: app })
  const row = (tool: ChatAppTool) => (
    <div key={`${tool.kind}:${tool.id}`} className={SETTINGS_CARD_LINE}>
      <span className="min-w-0 flex-1 truncate">
        {tool.name}
        <span className="text-muted-foreground">
          {' · '}
          {tool.kind === 'skill' ? t('Skill') : t('MCP server')}
          {' · '}
          {reason(tool)}
        </span>
      </span>
      {tool.kind === 'server' && others && (
        <span className="flex flex-none items-center gap-1.5 text-muted-foreground">
          <Switch
            aria-label={t('Others in {0} can use {name}', { 0: app, name: tool.name })}
            checked={tool.others === true}
            disabled={disabled || !tool.on}
            onCheckedChange={(checked) => setScope(tool.id, (scope) => withOthers(scope, channel.id, checked))}
          />
          <span aria-hidden>{t('Others can use this too')}</span>
        </span>
      )}
      {tool.reach === 'everywhere' ? (
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled}
          title={t('Use it in {0} and nowhere else', { 0: app })}
          onClick={() => keepHere(tool)}
        >
          {t('Only here')}
        </Button>
      ) : (
        <Switch
          aria-label={t('Use {name} in {0}', { name: tool.name, 0: app })}
          checked={tool.on}
          disabled={disabled}
          onCheckedChange={(checked) => use(tool, checked)}
        />
      )}
    </div>
  )
  return (
    <div className="flex flex-col gap-1" role="group" aria-label={t('Tools in {0}', { 0: app })}>
      <span>
        <strong className="font-medium">{t('Tools')}</strong>
        <span className="text-muted-foreground">
          {' · '}
          {others
            ? t(
                'MCP servers and skills its threads can use. A server runs only for your own messages unless others can use it.',
              )
            : t('MCP servers and skills its threads can use.')}
        </span>
      </span>
      {state.tools.map(row)}
      {state.everywhereSkills.length > 0 && (
        <>
          <div className={SETTINGS_CARD_LINE}>
            <span className="text-muted-foreground">
              {t('{0} skills available everywhere', { 0: String(state.everywhereSkills.length) })}
            </span>
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={showEverywhere}
              onClick={() => setShowEverywhere(!showEverywhere)}
            >
              {showEverywhere ? t('Hide') : t('Show')}
            </Button>
          </div>
          {showEverywhere && state.everywhereSkills.map(row)}
        </>
      )}
      {state.addable.length > 0 && (
        <div className={SETTINGS_CARD_LINE}>
          <span className="text-muted-foreground">{t('Use an installed server or skill here too')}</span>
          <Combobox
            label={t('Add a tool to {0}', { 0: app })}
            value=""
            placeholder={t('Add…')}
            disabled={disabled}
            options={state.addable.map((tool) => ({
              value: `${tool.kind}:${tool.id}`,
              label: tool.name,
              group: tool.kind === 'server' ? t('MCP servers') : t('Skills'),
            }))}
            onChange={add}
          />
        </div>
      )}
      {!state.tools.length && !state.everywhereSkills.length && !state.addable.length && (
        <span className="text-muted-foreground">{t('No MCP servers or skills yet. Add them in Customize.')}</span>
      )}
      {error && (
        <p role="alert" className="m-0 text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
