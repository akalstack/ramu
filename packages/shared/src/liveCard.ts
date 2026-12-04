// A project's Live card in words and states, shared by the desktop, the phone and channels so each draws the same facts
// from the same host data. Pure: the clients pass their own translation and date formatting.
import { CHECK_STATE, uptimeCheckText } from '@ramu/shared/deployText'
import type { Translate } from './forgeStatus'
import type { LiveCard } from './types/deploy'

/** How the live app is doing, as far as the host can tell. */
export type LiveHealth = 'down' | 'up' | 'unknown' | 'waiting' | 'unwatched' | 'none'

/** English labels for each state; pass through `t()`. */
export const LIVE_HEALTH_LABEL: Record<LiveHealth, string> = {
  down: 'Down',
  up: 'Up',
  unknown: 'Unknown',
  waiting: 'Not checked yet',
  unwatched: 'Not watched',
  none: 'No live address',
}

export function liveHealth(card: LiveCard): LiveHealth {
  const { uptime } = card
  if (!uptime.address) return 'none'
  if (!uptime.enabled) return 'unwatched'
  if (uptime.incident || uptime.downSince !== null) return 'down'
  if (!uptime.last) return 'waiting'
  return uptime.last.result
}

/** Whether Work lists the project: it has a live address, a deploy Ramu let out, an app on this computer or a routine. */
export function hasLive(card: LiveCard): boolean {
  return (
    card.uptime.address !== null ||
    card.uptime.deployedAt !== null ||
    card.uptime.incident !== null ||
    (card.local !== null && card.local.state !== 'off') ||
    card.dailyCheck !== null
  )
}

/** Down first, then by name, so what needs the person leads. */
export function sortLiveCards<T extends LiveCard>(cards: readonly T[]): T[] {
  return [...cards].sort(
    (a, b) =>
      Number(liveHealth(b) === 'down') - Number(liveHealth(a) === 'down') || a.projectName.localeCompare(b.projectName),
  )
}

/** One line per check on the latest deploy, with its link. */
export function deployLines(
  card: LiveCard,
  t: Translate,
): { key: string; text: string; url: string | null; failed: boolean }[] {
  return card.deploys.flatMap((repository) =>
    repository.checks.map((check) => ({
      key: `${repository.repoId}:${check.name}`,
      text: `${check.name} · ${t(CHECK_STATE[check.state])}`,
      url: check.url,
      failed: check.state === 'failure',
    })),
  )
}

/** The card's facts as lines, in the order every surface shows them. */
export function liveCardLines(card: LiveCard, t: Translate, time: (at: number) => string): string[] {
  const { uptime, local } = card
  return [
    ...(uptime.address ? [] : [t('No live address yet.')]),
    ...(uptime.enabled && uptime.last ? [uptimeCheckText(t, time, uptime.last)] : []),
    ...(uptime.enabled && uptime.downSince !== null ? [t('Failing since {0}', { 0: time(uptime.downSince) })] : []),
    ...(uptime.incident && card.incidentTitle ? [t('Ramu is looking into it in {0}.', { 0: card.incidentTitle })] : []),
    ...(uptime.enabled && uptime.gap
      ? [
          t('Unknown from {0} to {1}: this computer was asleep or Ramu was not running.', {
            0: time(uptime.gap.from),
            1: time(uptime.gap.to),
          }),
        ]
      : []),
    ...(uptime.deployedAt !== null ? [t('Last production deploy {0}', { 0: time(uptime.deployedAt) })] : []),
    ...(local && local.state === 'running'
      ? [t('Running on this computer at {0}', { 0: local.url ?? local.lasting ?? '' })]
      : local?.state === 'building'
        ? [t('Starting on this computer…')]
        : local?.state === 'failed'
          ? [t('Could not run on this computer: {0}', { 0: local.error ?? '' })]
          : []),
    ...(card.dailyCheck ? [t('Checked every day by a routine.')] : []),
  ]
}

/**
 * The card as plain text for a chat app: the name and state, the address, the facts and the deploy checks with their
 * links. Channels send this where they cannot draw the card.
 */
export function liveCardText(card: LiveCard, t: Translate, time: (at: number) => string): string {
  const health = liveHealth(card)
  return [
    `${card.projectName} · ${t(LIVE_HEALTH_LABEL[health])}`,
    ...(card.uptime.address ? [card.uptime.address] : []),
    ...liveCardLines(card, t, time),
    ...deployLines(card, t).map((line) => (line.url ? `${line.text}: ${line.url}` : line.text)),
  ].join('\n')
}
