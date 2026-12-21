// What an agent can do with plugins: search Ramu's index when a task needs a service Ramu does not know, and ask the
// person to install one. Installing shows the same permission screen as Customize → Browse, as a card the agent cannot
// answer; a community plugin asks a second time. A key is never pasted through the agent.
import { codeFence } from '@ramu/shared/review/lineDiff'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { pluginLabel, versionText } from '@ramu/shared/pluginOrigin'
import { PERMISSION_LABEL, PLUGIN_NAME, shownKinds, type PluginReview } from '@ramu/shared/plugins'
import type { PluginService } from './service'

/** The permission screen in plain words, as the approval card shows it. */
export function reviewText(review: PluginReview): string {
  const label = pluginLabel(review.trust, review.origin)
  const words = (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''))
  const version = versionText(words, review.version)
  const { location, commit, signedBy } = review.source
  const lines = [
    `Install the ${review.name} plugin${review.author ? ` by ${review.author}` : ''}? ${words(label.title, label.values)}: ${words(label.help, label.values)}`,
    review.description,
    `${version ? `${version} from` : 'From'} ${location}${commit ? ` at ${commit.slice(0, 12)}` : ''}. ${signedBy ? `Signed by ${signedBy}.` : 'Unsigned.'}`,
  ]
  for (const kind of shownKinds(review.permissions))
    lines.push(`${PERMISSION_LABEL[kind]}: ${review.permissions[kind].join(', ')}.`)
  if (review.scripts.length) {
    lines.push('Scripts its skills bring (Ramu never runs them):')
    for (const script of review.scripts)
      lines.push(
        `**${script.skill}/${script.path}**\n\n${script.text === null ? 'Too long or binary to show here.' : codeFence(script.text)}`,
      )
  }
  if (review.unused.length) lines.push(`Not used in Ramu: ${review.unused.join(', ')}.`)
  return lines.filter(Boolean).join('\n')
}

export function registerPluginTools(
  server: McpServer,
  plugins: Pick<PluginService, 'search' | 'review' | 'confirm' | 'cancel' | 'list'>,
  /** Asks the person through the thread's approval card. Resolves false when refused. */
  requestApproval: (detail: string, signal?: AbortSignal) => Promise<boolean>,
) {
  const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] })
  server.registerTool(
    'plugin_search',
    {
      description:
        'Search Ramu’s plugin index for a service this task needs that Ramu does not know (a hosting platform, an error tracker, a game engine). Returns each plugin with its trust level (Ramu official, Verified or Community), what it adds and whether it is installed. When one would help but the person has not asked for it, call tool_suggest with kind "plugin"; call plugin_install only when they asked for the tool.',
      inputSchema: { query: z.string().trim().min(1).max(200) },
    },
    async ({ query }: { query: string }) => {
      const listings = await plugins.search(query)
      return result({
        plugins: listings.slice(0, 20).map((listing) => ({
          name: listing.name,
          description: listing.description,
          trust: listing.trust,
          category: listing.category,
          adds: listing.adds,
          installed: listing.installed,
          ...(listing.refusal ? { cannotInstall: listing.refusal } : {}),
        })),
      })
    },
  )
  server.registerTool(
    'plugin_install',
    {
      description:
        'Ask the person to install a plugin found with plugin_search, when they asked for it (otherwise use tool_suggest). They see its permission screen (connectors, network domains, commands it runs without asking, secrets it stores, MCP servers it starts) and decide; you cannot approve it, and a refusal is final for this request. A community plugin asks them a second time. Keys are added by the person on the plugin’s connector in Customize → Connectors, never through you. Its tools reach threads started after it is installed.',
      inputSchema: { name: z.string().regex(PLUGIN_NAME) },
    },
    async ({ name }: { name: string }, extra) => {
      if (plugins.list().some((plugin) => plugin.name === name))
        return result({ installed: true, next: 'It is already installed. Its tools reach new threads.' })
      const review = await plugins.review(name)
      const declined = () => {
        void plugins.cancel(review.id)
        return new Error('The person declined installing this plugin. Do not retry it without a new request.')
      }
      if (!(await requestApproval(reviewText(review), extra.signal))) throw declined()
      if (
        review.extraConfirm &&
        !(await requestApproval(
          `${review.name} is a Community plugin: it is listed but nobody reviewed it. Install it anyway?`,
          extra.signal,
        ))
      )
        throw declined()
      const installed = await plugins.confirm(review.id, { community: review.extraConfirm })
      const keys = installed.parts.connectors.map((connector) => connector.label)
      return result({
        installed: true,
        name: installed.name,
        next: keys.length
          ? `Ask the person to add their key on ${keys.join(', ')} in Customize → Connectors. New threads get its tools.`
          : 'New threads get its tools.',
      })
    },
  )
}
