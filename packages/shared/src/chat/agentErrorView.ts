import { ASKER_PROVIDER_REFUSED } from '@ramu/shared/providers/askers'

export interface AgentErrorView {
  /** Says what went wrong in Ramu's words; the provider's own message stays underneath. */
  title: string
  /** The next step that fixes it, when there is one. */
  action?: 'model' | 'providers' | 'retry' | 'continue' | 'switch-back'
}

const KINDS: [RegExp, AgentErrorView][] = [
  [
    new RegExp(`^${ASKER_PROVIDER_REFUSED.slice(0, 60)}`),
    { title: 'This thread runs on Claude Code', action: 'switch-back' },
  ],
  // A folder on a drive that is unplugged is not gone: once the drive is back, the same message goes on.
  [/^The drive with this folder is not connected\b/, { title: 'The drive is not connected', action: 'retry' }],
  // Nothing can run in a folder that is not there. Trying again makes it again, once what the message names is put right.
  [/^The folder this thread works in is gone\b/, { title: 'The folder is gone', action: 'continue' }],
  // Every login of the provider is off (or none is on): another model cannot fix it, turning a login on can.
  [
    /\b(login|account|provider) .{0,60}is turned off in Settings|\bNo enabled .{1,40} login is available\b/i,
    { title: 'A login is turned off', action: 'providers' },
  ],
  // No model change can carry this conversation: a new thread from its summary can go on with any model.
  [
    /^The model change could not be applied\b[\s\S]*\btoo large to carry\b/,
    { title: 'Model not changed', action: 'continue' },
  ],
  // The message waits in the queue, where it can be edited; a larger model takes it as it is.
  [/^This message is too large to send\b/, { title: 'Message too large', action: 'model' }],
  // Ramu's own words when a model, effort or login change was refused: the thread keeps running as it was.
  [/^The model change could not be applied\b/, { title: 'Model not changed', action: 'model' }],
  // The subscription itself is refused, as when a payment is past due: another login, or an API key, gets the thread going.
  [
    /\bpayment is past due\b|\b(subscription|plan) (has )?(expired|lapsed|ended)\b|\bcan't use your \w+ subscription\b/i,
    { title: 'Subscription needs attention', action: 'providers' },
  ],
  // Grok Build's own message always says "free users", also to people who pay, so the title does not claim they have no
  // paid plan. A used-up allowance also suggests an upgrade, but is a limit, below.
  [
    /^(?![\s\S]*\b(?:usage|request) limit\b)[\s\S]*(?:\bplan_required\b|\bdoes not accept this login’s plan\b|\bnot available for free (users|plans?)\b|\bupgrade to (pro|a paid plan)\b)/i,
    { title: 'This plan doesn’t include this', action: 'providers' },
  ],
  [
    /\bmodel\b.*\b(not supported|unsupported|not available|unavailable|does not exist|not found|invalid)\b|\b(unknown|invalid|unsupported) model\b|\bcannot use this model\b/i,
    { title: 'This model isn’t available', action: 'model' },
  ],
  [
    /\b(not logged in|not signed in|login required|sign in|unauthori[sz]ed|authentication|invalid api key|401)\b/i,
    { title: 'Sign-in needed', action: 'providers' },
  ],
  [
    /\b(rate limit|rate-limit|too many requests|429|overloaded|quota|usage limit)\b/i,
    { title: 'The provider is limiting requests', action: 'retry' },
  ],
  [
    /\b(ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|network|fetch failed|socket hang up|timed out)\b/i,
    { title: 'Connection problem', action: 'retry' },
  ],
]

/**
 * Whether the error's own card carries the step that goes on, a new thread, so the strip above the message box would
 * only say the same again with a step that may not work.
 */
export const cardGoesOn = (message: string | undefined | null) =>
  !!message && agentErrorView(message).action === 'continue'

/** Reads a provider's error text, which has no codes across providers, into a title and a way forward. */
export function agentErrorView(message: string): AgentErrorView {
  return (
    KINDS.find(([pattern]) => pattern.test(message))?.[1] ?? {
      title: 'The agent stopped with an error',
      action: 'retry',
    }
  )
}
