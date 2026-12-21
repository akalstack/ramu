// Where a plugin comes from and what may be said about it, for the desktop, the phone and approval cards. A Claude Code
// plugin's origin is its marketplace's real source, which the host reads; neither the marketplace's name nor anything
// the plugin says about itself counts. An origin is only a label: `PluginTrust` alone decides what a plugin may do.
import { TRUST_LABEL, type InstalledPlugin, type PluginReview, type PluginTrust } from './plugins'

export type PluginOrigin =
  | { kind: 'claude-official' }
  /** Any other marketplace, by the name it was added under and where it really is. */
  | { kind: 'marketplace'; name: string; source?: string }

/** The marketplaces Anthropic's documentation calls its official ones, as GitHub `owner/repo`. */
const CLAUDE_OFFICIAL = ['anthropics/claude-plugins-official']

/** A marketplace's source, as Claude Code keeps it. */
export interface MarketplaceSource {
  source?: string
  repo?: string
  url?: string
  path?: string
  /** A branch, tag or commit other than the default one. */
  ref?: unknown
}

/** `owner/repo` of a GitHub address, in lower case; null for any other address. */
export const githubRepo = (address: string): string | null =>
  /^(?:https:\/\/|ssh:\/\/git@|git@)github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i
    .exec(address)?.[1]
    ?.toLowerCase() ?? null

/** The place a marketplace was added from, without a password or token its address may hold. */
export const marketplaceSourceText = (source: MarketplaceSource): string =>
  (source.repo ?? source.url ?? source.path ?? source.source ?? '').replace(/^(https?:\/\/)[^/@]*@/i, '$1')

/** Where plugins of a marketplace come from. Another branch of an official repository can hold anyone's proposal. */
export function marketplaceOrigin(name: string, source: MarketplaceSource): PluginOrigin {
  const repo =
    source.source === 'github'
      ? source.repo?.toLowerCase()
      : source.source === 'git' && source.url
        ? githubRepo(source.url)
        : null
  if (repo && CLAUDE_OFFICIAL.includes(repo) && source.ref === undefined && source.path === undefined)
    return { kind: 'claude-official' }
  const from = marketplaceSourceText(source)
  return { kind: 'marketplace', name, ...(from ? { source: from } : {}) }
}

/**
 * The origin to show for a Claude Code plugin. An older host names none, and a newer one may name a kind this app does
 * not know: both leave the marketplace's name, which vouches for nothing. Null for a plugin that is not Claude Code's.
 */
export function shownOrigin(
  origin: PluginOrigin | null | undefined,
  claudeCodeId?: string | null,
): PluginOrigin | null {
  if (origin?.kind === 'claude-official' || (origin?.kind === 'marketplace' && origin.name)) return origin
  const name = claudeCodeId?.slice(claudeCodeId.lastIndexOf('@') + 1)
  return name ? { kind: 'marketplace', name } : null
}

export type PluginMark = PluginTrust | 'claude' | 'marketplace' | 'unknown'

export interface PluginLabel {
  mark: PluginMark
  /** English copy keys with their values, translated where shown. */
  title: string
  help: string
  values: Record<string, string>
}

/**
 * What a plugin's badge and the line under it say: its origin for a Claude Code plugin, else its trust level. A level
 * only a newer host knows says so, never one of the known ones.
 */
export function pluginLabel(trust: PluginTrust, origin?: PluginOrigin | null): PluginLabel {
  if (origin?.kind === 'claude-official')
    return {
      mark: 'claude',
      title: 'Claude official',
      help: 'Listed in Anthropic’s official marketplace. The author named may be another company, and Ramu has not checked it itself.',
      values: {},
    }
  if (origin)
    return {
      mark: 'marketplace',
      title: 'From {marketplace}',
      help: origin.source
        ? 'From the Claude Code marketplace at {source}. Nothing vouches for it, and Ramu has not checked it.'
        : 'From a Claude Code marketplace. Nothing vouches for it, and Ramu has not checked it.',
      values: { marketplace: origin.name, source: origin.source ?? '' },
    }
  if (Object.hasOwn(TRUST_LABEL, trust)) return { mark: trust, ...TRUST_LABEL[trust], values: {} }
  return {
    mark: 'unknown',
    title: 'Trust not known',
    help: 'This app does not know the trust level the host gives it. Update Ramu, and treat it as not reviewed until then.',
    values: {},
  }
}

/** The question asked once more before a plugin nobody known vouches for is added, as English copy keys. */
export function secondQuestion(
  review: Pick<PluginReview, 'claudeCode'>,
  origin: PluginOrigin | null,
): { title: string; text: string } {
  if (!review.claudeCode)
    return {
      title: 'Install a community plugin?',
      text: 'Nobody has reviewed {name}, and Ramu has not checked what it does. Install it only if you trust {author}.',
    }
  if (origin?.kind === 'claude-official')
    return {
      title: 'Use {name} without seeing all it runs?',
      text: '{name} is listed in Anthropic’s official marketplace, but it brings scripts or server settings this screen does not show in full. What it adds runs on this host for your other providers. Use it only if you trust {author}.',
    }
  return {
    title: 'Use a plugin from {marketplace}?',
    text: 'Nothing vouches for {name}. It comes from the {marketplace} marketplace, and Ramu has not checked what it does. What it adds runs on this host for your other providers. Use it only if you trust {author}.',
  }
}

type Say = (text: string, values?: Record<string, string | number>) => string

/** What a manifest without a version is read as, also in what older hosts and saved plugins say. */
const NO_VERSION = new Set(['', '0.0.0', 'unknown'])
/** Claude Code uses the commit, with a mark for a folder in it, as the version of a plugin that states none. */
const COMMIT_VERSION = /^(?=[0-9a-f]*[a-f])[0-9a-f]{12}(?:-[0-9a-f]{8})?$|^[0-9a-f]{40}$/

/** A version as people read it: the one stated, else the commit's short id, else null. */
function versionName(version: string | null | undefined, commit?: string | null) {
  const stated = version?.trim() ?? ''
  if (COMMIT_VERSION.test(stated) || (stated.length >= 7 && commit?.startsWith(stated)))
    return { commit: stated.slice(0, 7) }
  if (!NO_VERSION.has(stated)) return { version: stated }
  return commit ? { commit: commit.slice(0, 7) } : null
}

/** “Version 1.2.0”, or “Commit 1a2b3c4” for a plugin that states no version; null when neither is known. */
export function versionText(say: Say, version: string | null | undefined, commit?: string | null): string | null {
  const name = versionName(version, commit)
  if (!name) return null
  return name.version ? say('Version {0}', { 0: name.version }) : say('Commit {0}', { 0: name.commit! })
}

/** What an update moves from and to; only the new version when the old one is not known. */
export function versionChange(
  say: Say,
  from: { version: string | null | undefined; commit?: string | null },
  to: { version: string | null | undefined; commit?: string | null },
): string | null {
  const [old, next] = [versionName(from.version, from.commit), versionName(to.version, to.commit)]
  return old && next
    ? say('{from} → {to}', { from: old.version ?? old.commit!, to: next.version ?? next.commit! })
    : versionText(say, to.version, to.commit)
}

/** That an update waits, with its version when it states one. */
export function updateReadyText(say: Say, update: NonNullable<InstalledPlugin['update']>): string {
  const name = versionName(update.version)
  return name?.version ? say('Version {0} is ready', { 0: name.version }) : say('An update is ready')
}

/** How often a skill was installed; null when the directory does not say, which it answers with 0. */
export const installsText = (say: Say, installs: number, locale?: string): string | null =>
  installs ? say('{0} installs', { 0: new Intl.NumberFormat(locale, { notation: 'compact' }).format(installs) }) : null

/** Where a plugin's skills say they came from. */
const PLUGIN_SKILL = 'ramu-plugin:'
export const pluginSkillSource = (plugin: string) => `${PLUGIN_SKILL}${plugin}`
/** The plugin that brought a skill, from the source it names; null for any other skill. */
export const skillPlugin = (source: string | null | undefined) =>
  source?.startsWith(PLUGIN_SKILL) ? source.slice(PLUGIN_SKILL.length) : null
