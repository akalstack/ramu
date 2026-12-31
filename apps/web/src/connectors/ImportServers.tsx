import { useId, useState } from 'react'
import type { McpConnectorManagement } from '@ramu/shared/mcp'
import { foundInText, foundPlace, importable, type FoundMcpServer, type FoundMcpServers } from '@ramu/shared/mcpUse'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import type { Project } from '@ramu/shared/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { Dialog } from '../Menu'
import { t, useLanguage } from '../i18n'
import { ramu } from '../ipc'
import { ProviderIcon } from '../models/ProviderIcon'
import { useAdminister } from '../settings/administerNote'
import type { LoginNames } from './loginNames'
import { EVERY_USE, UseFor, type ChatAppChoice, type UseChoice } from './UseFor'

/** Claude's own help page on connectors, which says where to manage them. Other agents have no such page to point to. */
const CLAUDE_CONNECTORS_URL =
  'https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities'

/**
 * The servers in the person's own files and their projects, to tick and give to the agents and logins they choose. It
 * copies names and addresses only, and changes none of those files.
 */
export function ImportServers({
  found,
  providerManaged = [],
  start,
  projects,
  chatApps,
  loginsOf,
  busy,
  failed,
  error,
  canAdminister,
  onCancel,
  onImport,
}: {
  found: FoundMcpServers
  providerManaged?: NonNullable<McpConnectorManagement['providerManaged']>
  /** A server ticked from the start, opened from its own row. */
  start?: string
  projects: Project[]
  chatApps: ChatAppChoice[]
  loginsOf: LoginNames
  busy: boolean
  /** Why some of the ticked servers were not imported, by key; the rest were. */
  failed: Record<string, string>
  error: string | null
  canAdminister: boolean
  onCancel: () => void
  onImport: (servers: FoundMcpServer[], use: UseChoice) => void
}) {
  useLanguage()
  const id = useId()
  const refusal = useAdminister().note
  const [ticked, setTicked] = useState<string[]>(start ? [start] : [])
  const [use, setUse] = useState<UseChoice>(EVERY_USE)
  // Follows what is ticked until the person chooses a place themselves.
  const [place, setPlace] = useState<string | null>(null)
  const open = importable(found.servers)
  const chosen = open.filter((server) => ticked.includes(server.key))
  const suggested = foundPlace(chosen)
  const value = { ...use, place: place ?? suggested }
  return (
    <Dialog
      title={t('Import MCP servers')}
      confirmLabel={chosen.length > 1 ? t('Import {count} servers', { count: chosen.length }) : t('Import')}
      confirmDisabled={!canAdminister || !chosen.length}
      busy={busy}
      leavable
      error={error ?? (canAdminister ? null : t(refusal))}
      onConfirm={() => onImport(chosen, value)}
      onCancel={onCancel}
    >
      <div className="dialog-wide flex min-w-0 flex-col gap-3">
        <p className="m-0 text-control text-muted-foreground">
          {t(
            'Ramu keeps its own copy of each server and gives it to the agents you choose. The original files are not changed.',
          )}
        </p>
        {found.servers.length ? (
          <ul aria-label={t('Servers found')} className="m-0 flex max-h-[300px] list-none flex-col overflow-y-auto p-0">
            {found.servers.map((server) => {
              const off = !!server.connectionId || !!server.blocked
              const note = failed[server.key] ?? (server.connectionId ? undefined : server.blocked)
              return (
                <li key={server.key}>
                  <label
                    htmlFor={`${id}-${server.key}`}
                    className="flex min-w-0 items-start gap-2.5 rounded-(--radius-row) px-2 py-1.5 hover:bg-hover"
                  >
                    <Checkbox
                      id={`${id}-${server.key}`}
                      className="mt-0.5"
                      checked={ticked.includes(server.key) && !off}
                      disabled={off || busy}
                      onCheckedChange={(checked) =>
                        setTicked((current) =>
                          checked ? [...current, server.key] : current.filter((key) => key !== server.key),
                        )
                      }
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-control font-medium text-foreground">{server.name}</span>
                        {server.connectionId && <Badge variant="secondary">{t('Imported')}</Badge>}
                      </span>
                      <span className="truncate font-mono text-caption text-muted-foreground" title={server.address}>
                        {server.address}
                      </span>
                      <span className="truncate text-caption text-(--text-3)" title={foundInText(server, t)}>
                        {t('In {places}', { places: foundInText(server, t) })}
                        {server.keys.length > 0 &&
                          !server.connectionId &&
                          ` · ${t('Needs {0}', { 0: server.keys.join(', ') })}`}
                      </span>
                      {note && (
                        <span className={failed[server.key] ? 'text-caption text-bad' : 'text-caption text-(--text-3)'}>
                          {t(note)}
                        </span>
                      )}
                    </span>
                    <span className="flex flex-none items-center gap-1 pt-0.5">
                      <span className="sr-only">
                        {t('Agents: {0}', { 0: server.agents.map(providerName).join(', ') })}
                      </span>
                      {AGENT_PROVIDERS.filter((provider) => server.agents.includes(provider)).map((provider) => (
                        <span key={provider} aria-hidden title={providerName(provider)}>
                          <ProviderIcon provider={provider} size={14} />
                        </span>
                      ))}
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="m-0 text-control text-muted-foreground">
            {t('None of your agents has an MCP server in its own settings.')}
          </p>
        )}
        {chosen.length > 0 && (
          <UseFor
            value={value}
            onChange={(next) => {
              setUse(next)
              if (next.place !== value.place) setPlace(next.place)
            }}
            projects={projects}
            chatApps={chatApps}
            loginsOf={loginsOf}
            foundPlace={chosen.length > 1}
            disabled={busy}
          />
        )}
        {chosen.some((server) => server.keys.length > 0) && (
          <p className="m-0 text-caption text-muted-foreground">
            {t('Keys stay in the original files. Ramu asks you for the ones these servers need next.')}
          </p>
        )}
        {providerManaged.length > 0 && (
          <div className="flex min-w-0 items-center justify-between gap-3 border-t border-line pt-2.5 text-caption text-muted-foreground">
            <span className="min-w-0">
              {t('Kept by the agent itself, so they cannot be imported: {0}', {
                0: providerManaged.map((item) => `${item.name} (${providerName(item.provider)})`).join(', '),
              })}
            </span>
            {providerManaged.some((item) => item.provider === 'claude-code') && (
              <Button
                size="sm"
                variant="ghost"
                className="flex-none"
                onClick={() => void ramu.invoke('app.openExternal', CLAUDE_CONNECTORS_URL).catch(() => {})}
              >
                {t('Manage connectors')}
              </Button>
            )}
          </div>
        )}
        {found.diagnostics.length > 0 && (
          <details className="text-caption text-muted-foreground">
            <summary className="cursor-default select-none">
              {t('{count} files could not be read', { count: found.diagnostics.length })}
            </summary>
            <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0">
              {found.diagnostics.map((item) => (
                <li key={item.file} className="break-all">
                  {item.file}: {item.message}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Dialog>
  )
}
