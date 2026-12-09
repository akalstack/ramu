import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { antigravityUsage, antigravityUsageReadings } from '../src/providers/antigravityUsage'
import { configureProviderAccounts, configureProviderBinaries } from '../src/providers/providerBinaries'

// Recorded from `agy usage --json` 1.5.25 (descriptions trimmed).
const OUTPUT = {
  conversation_id: '',
  status: 'SUCCESS',
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            {
              id: 'gemini-weekly',
              window: 'weekly',
              remaining_fraction: 0.7342246770858765,
              reset_time: '2026-12-13T02:59:17Z',
            },
            { id: 'gemini-5h', window: '5h', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' },
          ],
        },
        {
          name: 'Claude and GPT models',
          buckets: [
            { id: '3p-weekly', window: 'weekly', remaining_fraction: 0, reset_time: '2026-12-15T04:50:09Z' },
            { id: '3p-5h', window: '5h', disabled: true, remaining_fraction: 0 },
          ],
        },
      ],
    },
  },
}

describe('Antigravity quota', () => {
  it('reads each model group’s windows, leaving out disabled ones and unstarted reset times', () => {
    expect(antigravityUsageReadings(JSON.stringify(OUTPUT), 9)).toEqual([
      {
        provider: 'antigravity',
        window: 'weekly',
        scope: 'Gemini',
        usedPercent: 27,
        resetsAt: Date.parse('2026-12-13T02:59:17Z'),
        status: 'ok',
        updatedAt: 9,
      },
      { provider: 'antigravity', window: 'five_hour', scope: 'Gemini', usedPercent: 0, status: 'ok', updatedAt: 9 },
      {
        provider: 'antigravity',
        window: 'weekly',
        scope: 'Claude and GPT',
        usedPercent: 100,
        resetsAt: Date.parse('2026-12-15T04:50:09Z'),
        status: 'limited',
        updatedAt: 9,
      },
    ])
  })

  it('rejects output it cannot read, so the limit notice stays', () => {
    expect(() => antigravityUsageReadings('not json')).toThrow()
    expect(() => antigravityUsageReadings(JSON.stringify({ ...OUTPUT, status: 'ERROR' }))).toThrow()
  })
})

// The fake agy is a POSIX shell script.
describe.skipIf(process.platform === 'win32')('Antigravity quota read', () => {
  let root: string
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ramu-agy-usage-'))
    configureProviderAccounts(join(root, 'accounts'))
  })
  afterEach(() => {
    configureProviderBinaries({})
    rmSync(root, { recursive: true, force: true })
  })

  const setup = (script: string) => {
    const binary = join(root, 'agy')
    writeFileSync(
      binary,
      `#!/bin/sh\n[ "$1" = "--version" ] && { echo "agy 1.5.25"; exit 0; }\n[ "$1 $2" = "usage --json" ] || exit 9\n${script}\n`,
    )
    chmodSync(binary, 0o755)
    configureProviderBinaries({
      antigravity: { binary, accounts: [{ id: 'work', name: 'Work' }] },
    })
    return join(root, 'accounts', 'antigravity', 'work', 'antigravity-acp')
  }

  it('runs agy usage with a copy of this login’s own sign-in', async () => {
    const appData = setup(
      [
        `[ "$(cat "$HOME/.gemini/antigravity-cli/antigravity-oauth-token")" = work-token ] || exit 8`,
        `printf '%s' '${JSON.stringify(OUTPUT)}'`,
      ].join('\n'),
    )
    mkdirSync(appData, { recursive: true })
    writeFileSync(join(appData, 'antigravity-oauth-token'), 'work-token')
    const readings = (await antigravityUsage('work')) ?? []
    expect(readings.map((r) => `${r.scope} ${r.window} ${r.usedPercent}`)).toEqual([
      'Gemini weekly 27',
      'Gemini five_hour 0',
      'Claude and GPT weekly 100',
    ])
  })

  it('reads nothing for a login without a Google sign-in, and removes an old copy of one', async () => {
    const appData = setup('exit 7')
    const copy = join(appData, 'usage-home', '.gemini', 'antigravity-cli', 'antigravity-oauth-token')
    mkdirSync(join(copy, '..'), { recursive: true })
    writeFileSync(copy, 'old')
    expect(await antigravityUsage('work')).toBeNull()
    expect(existsSync(copy)).toBe(false)
  })

  it('fails when the read fails, so the next refresh tries again', async () => {
    const appData = setup('echo boom >&2; exit 3')
    mkdirSync(appData, { recursive: true })
    writeFileSync(join(appData, 'antigravity-oauth-token'), 'work-token')
    await expect(antigravityUsage('work')).rejects.toThrow()
    expect(
      readFileSync(join(appData, 'usage-home', '.gemini', 'antigravity-cli', 'antigravity-oauth-token'), 'utf8'),
    ).toBe('work-token')
  })
})
