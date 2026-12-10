import { describe, expect, it } from 'vitest'
import { redactableValue, redactValues, secretEnvironmentName } from '../src/agentSecrets'

// Test value only: a fake GitHub token.
const TOKEN = `ghp_${'a1B2c3D4e5'.repeat(4)}`

describe('secretEnvironmentName', () => {
  it('does not mistake ordinary names for secrets', () => {
    for (const name of ['PATH', 'PWD', 'GIT_AUTHOR_NAME', 'NODE_ENV', 'TOKENIZERS_PARALLELISM', 'NEXTAUTH_URL'])
      expect(secretEnvironmentName(name)).toBe(false)
    for (const name of ['GH_TOKEN', 'SESSION_SECRET', 'DB_PASSWORD', 'SENTRY_DSN', 'REDIS_URL', 'MY_API_KEY'])
      expect(secretEnvironmentName(name)).toBe(true)
  })
})

describe('redactableValue', () => {
  it('redacts credentials, not words, paths or plain addresses under a credential name', () => {
    expect(redactableValue('GH_TOKEN', 'a8f3k2l9q0w7e6r5')).toBe(true)
    expect(redactableValue('ANYTHING', TOKEN)).toBe(true)
    expect(redactableValue('DATABASE_URL', 'postgres://app:pw1234@db/app')).toBe(true)
    expect(redactableValue('AWS_PROFILE', 'production')).toBe(false)
    expect(redactableValue('GOOGLE_APPLICATION_CREDENTIALS', '/Users/me/key.json')).toBe(false)
    expect(redactableValue('SENTRY_DSN_URL', 'https://sentry.example/1')).toBe(false)
    expect(redactableValue('NODE_OPTIONS', '--max-old-space-size=4096')).toBe(false)
  })
})

describe('redactValues', () => {
  it('replaces every known value, and ignores values too short to be secret', () => {
    expect(redactValues(`token=${TOKEN} again ${TOKEN} port 8080`, [TOKEN, '8080'])).toBe(
      'token=[redacted] again [redacted] port 8080',
    )
  })
})
