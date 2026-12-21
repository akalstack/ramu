import { useState } from 'react'
import { View } from 'react-native'
import {
  foundInText,
  FOUND_PLACE,
  foundPlace,
  importable,
  type FoundMcpServer,
  type FoundMcpServers,
} from '@ramu/shared/mcpUse'
import type { McpConnectorManagement } from '@ramu/shared/mcp'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import { useSay } from '../i18n'
import { font, space } from '../theme'
import { McpUsers, type McpUsersChoice } from './McpUsers'
import { ActionError } from './Screen'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, T } from './ui'

/**
 * Import on the phone: the servers in the person's own files and projects to tick, then who uses them and where. Ramu
 * copies names and addresses only; the keys a server needs are asked for in its details next.
 */
export function McpImport({
  hostId,
  found,
  providerManaged = [],
  start,
  busy,
  failed,
  canAdminister,
  onImport,
}: {
  hostId: string
  found: FoundMcpServers
  providerManaged?: NonNullable<McpConnectorManagement['providerManaged']>
  /** A server ticked from the start, opened from its own row. */
  start?: string
  busy: boolean
  /** Why some of the ticked servers were not imported, by key; the rest were. */
  failed: Record<string, string>
  canAdminister: boolean
  /** `place` is '' for everywhere, or `FOUND_PLACE` for where each was found. */
  onImport: (servers: FoundMcpServer[], use: McpUsersChoice, place: string) => void
}) {
  const say = useSay()
  const [ticked, setTicked] = useState<string[]>(start ? [start] : [])
  const [use, setUse] = useState<McpUsersChoice>({ providers: [...AGENT_PROVIDERS] })
  // Follows what is ticked until the person chooses a place themselves.
  const [place, setPlace] = useState<string | null>(null)
  const chosen = importable(found.servers).filter((server) => ticked.includes(server.key))
  const inProjects = foundPlace(chosen) !== ''
  const where = place ?? (inProjects ? FOUND_PLACE : '')
  const toggle = (key: string) =>
    setTicked((current) => (current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key]))
  const caption = { paddingHorizontal: space.l, paddingTop: space.s }
  return (
    <View style={{ paddingBottom: space.l }}>
      <T size={font.control} tone="text2" style={{ paddingHorizontal: space.l }}>
        {say(
          'Ramu keeps its own copy of each server and gives it to the agents you choose. The original files are not changed.',
        )}
      </T>
      {found.servers.length ? (
        <SheetGroup title={say('Servers found')}>
          {found.servers.map((server) => {
            const on = !server.connectionId && !server.blocked && ticked.includes(server.key)
            return (
              <SheetOption
                key={server.key}
                title={server.name}
                help={[
                  failed[server.key] ? say(failed[server.key]!) : '',
                  server.connectionId ? say('Imported') : server.blocked ? say(server.blocked) : '',
                  // Before the address, whose length may leave no room for more.
                  say('Agents: {0}', { 0: server.agents.map(providerName).join(', ') }),
                  server.keys.length && !server.connectionId ? say('Needs {0}', { 0: server.keys.join(', ') }) : '',
                  server.address,
                  say('In {places}', { places: foundInText(server, say) }),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                selected={on}
                disabled={busy || !!server.connectionId || !!server.blocked}
                onPress={() => toggle(server.key)}
              />
            )
          })}
        </SheetGroup>
      ) : (
        <T tone="text2" style={caption}>
          {say('None of your agents has an MCP server in its own settings.')}
        </T>
      )}
      {chosen.length ? (
        <>
          <McpUsers hostId={hostId} value={use} onChange={setUse} loginChoice disabled={busy} />
          <SheetGroup title={say('Where it works')}>
            <SheetOption
              title={say('Everywhere')}
              selected={where === ''}
              disabled={busy}
              onPress={() => setPlace('')}
            />
            {inProjects ? (
              <SheetOption
                title={say('Where each was found')}
                help={foundInText({ projects: chosen.flatMap((server) => server.projects), sources: [] }, say)}
                selected={where === FOUND_PLACE}
                disabled={busy}
                onPress={() => setPlace(FOUND_PLACE)}
              />
            ) : null}
          </SheetGroup>
          {chosen.some((server) => server.keys.length) ? (
            <T size={font.caption} tone="text2" style={caption}>
              {say('Keys stay in the original files. Ramu asks you for the ones these servers need next.')}
            </T>
          ) : null}
        </>
      ) : null}
      {providerManaged.length ? (
        <T size={font.caption} tone="text2" style={caption}>
          {say('Kept by the agent itself, so they cannot be imported: {0}', {
            0: providerManaged.map((item) => `${item.name} (${providerName(item.provider)})`).join(', '),
          })}
        </T>
      ) : null}
      {found.diagnostics.length ? (
        <T size={font.caption} tone="text2" style={caption}>
          {say('{count} files could not be read', { count: found.diagnostics.length })}
        </T>
      ) : null}
      {Object.keys(failed).length ? (
        <ActionError style={caption}>{say('Some servers were not imported. The reason is on each one.')}</ActionError>
      ) : null}
      <View style={{ paddingHorizontal: space.l, paddingTop: space.l }}>
        <Button
          title={chosen.length > 1 ? say('Import {count} servers', { count: chosen.length }) : say('Import')}
          busy={busy}
          disabled={!canAdminister || !chosen.length}
          onPress={() => onImport(chosen, use, where)}
        />
      </View>
    </View>
  )
}
