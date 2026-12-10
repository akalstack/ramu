// The phone's Customize rules, kept free of React Native so they run under node --test: an MCP server's form and the
// calls it makes, a pasted JSON config, a switch that shows its change at once, and the skills.sh search.
import type { RamuMethods } from '@ramu/shared/api'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import type { AgentProvider, DirectorySkill, ManagedSkill } from '@ramu/shared/types'

/** What a failed call says, for a toast or a line under its control. */
export const messageOf = (reason: unknown): string =>
  reason && typeof reason === 'object' && typeof (reason as { message?: unknown }).message === 'string'
    ? (reason as { message: string }).message
    : String(reason)

/** One host call, typed by the host's API: `store.invoke` with its host already chosen. */
export type HostCall = <M extends keyof RamuMethods>(
  method: M,
  ...args: Parameters<RamuMethods[M]>
) => Promise<Awaited<ReturnType<RamuMethods[M]>>>

type McpDefinition = Omit<McpConnectorConnection, 'id' | 'hostId' | 'revision'>

/** A name and a value the server needs: an environment variable for a command, a header for an address. */
export interface McpPair {
  name: string
  value: string
}

/** An MCP server as the phone's Add server sheet holds it, one row per argument and per secret. */
export interface McpForm {
  name: string
  kind: 'command' | 'address'
  command: string
  args: string[]
  /** The folder on the host the command runs in. */
  folder: string
  url: string
  /** Stored on the host as secrets, never in the server's definition. */
  secrets: McpPair[]
}

export const emptyMcpForm = (folder = ''): McpForm => ({
  name: '',
  kind: 'command',
  command: '',
  args: [],
  folder,
  url: '',
  secrets: [],
})

const SECRET_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,127}$/
/** The host checks this too; saying it before saving keeps what was typed. POSIX or Windows. */
const absolute = (path: string) => path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\')
const filled = (pairs: readonly McpPair[]) => pairs.filter((pair) => pair.name.trim() || pair.value)

/** What stops the form from saving, as an English copy key, or null when it is ready. */
export function mcpFormProblem(form: McpForm): string | null {
  if (!form.name.trim()) return 'Name the server.'
  if (form.kind === 'address') {
    let url: URL
    try {
      url = new URL(form.url.trim())
    } catch {
      return 'Enter the server’s address, starting with https://.'
    }
    if (url.protocol !== 'https:') return 'Enter the server’s address, starting with https://.'
    if (url.username || url.password || url.search || url.hash)
      return 'Leave keys out of the address and add them as headers below.'
  } else {
    if (!form.command.trim()) return 'Enter the command that starts the server.'
    if (!absolute(form.command.trim())) return 'Use the command’s full path on the host, such as /usr/local/bin/npx.'
    if (!absolute(form.folder.trim())) return 'Enter the folder it runs in by its full path on the host.'
  }
  const pairs = filled(form.secrets)
  if (pairs.some((pair) => !SECRET_NAME.test(pair.name.trim())))
    return 'A name starts with a letter and uses letters, digits, - and _.'
  if (new Set(pairs.map((pair) => pair.name.trim())).size !== pairs.length) return 'Use each name once.'
  if (pairs.some((pair) => !pair.value)) return 'Enter a value for each name, or remove its row.'
  return null
}

/** The definition the host saves for a form, offered to every agent on every project, and the secrets stored after it. */
export function mcpDefinition(
  form: McpForm,
  providers: readonly AgentProvider[] = AGENT_PROVIDERS,
): { definition: McpDefinition; secrets: { kind: 'env' | 'header'; name: string; value: string }[] } {
  const kind = form.kind === 'address' ? 'header' : 'env'
  return {
    definition: {
      name: form.name.trim(),
      serviceAccountId: 'public',
      enabled: true,
      scope: { hostWide: true, projectIds: [] },
      providers: [...providers],
      transport:
        form.kind === 'address'
          ? { type: 'http', url: form.url.trim(), headerSecretRefs: {} }
          : {
              type: 'stdio',
              command: form.command.trim(),
              args: form.args.map((arg) => arg.trim()).filter(Boolean),
              cwd: form.folder.trim(),
              envSecretRefs: {},
            },
    },
    secrets: filled(form.secrets).map((pair) => ({ kind, name: pair.name.trim(), value: pair.value })),
  }
}

/**
 * Adds a server from the form: saved, its secrets stored on the host, then turned on for every signed-in login it is
 * offered to, as the desktop does. Turning on may fail (a sign-in it needs); the server stays added and its row says so.
 */
export async function addMcpServer(
  call: HostCall,
  form: McpForm,
  loginsFor: (connection: McpConnectorConnection) => { provider: AgentProvider; accountId: string }[],
): Promise<{ connection: McpConnectorConnection; on: boolean }> {
  const { definition, secrets } = mcpDefinition(form)
  const connection = await call('mcpConnectors.save', definition)
  for (const secret of secrets)
    await call('mcpConnectors.setSecret', connection.id, secret.kind, secret.name, secret.value)
  const logins = loginsFor(connection)
  const on = logins.length
    ? await call('mcpConnectors.turnOn', connection.id, logins).then(
        () => true,
        () => false,
      )
    : false
  return { connection, on }
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const pairsOf = (value: unknown): McpPair[] =>
  Object.entries(record(value) ?? {})
    .filter(([, inner]) => typeof inner === 'string' || typeof inner === 'number')
    .map(([name, inner]) => ({ name, value: String(inner) }))
const isServer = (value: Record<string, unknown>) =>
  typeof value.command === 'string' || typeof value.url === 'string' || typeof value.serverUrl === 'string'
/** Most instructions paste a handful; more than this is not a config meant for one host. */
const PASTED_SERVERS = 20

/**
 * The servers in a pasted config, each as a form to review: Claude's and Cursor's `mcpServers`, VS Code's `servers`, a
 * map of names to servers, or one server alone. Throws a copy key a person can act on when nothing in it is a server.
 */
export function mcpFormsFromJson(pasted: string, folder = ''): McpForm[] {
  let value: unknown
  try {
    value = JSON.parse(pasted)
  } catch {
    throw new Error('That is not a JSON config. Copy the whole block from the server’s instructions.')
  }
  const root = record(value)
  if (!root) throw new Error('No MCP server in that config. It needs a command or a url.')
  const servers = record(root.mcpServers) ?? record(root.servers) ?? (isServer(root) ? { '': root } : root)
  const forms = Object.entries(servers).flatMap(([name, entry]): McpForm[] => {
    const server = record(entry)
    if (!server || !isServer(server)) return []
    const url = text(server.url) || text(server.serverUrl)
    const label = name || text(server.name)
    if (url) return [{ ...emptyMcpForm(folder), name: label, kind: 'address', url, secrets: pairsOf(server.headers) }]
    return [
      {
        ...emptyMcpForm(text(server.cwd) || folder),
        name: label,
        command: text(server.command),
        args: Array.isArray(server.args) ? server.args.filter((arg) => typeof arg === 'string') : [],
        secrets: pairsOf(server.env),
      },
    ]
  })
  if (!forms.length) throw new Error('No MCP server in that config. It needs a command or a url.')
  return forms.slice(0, PASTED_SERVERS)
}

/**
 * A change shown before the host confirms it, as a switch flips under the finger: `apply` shows it, and when saving
 * fails `revert` puts the old value back and `failed` says why. Resolves with whether the host kept it.
 */
export async function optimistic({
  apply,
  revert,
  save,
  failed,
}: {
  apply: () => void
  revert: () => void
  save: () => Promise<unknown>
  failed: (error: unknown) => void
}): Promise<boolean> {
  apply()
  try {
    await save()
    return true
  } catch (error) {
    revert()
    failed(error)
    return false
  }
}

/** The text a skills.sh search sends, or null under two letters, as the host accepts. */
export const directoryQuery = (typed: string): string | null => {
  const query = typed.trim().slice(0, 100)
  return query.length >= 2 ? query : null
}

/**
 * Searches skills.sh once typing pauses. Only the newest query's answer shows, so a slow answer to an earlier one never
 * replaces it; clearing the field goes back to the popular list at once.
 */
export function directorySearch(
  search: (query: string) => Promise<DirectorySkill[]>,
  show: (results: { query: string; skills: DirectorySkill[] } | null) => void,
  failed: (error: unknown) => void,
  delay = 300,
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let latest: string | null = null
  return {
    change(typed: string) {
      clearTimeout(timer)
      const query = directoryQuery(typed)
      latest = query
      if (!query) return show(null)
      timer = setTimeout(() => {
        search(query).then(
          (skills) => latest === query && show({ query, skills }),
          (error: unknown) => latest === query && failed(error),
        )
      }, delay)
    },
    stop() {
      clearTimeout(timer)
      latest = null
    },
  }
}

/** The directory's rows: the search's answer, else the popular list, leaving out what this host already has. */
export function directoryRows(
  results: { skills: DirectorySkill[] } | null,
  popular: DirectorySkill[] | null,
  have: readonly Pick<ManagedSkill, 'name' | 'installation'>[],
): DirectorySkill[] {
  const held = new Set(have.flatMap((skill) => [skill.name, skill.installation?.source ?? '']))
  return (results?.skills ?? popular ?? []).filter((entry) => !held.has(entry.name))
}

/** A skill name as the host accepts it, from whatever was typed: "Release Notes" becomes release-notes. */
export const skillName = (typed: string) =>
  typed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 64)

/** A name typed as far as a trailing hyphen, ready to save. */
const finalName = (name: string) => name.replace(/-+$/, '')

/** A skill being written or edited on the phone. An edit keeps the revision it started from, so a newer one is not lost. */
export interface SkillDraft {
  id?: string
  revision?: number
  name: string
  description: string
  content: string
}

/** What stops a draft from saving, as an English copy key, or null when it is ready. */
export function skillDraftProblem(draft: SkillDraft): string | null {
  if (!draft.id && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(finalName(draft.name)))
    return 'Name it in lowercase with hyphens, like review-checklist.'
  if (!draft.description.trim()) return 'Say when an agent should use it.'
  if (draft.description.trim().length > 4000) return 'Keep when to use it under 4,000 characters.'
  if (!draft.content.trim()) return 'Write the instructions an agent follows.'
  if (draft.content.trim().length > 24_000) return 'Keep the instructions under 24,000 characters.'
  return null
}

/** Saves a draft: a new skill for every project, or a new revision of the person's own. */
export function saveSkillDraft(call: HostCall, draft: SkillDraft): Promise<ManagedSkill> {
  return draft.id
    ? call('skills.edit', draft.id, { description: draft.description, content: draft.content }, draft.revision ?? 0)
    : call('skills.create', {
        name: finalName(draft.name),
        description: draft.description,
        content: draft.content,
        projectId: null,
      })
}

/**
 * Whether a server's sign-in page returns to an address only the host can open (its own loopback), so the phone pastes
 * the address the browser ended on. A host with an HTTPS address finishes by itself.
 */
export function signInNeedsPaste(url: string): boolean {
  const found = /[?&]redirect_uri=([^&#]*)/.exec(url)
  let redirect = ''
  try {
    redirect = found ? decodeURIComponent(found[1] ?? '') : ''
  } catch {
    // A malformed escape is not an HTTPS address either.
  }
  return !redirect.startsWith('https://')
}
