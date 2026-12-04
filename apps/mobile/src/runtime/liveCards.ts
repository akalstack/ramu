// The phone's Live cards and incidents: what the host's `deploy.cards` and Needs you notices hold, arranged for the Work
// tab, Ramu's chat and Needs you. No React Native in here, so it is unit tested.
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import { liveHealth, sortLiveCards } from '@ramu/shared/liveCard'
import type { LiveCard } from '@ramu/shared/types/deploy'
import type { Say } from './briefText'

export type LiveCardEntry = { host: string; card: LiveCard }
export type LiveIncidentEntry = { host: string; notice: NeedsYouNotice; projectId: string | null }

/** Every host's cards, or one host's, a down app first. */
export function liveCardEntries(
  cards: Readonly<Record<string, readonly LiveCard[] | undefined>>,
  host: string | null,
): LiveCardEntry[] {
  const all = Object.entries(cards).flatMap(([id, list]) =>
    !host || id === host ? (list ?? []).map((card) => ({ host: id, card })) : [],
  )
  const order = sortLiveCards(all.map((entry) => entry.card))
  return order.map((card) => all.find((entry) => entry.card === card)!)
}

/** Live apps that stopped answering, from each host's notices, newest first. */
export const liveIncidentEntries = (
  notices: Readonly<Record<string, readonly NeedsYouNotice[] | undefined>>,
  host: string | null,
): LiveIncidentEntry[] =>
  Object.entries(notices)
    .flatMap(([id, list]) =>
      !host || id === host
        ? (list ?? [])
            .filter((notice) => notice.kind === 'incident')
            .map((notice) => ({ host: id, notice, projectId: notice.projectId ?? null }))
        : [],
    )
    .sort((a, b) => b.notice.at - a.notice.at)

export type LiveAction =
  | { key: 'watch'; label: string; on: boolean }
  | { key: 'auto-deploy'; label: string; on: boolean }
  | { key: 'daily'; label: string }
  | { key: 'stop-local'; label: string }

/**
 * What the card's menu offers on the phone: the switches, Check it daily while there is an address and no daily check,
 * and Stop for an app running on the host's computer. Addresses and the database are set on a computer.
 */
export function liveActions(card: LiveCard, say: Say): LiveAction[] {
  return [
    { key: 'watch', label: say('Watch the live address'), on: card.uptime.enabled },
    { key: 'auto-deploy', label: say('Deploy to production without asking again'), on: card.autoDeploy },
    ...(card.uptime.address && !card.dailyCheck ? [{ key: 'daily' as const, label: say('Check it daily') }] : []),
    ...(card.local && card.local.state !== 'off'
      ? [{ key: 'stop-local' as const, label: say('Stop running on this computer') }]
      : []),
  ]
}

/** The host call each action makes. */
export function liveActionCall(card: LiveCard, action: LiveAction['key']): [string, ...unknown[]] {
  switch (action) {
    case 'watch':
      return ['deploy.setUptime', card.projectId, !card.uptime.enabled]
    case 'auto-deploy':
      return ['ship.setOptions', card.projectId, { autoDeploy: !card.autoDeploy }]
    case 'daily':
      return ['deploy.checkDaily', card.projectId]
    case 'stop-local':
      return ['deploy.localStop', card.projectId]
  }
}

/** Whether the card leads with the incident's Open and Fix it. */
export const liveDown = (card: LiveCard) => liveHealth(card) === 'down' && card.uptime.incident !== null
