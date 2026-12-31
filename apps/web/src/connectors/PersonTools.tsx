import { useContext, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  CAREFUL_HELP,
  CAREFUL_LABEL,
  PERSON_USES,
  toolUse,
  type PersonServer,
  type PersonServerChange,
  type PersonServerChoice,
  type PersonToolUse,
} from '@ramu/shared/personTools'
import type { ChannelPerson } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { Switch } from '@/components/ui/switch'
import { Dropdown } from '../Menu'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { SettingsScopeContext, useSettingsEvents, useSettingsInvoke } from '../settings/SettingsScope'
import { SETTINGS_CARD_LINE } from '../settings/cards'

const uses = () => PERSON_USES.map(({ id, label }) => ({ value: id, label: t(label) }))

/** The MCP servers a person who can ask may use: each one asks the owner first or works without asking. */
export function PersonTools({
  person,
  busy,
  onChange,
}: {
  person: ChannelPerson
  busy: boolean
  onChange: (serverId: string, change: PersonServerChange) => void
}) {
  const invoke = useSettingsInvoke()
  const on = useSettingsEvents()
  const host = useContext(SettingsScopeContext)?.primaryId ?? ''
  const found = useQuery({
    queryKey: ['channel-person-servers', host],
    queryFn: () => invoke('channels.person.servers'),
  })
  const refetch = found.refetch
  useEffect(() => on('mcp:changed', () => void refetch()), [on, refetch])
  if (found.error) return <p className="m-0 text-destructive">{errorText(found.error)}</p>
  if (!found.data) return <LoadingLine label={t('Loading MCP servers…')} />
  const servers = person.servers ?? []
  const choices = found.data
  const addable = choices.filter((choice) => !choice.off && !servers.some((server) => server.id === choice.id))
  return (
    <div
      className="flex flex-col gap-1"
      role="group"
      aria-label={t('MCP servers {name} can use', { name: person.called })}
    >
      {servers.map((server) => {
        const choice = choices.find((entry) => entry.id === server.id)
        // One that was removed from the host does nothing, so there is nothing to show.
        return choice ? (
          <ServerLines
            key={server.id}
            server={server}
            choice={choice}
            busy={busy}
            onChange={(change) => onChange(server.id, change)}
          />
        ) : null
      })}
      <div className={SETTINGS_CARD_LINE}>
        <span className="text-muted-foreground">
          {addable.length || servers.length
            ? t('Works on all their accounts, and only for messages they write.')
            : t('Turn on an MCP server in Customize first.')}
        </span>
        {addable.length > 0 && (
          <Dropdown
            label={t('Add an MCP server')}
            value=""
            placeholder={t('Add an MCP server…')}
            disabled={busy}
            options={addable.map((choice) => ({ value: choice.id, label: choice.name }))}
            onChange={(id) => onChange(id, { use: 'ask' })}
          />
        )}
      </div>
    </div>
  )
}

function ServerLines({
  server,
  choice,
  busy,
  onChange,
}: {
  server: PersonServer
  choice: PersonServerChoice
  busy: boolean
  onChange: (change: PersonServerChange) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className={SETTINGS_CARD_LINE}>
        <span className="min-w-0 flex-1 truncate">
          {choice.name}
          {choice.off && <span className="text-muted-foreground"> · {t('Off in Customize')}</span>}
        </span>
        <Dropdown
          label={t('How {0} works for them', { 0: choice.name })}
          value={server.use}
          disabled={busy}
          options={uses()}
          onChange={(use) => onChange({ use: use as PersonToolUse })}
        />
        {choice.tools.length > 0 && (
          <Button type="button" variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? t('Hide tools') : t('Tools')}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          aria-label={t('Remove {0}', { 0: choice.name })}
          onClick={() => onChange({ use: null })}
        >
          {t('Remove')}
        </Button>
      </div>
      {server.use === 'free' && (
        <div className={SETTINGS_CARD_LINE}>
          <span className="min-w-0 flex-1">
            {t(CAREFUL_LABEL)}
            <span className="text-muted-foreground"> · {t(CAREFUL_HELP)}</span>
          </span>
          <Switch
            aria-label={t(CAREFUL_LABEL)}
            checked={server.careful}
            disabled={busy}
            onCheckedChange={(careful) => onChange({ careful })}
          />
        </div>
      )}
      {open &&
        choice.tools.map((tool) => (
          <div key={tool.name} className={SETTINGS_CARD_LINE}>
            <span className="min-w-0 flex-1 truncate pl-4" title={tool.name}>
              {tool.name}
              {tool.always ? (
                <span className="text-muted-foreground"> · {t('The server says it always needs you')}</span>
              ) : tool.guarded ? (
                <span className="text-muted-foreground"> · {t('Better to ask')}</span>
              ) : null}
            </span>
            <Dropdown
              label={t('How {0} works for them', { 0: tool.name })}
              value={toolUse(server, tool)}
              disabled={busy || !!tool.always}
              options={uses()}
              onChange={(use) => onChange({ tool: { name: tool.name, use: use as PersonToolUse } })}
            />
          </div>
        ))}
    </>
  )
}
