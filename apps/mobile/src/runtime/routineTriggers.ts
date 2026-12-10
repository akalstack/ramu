// A routine's trigger setup and where it runs, on the phone as on the desktop's routine card: the webhook's address,
// secret and GitHub hook, and moving it to a linked host and back. No React Native in here, so it is unit tested.
import type { Routine, RoutineFailoverStatus } from '@ramu/shared/types'
import type { Say } from './briefText'

/** The secret a sender signs with: the host's own bounds. */
export const WEBHOOK_SECRET = { min: 8, max: 500 } as const

/** What a webhook routine's setup shows, from its rule; null for a routine no webhook starts. */
export function webhookSetup(routine: Routine): {
  /** The routine checks a signature, so its secret is shown to copy into the sender. */
  signed: boolean
  /** The sender chooses the secret (Sentry gives you one), so the phone takes it in. */
  senderSecret: boolean
  /** Ramu can create the webhook on one of the project's GitHub repositories. */
  github: boolean
} | null {
  const rule = routine.rule
  if (rule.kind !== 'webhook') return null
  return {
    signed: rule.signature !== null,
    senderSecret: rule.source === 'sentry',
    github: rule.source === 'github',
  }
}

/** What is wrong with a typed secret, or null when the host takes it. */
export function webhookSecretProblem(text: string, say: Say): string | null {
  const value = text.trim()
  if (value.length < WEBHOOK_SECRET.min) return say('Use at least {0} characters.', { 0: WEBHOOK_SECRET.min })
  if (value.length > WEBHOOK_SECRET.max) return say('Use at most {0} characters.', { 0: WEBHOOK_SECRET.max })
  return null
}

/** Masks a secret until the person asks to see it; its length stays hidden too. */
export const maskedSecret = (secret: string | null, shown: boolean, say: Say) =>
  secret ? (shown ? secret : '•'.repeat(24)) : say('Not set')

/**
 * The linked hosts a routine can move to. A webhook routine stays: its senders know this host's address. Empty when
 * the host has no links or could not say.
 */
export function moveTargets(routine: Routine, failover: RoutineFailoverStatus | null): RoutineFailoverStatus['links'] {
  if (!failover || routine.rule.kind === 'webhook') return []
  return failover.links
}

/** The notice of a routine taken over here while its own host was offline, or null. */
export function movedNotice(routine: Routine, failover: RoutineFailoverStatus | null, say: Say): string | null {
  if (!routine.movedFrom) return null
  return say('{0} moved to {1} while {2} was offline.', {
    0: routine.name,
    1: failover?.hostName ?? say('this host'),
    2: routine.movedFrom.hostName,
  })
}
