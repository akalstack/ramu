import type { InteractiveReference, InteractiveState, JsonValue } from './interactive'

/** A field type in an artifact's record schema; a trailing `?` makes the field optional. */
export type ArtifactFieldType = 'string' | 'number' | 'boolean' | 'date' | 'file' | 'json'
export type ArtifactField = ArtifactFieldType | `${ArtifactFieldType}?`

/** One named collection of records an artifact keeps on the host. */
export interface ArtifactCollection {
  fields: Record<string, ArtifactField>
  /** How records written by an earlier version fill fields this version adds or renames. */
  migrate?: Record<string, { from?: string; default?: JsonValue }>
}

/** A flow the artifact offers as a toolbar button and agents can start with artifact_run. */
export interface ArtifactRunDeclaration {
  label: string
  prompt: string
}

/** What an artifact declares it uses, in ramu.json or a `<meta name="ramu-capabilities">` tag. */
export interface ArtifactCapabilities {
  records?: Record<string, ArtifactCollection>
  ai?: {
    /** Why the artifact uses a model, in the person's words: shown in the grant sheet. */
    purpose: string
    quality?: 'fast' | 'smart'
    /** Requests a day; at most 500. */
    daily?: number
    /** Lets artifact runs search the web. */
    web?: boolean
    /** MCP connectors runs may use, each granted by the person. */
    mcp?: string[]
  }
  camera?: { purpose: string }
  notify?: { purpose: string; daily?: number }
  runs?: Record<string, ArtifactRunDeclaration>
  /** One project folder the artifact may read, never write. */
  folder?: { path: string }
  /** Figures the person already sees in Ramu, read-only, each source granted on its own. */
  ramu?: { purpose: string; sources: RamuDataSource[] }
  /**
   * Data sources of installed plugins (by id, such as `grafana`) the page's code queries with the credentials saved
   * for those plugins, read-only, each granted on its own.
   */
  services?: { purpose: string; services: string[] }
  /**
   * Mail of the person's Google and Microsoft accounts, read-only: headers and snippets of a search, and one message's
   * text when the page asks for it. Each account is granted on its own.
   */
  mail?: { purpose: string }
  /** Calendar events of the person's Google and Microsoft accounts in a date range, read-only, each account granted. */
  calendar?: { purpose: string }
  /**
   * What a pinned card shows: the page's stat tiles (`.stat`) with these labels, in this order. Without it the card
   * shows the first three.
   */
  summary?: { stats: string[] }
}

/** Ramu's own figures an artifact may read: token activity by day, thread titles and states, and pull requests. */
export type RamuDataSource = 'activity' | 'threads' | 'pullRequests'

export type ArtifactCapability =
  'records' | 'ai' | 'camera' | 'notify' | 'folder' | 'ramu' | 'services' | 'mail' | 'calendar'

/** What the person allowed. A capability the artifact declares and is not granted fails with a clear error. */
export interface ArtifactGrants {
  records?: boolean
  /** False when the person said no; absent until they answer. */
  /** `mcpReads`: servers whose tools marked read-only run without asking each time; every other call still asks. */
  ai?: { model: 'fast' | 'smart'; daily: number; web?: boolean; mcp?: string[]; mcpReads?: string[] } | false
  camera?: boolean
  notify?: boolean
  folder?: boolean
  /** The Ramu data sources allowed, or false when the person said no. */
  ramu?: RamuDataSource[] | false
  /** The data sources allowed, by id, or false when the person said no. */
  services?: string[] | false
  /** The mail accounts allowed, by connector id, or false when the person said no. */
  mail?: string[] | false
  /** The calendar accounts allowed, by connector id, or false when the person said no. */
  calendar?: string[] | false
}

/** A Google or Microsoft account a page may be granted for mail or calendar: its connector id and address. */
export interface ArtifactAccount {
  id: string
  /** The sign-in's address, or the connector's name when it has none. */
  label: string
  service: string
  mail: boolean
  calendar: boolean
}

/** One stat tile of a page as a pinned card shows it. */
export interface ArtifactStat {
  label: string
  value: string
  delta?: string
  tone?: 'primary' | 'success' | 'warning' | 'danger'
}

/** What a pinned page last showed, read from its stat tiles while it ran on any device. */
export interface ArtifactSummary {
  stats: ArtifactStat[]
  at: number
}

/** How many artifacts may be pinned at once on a host: the Pinned row stays one glance wide. */
export const PINNED_LIMIT = 6

/** Shortest time between two refreshes of a page while it is open. */
export const REFRESH_MIN_MS = 60_000

/** Stat tiles a pinned card shows: the declared labels in order, else the first three. */
export function summaryStats(capabilities: ArtifactCapabilities, stats: ArtifactStat[]): ArtifactStat[] {
  const wanted = capabilities.summary?.stats
  if (!wanted?.length) return stats.slice(0, 3)
  const key = (text: string) => text.trim().toLowerCase()
  return wanted.flatMap((label) => {
    const found = stats.find((stat) => key(stat.label) === key(label))
    return found ? [found] : []
  })
}

export interface ArtifactError {
  message: string
  version: number
  at: number
  device?: string
  /** Steps before the error, as the frame reported them. */
  steps?: string[]
  state?: InteractiveState | null
}

export interface ArtifactPublication {
  target: string
  url: string
  version: number
  at: number
  /** The platform's id for the site, so Update live site deploys to the same one. */
  siteId?: string
}

/** What **Make an artifact from this thread** sends, on the desktop and the phone alike. */
export const MAKE_PAGE_PROMPT =
  'Make an artifact I can keep from what this thread found or built (results, comparisons, checklists, numbers): use the real data from this conversation, preview it with artifact_preview, and show it with artifact_show and a short title.'

/** What an artifact is: a Page is HTML (a chart, report layout, mockup, deck, dashboard or app), a Doc is Markdown. */
export const ARTIFACT_KINDS = ['page', 'doc'] as const
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number]

/**
 * A stored or received kind as one of the two. Ramu 1 had eight: its diagrams were Mermaid and read as a Doc, and its
 * app, slides, dashboard, design, motion and card kinds were drawn as HTML and open as a Page.
 */
export function artifactKind(value: unknown): ArtifactKind {
  return value === 'doc' || value === 'diagram' ? 'doc' : 'page'
}

/** Where a Doc version keeps its Markdown. */
export const DOC_SOURCE_FILE = 'document.md'

/** The Markdown a person edits in place for a Doc; null for a Page, whose code changes only by asking. */
export function editableSource(document: {
  reference: { kind?: ArtifactKind }
  files?: { path: string; content: string }[]
}): string | null {
  if (document.reference.kind !== 'doc') return null
  return document.files?.find((file) => file.path === DOC_SOURCE_FILE)?.content ?? null
}

export interface ArtifactInfo {
  id: string
  kind: ArtifactKind
  title: string
  /** One emoji. */
  icon: string
  /** When a picture was set as its app icon, replacing the emoji where it is installed as an app; absent otherwise. */
  appIcon?: number
  projectId: string | null
  pinned: boolean
  version: number
  /** What it showed when it last ran, kept while it is pinned. */
  summary?: ArtifactSummary
  createdAt: number
  changedAt: number
  /** The thread that published the current version. */
  sessionId: string
  capabilities: ArtifactCapabilities
  grants: ArtifactGrants
  /** Capabilities the current version declares that the person has not answered yet. */
  pendingGrants: ArtifactCapability[]
  lastError?: ArtifactError
  /** The project this artifact grew into, through Make it a project. */
  grewInto?: { projectId: string; taskId?: string }
  published?: ArtifactPublication
  /** Artifact this one was duplicated from. */
  duplicatedFrom?: string
}

export interface ArtifactVersion {
  reference: InteractiveReference
  /** Phone screenshot from its checks. */
  preview: string | null
  /** Desktop screenshot from the same checks, when it was kept. */
  wide?: string | null
}

export interface ArtifactRecord {
  id: string
  collection: string
  data: Record<string, JsonValue>
  createdAt: number
  updatedAt: number
}

export interface ArtifactRecordQuery {
  where?: { field: string; op: '>' | '>=' | '<' | '<=' | '=' | '!=' | 'contains'; value: JsonValue }[]
  sort?: { field: string; direction?: 'asc' | 'desc' }
  limit?: number
  /** Records created or dated in this range, by `field` (createdAt when absent). */
  range?: { field?: string; from?: string | number; to?: string | number }
}

export interface ArtifactRunStep {
  at: number
  text: string
}

export interface ArtifactRun {
  id: string
  artifactId: string
  name: string | null
  task: string
  status: 'running' | 'done' | 'failed' | 'stopped' | 'undone'
  steps: ArtifactRunStep[]
  answer?: JsonValue
  error?: string
  /** Record changes it made, so Undo run puts them back together. */
  changes: number
  startedAt: number
  finishedAt?: number
  source: 'artifact' | 'agent' | 'question'
  /** An artifact function the open artifact should run now, answered with artifacts.runReply. */
  call?: { id: string; name: string; input: Record<string, JsonValue> }
  /** Something only the person may allow, asked in the artifact's toolbar and answered with artifacts.runConfirm. */
  confirm?: { id: string; text: string }
}

export interface ArtifactUsage {
  day: string
  ai: number
  notify: number
}

export interface ArtifactShare {
  token: string
  artifactId: string
  canAdd: boolean
  /** The person this link lets edit the artifact's text, by name; absent for a link that only views or adds records. */
  editor?: string
  createdAt: number
  expiresAt: number
}

export const ARTIFACT_LIMITS = {
  records: 10_000,
  bytes: 20_000_000,
  file: 2_000_000,
  state: 32_768,
  aiDaily: 500,
  notifyDaily: 5,
  runSteps: 12,
  runWrites: 200,
} as const

/** The capability names a declaration uses, in the order the grant sheet lists them. */
export function declaredCapabilities(capabilities: ArtifactCapabilities): ArtifactCapability[] {
  const list: ArtifactCapability[] = []
  if (capabilities.records && Object.keys(capabilities.records).length) list.push('records')
  if (capabilities.ai) list.push('ai')
  if (capabilities.camera) list.push('camera')
  if (capabilities.notify) list.push('notify')
  if (capabilities.folder) list.push('folder')
  if (capabilities.ramu?.sources.length) list.push('ramu')
  if (capabilities.services?.services.length) list.push('services')
  if (capabilities.mail) list.push('mail')
  if (capabilities.calendar) list.push('calendar')
  return list
}

/** Declared capabilities the grants do not answer yet: shown in the grant sheet the next time the artifact opens. */
export function pendingGrants(capabilities: ArtifactCapabilities, grants: ArtifactGrants): ArtifactCapability[] {
  return declaredCapabilities(capabilities).filter((name) => grants[name] === undefined)
}

/** Checks a record against its collection's fields; returns the first problem, or null. */
export function recordProblem(collection: ArtifactCollection, data: Record<string, unknown>): string | null {
  for (const [name, declared] of Object.entries(collection.fields)) {
    const optional = declared.endsWith('?')
    const type = declared.replace('?', '') as ArtifactFieldType
    const value = data[name]
    if (value === undefined || value === null) {
      if (!optional) return `${name} is required`
      continue
    }
    if (type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) return `${name} must be a number`
    if (type === 'boolean' && typeof value !== 'boolean') return `${name} must be true or false`
    if ((type === 'string' || type === 'file') && typeof value !== 'string') return `${name} must be text`
    if (type === 'date' && (typeof value !== 'string' || Number.isNaN(Date.parse(value))))
      return `${name} must be a date such as 2026-11-06`
  }
  for (const name of Object.keys(data))
    if (!(name in collection.fields)) return `${name} is not a field of this collection`
  return null
}

/** Records that do not fit a new version's schema after its migration, by first problem. */
export function migrateRecord(
  collection: ArtifactCollection,
  data: Record<string, JsonValue>,
): { data: Record<string, JsonValue>; problem: string | null } {
  const next: Record<string, JsonValue> = {}
  for (const name of Object.keys(collection.fields)) {
    const rule = collection.migrate?.[name]
    const value = data[name] ?? (rule?.from !== undefined ? data[rule.from] : undefined) ?? rule?.default
    if (value !== undefined) next[name] = value
  }
  return { data: next, problem: recordProblem(collection, next) }
}

/** The artifact's shared state and the revision a write must name, so two devices never overwrite each other blindly. */
export interface ArtifactState {
  state: InteractiveState | null
  revision: number
}

/** An artifact opened to people without Ramu: its own tunnel's state and address. */
export interface PublicArtifactStatus {
  state: 'off' | 'starting' | 'running' | 'missing' | 'failed'
  url: string | null
  error: string | null
  since: number | null
}

/** Where an artifact link points: a host, an artifact on it, and the token of a share link. */
export interface ArtifactLink {
  computerId: string
  artifactId: string
  share?: string
}

/** A `ramu://artifact/<host>/<id>` link (with `?share=` for a share link), as Share and Add to Home Screen copy. */
export function artifactLink(link: ArtifactLink): string {
  return `ramu://artifact/${encodeURIComponent(link.computerId)}/${encodeURIComponent(link.artifactId)}${link.share ? `?share=${encodeURIComponent(link.share)}` : ''}`
}

/** An artifact installed as an app on a desktop: what its launcher shows, kept so a rename or new icon refreshes it. */
export interface InstalledArtifactApp {
  hostId: string
  artifactId: string
  title: string
  /** One emoji. */
  icon: string
  /** The artifact's `appIcon` the launcher was drawn from, so a new picture redraws it. */
  appIcon?: number
}

/** Reads a `ramu://artifact/<host>/<id>` link, with the share token when it has one. */
export function parseArtifactLink(url: string): ArtifactLink | null {
  const match = /^ramu:\/\/artifact\/([^/?#]{1,120})\/([\w-]{1,80})(?:\?share=([\w-]{8,80}))?$/.exec(url.trim())
  if (!match) return null
  try {
    return {
      computerId: decodeURIComponent(match[1]!),
      artifactId: match[2]!,
      ...(match[3] ? { share: match[3] } : {}),
    }
  } catch {
    // A malformed percent escape is not a link.
    return null
  }
}
