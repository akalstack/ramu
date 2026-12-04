import { describe, expect, it } from 'vitest'
import {
  findCredentials,
  findSecret,
  replaceCredentials,
  secretReference,
  SECRET_REFERENCE,
  type CredentialMatch,
} from '../src/secrets'

const values = (text: string) => findCredentials(text).map((match) => text.slice(match.start, match.end))
const kinds = (text: string) => findCredentials(text).map((match) => match.kind)

describe('findCredentials', () => {
  it('finds vendor tokens with their positions and kinds', () => {
    const token = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789'
    const text = `Push with ${token} please`
    expect(findCredentials(text)).toEqual([
      { start: 10, end: 10 + token.length, kind: 'GitHub token', label: 'GitHub token' },
    ])
    expect(kinds('key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789')).toEqual(['Anthropic or OpenAI key'])
    expect(kinds('AKIAIOSFODNN7EXAMPLE')).toEqual(['AWS access key'])
    expect(kinds('xoxb-1234567890-abcdefghij')).toEqual(['Slack token'])
    expect(kinds('npm_abcdefghijklmnopqrstuvwxyz0123456789')).toEqual(['npm token'])
  })

  it('takes only the value of a bearer token or a password in a URL', () => {
    expect(values('Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789')).toEqual([
      'abcdefghijklmnopqrstuvwxyz0123456789',
    ])
    expect(values('DATABASE_URL=postgres://app:s3cr3t-pass@db.internal:5432/app')).toEqual(['s3cr3t-pass'])
  })

  it('takes a whole private key block', () => {
    const key = '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n-----END OPENSSH PRIVATE KEY-----'
    expect(findCredentials(`Use this:\n${key}\nthanks`)).toMatchObject([{ kind: 'Private key', start: 10 }])
    expect(values(`Use this:\n${key}\nthanks`)).toEqual([key])
  })

  it('finds literal values given to secret-named keys and names them after the key', () => {
    const text =
      'DATABASE_PASSWORD=hunter2hunter2\nVERCEL_TOKEN: "abc123def456ghi"\nconst config = { apiKey: "Zx9-Qm2_Lp" }'
    expect(findCredentials(text).map(({ kind, label }) => ({ kind, label }))).toEqual([
      { kind: 'Password', label: 'DATABASE_PASSWORD' },
      { kind: 'Secret value', label: 'VERCEL_TOKEN' },
      { kind: 'Secret value', label: 'apiKey' },
    ])
    expect(values('password = "correct-horse-battery"')).toEqual(['correct-horse-battery'])
    expect(values('https://api.example.com/v1?token=a1b2c3d4e5f6&page=2')).toEqual(['a1b2c3d4e5f6'])
  })

  it('counts a JWT sent as a bearer token once', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'
    expect(findCredentials(`Authorization: Bearer ${jwt}`)).toHaveLength(1)
  })

  it('leaves commit SHAs, hashes, UUIDs, IDs and ordinary code alone', () => {
    const fine = [
      'Commit 4f2cc93b5a1d9e0c7a8b6d5e4f3a2b1c0d9e8f7a is the baseline.',
      'sha256 e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      'Session 3819a109-2f7e-4bc4-bc0c-569699bfb6bf was resumed.',
      'Run it with Zx9Qm2LpV7nR4tKc8YwB3hFj6DsA1eGu5Xo0',
      'integrity sha512-z4PhNX7vuL3xVChQ1m2AB9Yg7AnvMJ0nxLuGnzP9xEv1KbqTJ7ZYn8aQ7Y8P2D9Y4z5u0w8k1qFh3pJ6bN2mXg==',
      'The task-based-implementation-of-retry-handling-is-documented here.',
      'max_tokens = 100000000',
      'Set API_KEY=$API_KEY_FROM_ENV before running; token: <your-token-here>.',
      'postgres://user:${DB_PASSWORD}@localhost/app',
      'Use bearer tokens for the API, not cookies.',
      [
        '```ts',
        'const token = await getToken(request)',
        'const apiKey = config.apiKey',
        'const secret = process.env.SESSION_SECRET',
        'password: z.string().min(8),',
        'headers: { Authorization: `Bearer ${token}` },',
        'const accessToken: AccessTokenResponse = response.data',
        'export PWD=/Users/me/project',
        'token = request.headers.authorization',
        '```',
      ].join('\n'),
      'The password field is required: please fill it.',
    ]
    for (const text of fine) expect(findCredentials(text), text).toEqual([])
  })

  it('still flags a real token pasted inside a code block', () => {
    expect(kinds('```sh\nexport GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789\n```')).toEqual(['GitHub token'])
  })

  it('skips the references that replaced saved secrets', () => {
    const reference = secretReference({ label: 'API_KEY', file: '/data/secret-files/0123abcd', savedAs: 'API_KEY' })
    expect(findCredentials(`Deploy with ${reference}`)).toEqual([])
  })
})

describe('secret references', () => {
  it('replace each credential and never carry its value', () => {
    const text = 'Use ghp_abcdefghijklmnopqrstuvwxyz0123456789 and password=hunter2hunter2 now'
    const matches = findCredentials(text)
    const next = replaceCredentials(
      text,
      matches.map((match: CredentialMatch, index) => ({
        match,
        reference: secretReference({ label: match.label, file: `/s/${index}` }),
      })),
    )
    expect(next).toBe(
      'Use [secret "GitHub token" in `/s/0`: read it inside the command that needs it, never print it] and password=[secret "password" in `/s/1`: read it inside the command that needs it, never print it] now',
    )
    expect(next).not.toContain('hunter2')
    expect(findCredentials(next)).toEqual([])
  })

  it('round-trip through the pattern with a kept variable, and a label cannot break out of one', () => {
    const reference = secretReference({ label: 'Vercel "prod" [token]', file: '/a b/c', savedAs: 'VERCEL_TOKEN' })
    const [match] = [...reference.matchAll(SECRET_REFERENCE)]
    expect(match?.[0]).toBe(reference)
    expect(match?.slice(1)).toEqual(['Vercel prod token', '/a b/c', 'VERCEL_TOKEN'])
  })
})

it('keeps the server checks: a credential of any confidence is still refused from memory', () => {
  expect(findSecret('Run it with Zx9Qm2LpV7nR4tKc8YwB3hFj6DsA1eGu5Xo0')).toBe('high-entropy token')
  expect(findSecret('-----BEGIN RSA PRIVATE KEY-----')).toBe('Private key')
})
