// The Live card's setup on the phone: the live address and its watch, the app run on the host's computer and the
// production database, as the desktop's Live card menu sets them. No React Native in here, so it is unit tested.
import { uptimeCheckText } from '@ramu/shared/deployText'
import type { LiveCard, LocalAppStatus, UptimeStatus } from '@ramu/shared/types/deploy'
import type { Say } from './briefText'

export type LiveSetting = 'address' | 'local' | 'database'

/** English titles for each setting's sheet; pass through `say()`. */
export const LIVE_SETTING_TITLE: Record<LiveSetting, string> = {
  address: 'Live address',
  local: 'Run on this computer',
  database: 'Production database',
}

/** The settings the card's menu opens. Run on this computer only where the host can run the app. */
export const liveSettings = (card: LiveCard): LiveSetting[] => [
  'address',
  ...(card.local ? (['local'] as const) : []),
  'database',
]

/** What is wrong with a typed live address, the host's own rule: empty forgets it, otherwise an http or https address. */
export function liveAddressProblem(text: string, say: Say): string | null {
  const value = text.trim()
  if (!value) return null
  if (value.length > 2000) return say('Give an http or https address.')
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? null : say('Give an http or https address.')
  } catch {
    return say('Give an http or https address.')
  }
}

/** How the live address has been doing, newest fact first, each with its tone. Only while the watch is on. */
export function uptimeHistory(
  status: UptimeStatus,
  say: Say,
  time: (at: number) => string,
): { key: string; text: string; bad: boolean }[] {
  if (!status.enabled) return []
  return [
    {
      key: 'watch',
      text: status.url
        ? say(
            'This computer checks {0} every five minutes. Two failed checks in a row open a thread here and notify your phone.',
            { 0: status.url },
          )
        : say('Checks start once your Git host records a production deploy, or once you save the address.'),
      bad: false,
    },
    ...(status.last
      ? [{ key: 'last', text: uptimeCheckText(say, time, status.last), bad: status.last.result === 'down' }]
      : []),
    ...(status.downSince !== null
      ? [{ key: 'down', text: say('Failing since {0}', { 0: time(status.downSince) }), bad: true }]
      : []),
    ...(status.incident
      ? [
          {
            key: 'incident',
            text: say('An incident thread is open in this project since {0}.', { 0: time(status.incident.openedAt) }),
            bad: false,
          },
        ]
      : []),
    ...(status.gap
      ? [
          {
            key: 'gap',
            text: say('Unknown from {0} to {1}: this computer was asleep or Ramu was not running.', {
              0: time(status.gap.from),
              1: time(status.gap.to),
            }),
            bad: false,
          },
        ]
      : []),
  ]
}

/** The app on the host's computer in one line, or null while it is off. */
export function localAppLine(status: LocalAppStatus, say: Say): string | null {
  if (status.state === 'off') return null
  if (status.state === 'building') return say('Building the app…')
  if (status.url) return say('Live at {0}', { 0: status.url })
  return status.state === 'failed' ? say('It did not start.') : say('Starting its tunnel…')
}

/** Whether the app runs or is starting, so the sheet offers Stop rather than Publish. */
export const localAppOn = (status: LocalAppStatus | null) => !!status && status.state !== 'off'

/** The migrate command and whether an address is saved, in words; the address itself is never read back. */
export function migrationsText(plan: { command: string | null; addressSaved: boolean }, say: Say): string {
  return `${
    plan.command
      ? say('Before each production deploy, Ramu runs {0} against this database.', { 0: plan.command })
      : say('Add a migrate command to ramu.json, and Ramu runs it against this database before each production deploy.')
  } ${plan.addressSaved ? say('An address is saved on this computer.') : say('No address is saved yet.')}`
}

/**
 * Projects on the hosts Work reads that have no Live card yet, to give one a live address. The phone's project ids carry
 * their host in front; the host knows a project by the rest.
 */
export function addableProjects(
  projects: readonly { id: string; computerId: string; name: string }[],
  listed: readonly { host: string; card: { projectId: string } }[],
  hosts: readonly string[],
): { host: string; projectId: string; name: string }[] {
  const shown = new Set(listed.map((entry) => `${entry.host}:${entry.card.projectId}`))
  return projects
    .filter((project) => hosts.includes(project.computerId) && !shown.has(project.id))
    .map((project) => ({
      host: project.computerId,
      projectId: project.id.slice(project.computerId.length + 1),
      name: project.name,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
