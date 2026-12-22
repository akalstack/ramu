// Opening a plugin's permission screen without waiting for it. The host has to fetch and check a plugin before it can
// say what the plugin may do, so the screen opens on what the list already knows and the permissions fill in. Both apps
// read a review ahead for the plugin under the pointer and keep one already read, so reopening it asks nothing again.
import { installedParts } from './browseCatalog'
import type { ClaudeCodeInstalledPlugin, ClaudeCodeOffer } from './claudeCodePlugins'
import { shownOrigin, type PluginOrigin } from './pluginOrigin'
import type { InstalledPlugin, PluginListing, PluginReview, PluginTrust } from './plugins'

/** A permission screen someone asked for: the call that reads it, and what is known before it answers. */
export interface ReviewAsk {
  /** Names exactly what is reviewed: another commit, version or installed state is another key. */
  key: string
  kind: 'install' | 'update' | 'share' | 'claude-install'
  method: 'plugins.review' | 'plugins.reviewUpdate' | 'claudePlugins.review' | 'claudePlugins.reviewOffer'
  /** The plugin's name or id, as the method takes it. */
  target: string
  /** Set when installing or editing a Claude Code plugin. */
  claudeCodeId?: string
  /** Commands previewed before anything runs for a Claude Code plugin. */
  commands?: string[]
  name: string
  description: string
  /** Null when only the name is known, as from a link to a plugin the index does not list. */
  trust: PluginTrust | null
  /** Where a Claude Code plugin comes from, which its label shows in place of `trust`. */
  origin: PluginOrigin | null
  version: string | null
  /** Shown for a plugin that states no version. */
  commit: string | null
  author: string | null
  /** The installed version an update replaces. */
  fromVersion: string | null
  fromCommit: string | null
  /** What it says it adds, each with the English copy key for its kind. */
  adds: { kind: string; name: string }[]
}

/** What a listed plugin's index entry says it adds, before anything is fetched. */
export const listedParts = ({ adds }: Pick<PluginListing, 'adds'>): ReviewAsk['adds'] => [
  ...(adds.connectors ?? []).map((name) => ({ kind: 'Connector', name })),
  ...(adds.skills ? [{ kind: 'Skills', name: String(adds.skills) }] : []),
  ...(adds.mcpServers ?? []).map((name) => ({ kind: 'MCP server', name })),
  ...(adds.cli ? [{ kind: 'Command-line tool', name: adds.cli }] : []),
  ...(adds.routines ?? []).map((name) => ({ kind: 'Routine template', name })),
]

/** Installing `name` from Ramu's index. */
export const installAsk = (name: string, listing?: PluginListing): ReviewAsk => ({
  key: `install:${name}@${listing?.commit ?? ''}:${listing?.version ?? ''}`,
  kind: 'install',
  method: 'plugins.review',
  target: name,
  name,
  description: listing?.description ?? '',
  trust: listing?.trust ?? null,
  origin: null,
  version: listing?.version ?? null,
  commit: listing?.commit ?? null,
  author: listing?.author ?? null,
  fromVersion: null,
  fromCommit: null,
  adds: listing ? listedParts(listing) : [],
})

/** Updating an installed plugin to the version waiting for it. */
export const updateAsk = (plugin: InstalledPlugin): ReviewAsk => ({
  key: `update:${plugin.id}:${plugin.source.commit ?? plugin.version}:${plugin.update?.commit ?? ''}`,
  kind: 'update',
  method: 'plugins.reviewUpdate',
  target: plugin.id,
  name: plugin.name,
  description: plugin.description,
  trust: plugin.trust,
  origin: shownOrigin(plugin.origin, plugin.claudeCodeId),
  version: plugin.update?.version ?? null,
  commit: null,
  author: plugin.author,
  fromVersion: plugin.version,
  fromCommit: plugin.source.commit,
  adds: installedParts(plugin),
})

/** Using a plugin Claude Code has on the other providers, or its new version there. */
export const shareAsk = (plugin: ClaudeCodeInstalledPlugin): ReviewAsk => ({
  key: `share:${plugin.id}@${plugin.version}:${plugin.mirror ? `${plugin.mirror.id}:${plugin.mirror.stale}` : ''}`,
  kind: 'share',
  method: 'claudePlugins.review',
  target: plugin.id,
  claudeCodeId: plugin.id,
  name: plugin.name,
  description: plugin.description ?? '',
  trust: 'community',
  origin: shownOrigin(plugin.origin, plugin.id),
  version: plugin.version || null,
  commit: plugin.commit ?? null,
  author: null,
  fromVersion: null,
  fromCommit: null,
  adds: [
    ...[...plugin.parts.skills, ...plugin.parts.commands, ...plugin.parts.agents].map((name) => ({
      kind: 'Skill',
      name,
    })),
    ...plugin.parts.mcp.map((name) => ({ kind: 'MCP server', name })),
  ],
})

/** Installing a plugin offered by a Claude Code marketplace, using the same dialog as Ramu's plugins. */
export const claudeOfferAsk = (offer: ClaudeCodeOffer & { marketplace: string; origin?: PluginOrigin }): ReviewAsk => ({
  key: `claude-install:${offer.id}`,
  kind: 'claude-install',
  method: 'claudePlugins.reviewOffer',
  target: offer.id,
  claudeCodeId: offer.id,
  commands: [offer.command],
  name: offer.name,
  description: offer.description,
  trust: 'community',
  origin: shownOrigin(offer.origin, offer.id),
  version: null,
  commit: null,
  author: offer.marketplace,
  fromVersion: null,
  fromCommit: null,
  adds: [],
})

/** The host drops a review after 30 minutes; one kept here is read again well before that. */
const KEEP_MS = 20 * 60_000
/** Reading ahead stages a copy on the host for each, so only the last few are kept. */
const KEEP_COUNT = 12

interface Kept {
  at: number
  reading: Promise<PluginReview>
  review: PluginReview | null
}

/** The reviews one Browse page has read or is reading, by `ReviewAsk.key`. A failed read is not kept. */
export class PluginReviews {
  private readonly kept = new Map<string, Kept>()

  constructor(
    private readonly host: {
      read: (ask: ReviewAsk) => Promise<PluginReview>
      /** Lets the host delete what it staged for a review nobody will confirm. */
      drop: (reviewId: string) => void
    },
  ) {}

  /** The review for `ask`: the one kept, the read already on its way, or a new read. */
  read(ask: ReviewAsk): Promise<PluginReview> {
    const known = this.fresh(ask.key)
    if (known) {
      // Moved to the end, so what was opened last is let go last.
      this.kept.delete(ask.key)
      this.kept.set(ask.key, known)
      return known.reading
    }
    const entry: Kept = { at: Date.now(), reading: this.host.read(ask), review: null }
    this.kept.set(ask.key, entry)
    entry.reading.then(
      (review) => {
        entry.review = review
        if (this.kept.get(ask.key) !== entry) this.host.drop(review.id)
      },
      () => {
        if (this.kept.get(ask.key) === entry) this.kept.delete(ask.key)
      },
    )
    for (const key of [...this.kept.keys()].slice(0, -KEEP_COUNT)) this.release(key)
    return entry.reading
  }

  /** Reads `ask` before anyone opens it. A failure is said when they do. */
  ahead(ask: ReviewAsk) {
    this.read(ask).catch(() => {})
  }

  /** The review for `ask` when it is already here. */
  peek(ask: ReviewAsk): PluginReview | null {
    return this.fresh(ask.key)?.review ?? null
  }

  /** Forgets a review the host used up: confirming takes it whether or not the install then works. */
  used(ask: ReviewAsk) {
    this.kept.delete(ask.key)
  }

  /** Lets every review go, when the page closes. */
  clear() {
    for (const key of [...this.kept.keys()]) this.release(key)
  }

  private fresh(key: string): Kept | null {
    const entry = this.kept.get(key)
    if (!entry) return null
    if (Date.now() - entry.at < KEEP_MS) return entry
    this.release(key)
    return null
  }

  private release(key: string) {
    const entry = this.kept.get(key)
    this.kept.delete(key)
    if (entry?.review) this.host.drop(entry.review.id)
  }
}
