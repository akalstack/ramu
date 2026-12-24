/**
 * Anthropic does not let other apps collect, store or pass on Claude.ai credentials or session tokens, so Ramu keeps
 * none: sign-in goes through Claude Code's own flow. API keys, cloud credentials and gateway tokens are not these.
 */

/** Variables Claude Code reads a Claude.ai token from. */
export const CLAUDE_TOKEN_VARIABLES: readonly string[] = [
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_REFRESH_TOKEN',
  'CLAUDE_CODE_SESSIONS_OAUTH_TOKEN',
  'CLAUDE_CODE_SESSION_ACCESS_TOKEN',
  'CLAUDE_TRUSTED_DEVICE_TOKEN',
]

/** Subscription OAuth access and refresh tokens and claude.ai session keys, under any name (also inside a header). */
const CLAUDE_TOKEN = /sk-ant-(?:oat|ort|sid)\d{2}-/

export const claudeTokenValue = (value: string) => CLAUDE_TOKEN.test(value)

/** Whether a variable holds a Claude.ai token: by its name, or by the value's own shape (`ANTHROPIC_AUTH_TOKEN`). */
export const claudeCredential = (key: string, value: string) =>
  CLAUDE_TOKEN_VARIABLES.includes(key.toUpperCase()) || claudeTokenValue(value)

export const CLAUDE_CREDENTIAL_PROBLEM =
  'Ramu does not keep or pass on Claude sign-in tokens: Anthropic lets only its own sign-in handle them. Sign in to Claude under Settings → Providers, or use an API key.'

/** Said once in a thread when a token saved earlier is held back. `{0}` names the variables. */
export const CLAUDE_CREDENTIAL_HELD = 'Your saved {0} is no longer passed to agents'
export const CLAUDE_CREDENTIAL_HELD_DETAIL =
  'It holds a Claude sign-in token. Remove it under Settings → Permissions → Environment variables (a key saved for one login is under Settings → Providers), then sign in to Claude there or use an API key.'
