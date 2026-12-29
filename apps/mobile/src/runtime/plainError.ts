// Plain words for a raw system error on the phone. No React Native in here, so it runs under node --test.
import { parsePushHookMessage } from '@ramu/shared/pushHook'
import { parseRestarted } from '@ramu/shared/servers'
import { plainSystemError, systemErrorKind } from '@ramu/shared/systemErrors'

/**
 * A failure's words for a person: a raw system error (ENOENT, ECONNREFUSED…) as plain words naming only the file, and a
 * host's own sentence or an unfamiliar code as they are, which say more than a vague line where there is no Details.
 */
export function plainErrorText(
  message: string,
  say: (text: string, values?: Record<string, string>) => string,
): string {
  const hook = parsePushHookMessage(message)
  if (hook) return `${say(hook.text, hook.values)}${hook.detail}`
  const restarted = parseRestarted(message)
  if (restarted) return say(restarted.text, restarted.values)
  const plain = systemErrorKind(message) === 'unknown' ? null : plainSystemError(message)
  return plain ? say(plain.text, plain.values) : message
}
