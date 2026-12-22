import type { McpConnectorConnection } from '@ramu/shared/mcp'
import { sameServer, type Declared } from '../../agent/projectSetup'

/**
 * Per chat: the managed servers whose tools are hidden because the agent already loads the same server, and, under
 * `both:<id>`, the ones the person chose to have twice.
 */
export const DUPLICATE_CHOICE_KEY = 'agent.duplicateChoice'
export type DuplicateChoices = Record<string, string[]>
const bothOf = (connectionId: string) => `both:${connectionId}`

/** Managed servers that are the same as one this session's agent loads from its own configuration. */
export const duplicateConnectionIds = (
  connections: readonly Pick<McpConnectorConnection, 'id' | 'transport'>[],
  native: readonly Pick<Declared, 'transport'>[],
): Set<string> =>
  new Set(
    connections
      .filter((connection) => native.some((server) => sameServer(connection.transport, server.transport)))
      .map((connection) => connection.id),
  )

/**
 * The managed servers a chat is not given: a session never gets the same server twice unless the person asked for both
 * copies there. `beside` are servers from before that rule, which stay as they were until someone chooses who uses them.
 * Ramu never edits the agent's own files to settle it.
 */
export function hiddenConnections(
  choices: DuplicateChoices,
  sessionId: string,
  duplicates: ReadonlySet<string>,
  beside: readonly string[] = [],
): string[] {
  const chosen = choices[sessionId] ?? []
  return [
    ...new Set([
      ...chosen.filter((entry) => !entry.startsWith('both:')),
      ...[...duplicates].filter((id) => !beside.includes(id) && !chosen.includes(bothOf(id))),
    ]),
  ]
}

/** The connections a chat may use once hidden ones are left out; undefined keeps inheriting project policy. */
export const allowedConnections = (hidden: readonly string[], all: readonly { id: string }[]) =>
  hidden.length ? all.map((entry) => entry.id).filter((entry) => !hidden.includes(entry)) : undefined

/** Records one chat's choice: `native` hides Ramu's copy, `both` gives it beside the agent's own. */
export function chooseDuplicate(
  choices: DuplicateChoices,
  sessionId: string,
  connectionId: string,
  use: 'native' | 'both',
): DuplicateChoices {
  const { [sessionId]: current = [], ...rest } = choices
  const others = current.filter((entry) => entry !== connectionId && entry !== bothOf(connectionId))
  return { ...rest, [sessionId]: [...others, use === 'native' ? connectionId : bothOf(connectionId)] }
}
