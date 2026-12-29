import { parsePushHookMessage } from '@ramu/shared/pushHook'
import { parseRestarted } from '@ramu/shared/servers'
import { plainSystemError, systemErrorKind } from '@ramu/shared/systemErrors'
import { t } from '../i18n'

/** The message of a failed call, without Electron's "Error invoking remote method" wrapper or an "Error: " prefix. */
export function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  const text = msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '').replace(/^Error: /, '')
  // The call left and no answer came back, so nobody knows whether the host ran it. Saying only that the connection
  // was lost invites a second try of something already done.
  if (UNKNOWN_OUTCOME.test(text))
    return t(
      'The connection dropped before the host answered. It may have done this already, so check before trying again.',
    )
  if (OLDER_SERVICE.test(text)) return t(OLDER_RAMU)
  const hook = parsePushHookMessage(text)
  if (hook) return `${t(hook.text, hook.values)}${hook.detail}`
  const restarted = parseRestarted(text)
  if (restarted) return t(restarted.text, restarted.values)
  // A raw system error (ENOENT, EACCES…) reads as plain words naming only the file. One with no plain words keeps its
  // own, which say more than a vague sentence where there is no Details to open.
  const plain = plainSystemError(e)
  return plain && systemErrorKind(e) !== 'unknown' ? t(plain.text, plain.values) : text
}

/** Whether the person stopped the work themselves, such as declining a confirmation: their choice, not a failure to report. */
export function isCancelled(e: unknown): boolean {
  return (e as { name?: unknown } | null)?.name === 'AbortError'
}

/** What a host answers for a method its Ramu does not have yet: it runs an older release than this app. */
const OLDER_SERVICE = /\bUnknown method [\w.]+/

/** What the person reads instead of "Unknown method …", which says nothing they can act on. */
export const OLDER_RAMU = 'This host runs an older Ramu that can’t do this yet. Update it, or restart its service.'

/** Whether a call failed because the host runs an older Ramu than this app, so the view can offer to bring it up to date. */
export function isOlderServiceError(e: unknown): boolean {
  const message = e instanceof Error ? e.message : typeof e === 'string' ? e : ''
  return OLDER_SERVICE.test(message)
}

const UNKNOWN_OUTCOME = /^(Connection lost before the host answered|Background service request timed out)$/

/**
 * Whether a call failed because the host could not be reached (lost, timed out, never sent), rather than because the
 * host answered with a refusal. Views show such a host as offline and read again when it reconnects.
 */
export function isOfflineError(e: unknown): boolean {
  const reason = e as { message?: unknown; ambiguous?: unknown; notSent?: unknown } | null
  const message = typeof reason?.message === 'string' ? reason.message : typeof e === 'string' ? e : ''
  return (
    reason?.ambiguous === true ||
    reason?.notSent === true ||
    /did not answer in time|socket is not connected|connection (was )?(lost|closed)|ECONNRESET|ECONNREFUSED|not reachable|timed out/i.test(
      message,
    )
  )
}

/** The method a failed host call was for. The bridge hands errors over without a stack, so nothing else names it. */
const hostCalls = new WeakMap<Error, string>()

/** Notes which method failed, never its arguments: they can hold private text. */
export function noteHostCall(error: unknown, method: string) {
  if (error instanceof Error && !hostCalls.has(error)) hostCalls.set(error, method)
}

export const hostCallOf = (error: unknown): string | undefined =>
  error instanceof Error ? hostCalls.get(error) : undefined
