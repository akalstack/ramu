import { errorMessage } from '../agent/util'
import { systemErrorCode } from '@ramu/shared/systemErrors'

/** System codes of a connection that dropped or could not be made: the network, DNS or the provider's edge. */
const CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ENETUNREACH',
  'ENETDOWN',
  'EHOSTUNREACH',
  'EHOSTDOWN',
  'EPIPE',
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT',
])

/** Wording providers and their SDKs use for the same, and for their service being briefly unavailable. */
const WORDING =
  /\b(?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|socket hang up|fetch failed|network (?:error|is unreachable|connection lost)|connection (?:error|reset|refused|closed|lost|timed out)|request timed out|getaddrinfo|overloaded_error|server is overloaded|(?:API Error|status|HTTP)[:\s]+(?:502|503|504|529)|bad gateway|service unavailable|gateway time-?out)\b/i

/** Never a dropped connection, whatever else the text says: these need the person or a different request. */
const NOT_CONNECTION =
  /unauthori[sz]ed|invalid api key|authentication|not logged in|permission denied|forbidden|prompt is too long|context.?length|invalid_request/i

/**
 * Whether a provider's failure is the connection rather than the work: after the Mac wakes, on a network drop, or while
 * the provider's service is briefly down. Such a turn waits and is tried again by itself instead of failing its thread.
 */
export function isConnectionError(error: unknown): boolean {
  const code = systemErrorCode(error)
  if (code && CODES.has(code)) return true
  const text = errorMessage(error)
  return !NOT_CONNECTION.test(text) && WORDING.test(text)
}
