import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { translate } from '@ramu/shared/i18n'
import { liveCardText } from '@ramu/shared/liveCard'
import { routeByName, type RoutingCandidate } from '@ramu/shared/workspace/projectRouting'
import type { LiveCard } from '@ramu/shared/types/deploy'
import type { LiveCards } from './liveCards'

/** At most this many cards in one answer, so "is everything up?" stays readable. */
const MAX_CARDS = 6

const english = (key: string, values?: Record<string, string>) => translate('en', key, values)
const iso = (at: number) => `${new Date(at).toISOString().replace('T', ' ').slice(0, 16)} UTC`

/**
 * `live_status` answers "is the shop up?" from host state: the project's Live card, drawn in the conversation by the
 * app, and its facts for the agent to answer from in a line. The agent never writes the card's facts itself.
 */
export function registerLiveTools(
  server: McpServer,
  cards: Pick<LiveCards, 'card' | 'cards'>,
  projects: {
    list(): RoutingCandidate[]
    /** The conversation's own project, or null for a thread with none, such as Ramu's chat. */
    current(): string | null
  },
  shown: (card: LiveCard) => void,
) {
  server.registerTool(
    'live_status',
    {
      description:
        "Shows a project's Live card here, read from what the host knows with no guessing: whether its live address answers (and any open incident thread), the latest deploy's checks with their links, when Ramu last let a production deploy go out, the app run on this computer and its daily check. Use it when the person asks whether an app is up, down or deployed, such as \"is the shop up?\". project takes a name or id; without it, this thread's project, or in a thread with none every project that has a live app. The person sees the card; answer in one line from its facts and do not repeat them.",
      inputSchema: { project: z.string().min(1).max(200).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ project }) => {
      try {
        const listed = projects.list()
        const named = project?.trim()
        let found: LiveCard[]
        if (named) {
          const exact = listed.find((entry) => entry.id === named || entry.name.toLowerCase() === named.toLowerCase())
          const routed = exact ? null : routeByName(named, listed)
          const projectId = exact?.id ?? (routed?.kind === 'resolved' ? routed.projectId : null)
          if (!projectId)
            throw new Error(
              `No single project matches "${named}". Projects on this host: ${listed.map((entry) => entry.name).join(', ') || 'none'}.`,
            )
          found = [await cards.card(projectId)]
        } else {
          const current = projects.current()
          found = current ? [await cards.card(current)] : (await cards.cards()).slice(0, MAX_CARDS)
        }
        for (const card of found) shown(card)
        const text = found.length
          ? found.map((card) => liveCardText(card, english, iso)).join('\n\n')
          : 'No project on this host has a live address, a production deploy or an app running on this computer yet.'
        return { content: [{ type: 'text' as const, text }] }
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: error instanceof Error ? error.message : String(error) }],
        }
      }
    },
  )
}
