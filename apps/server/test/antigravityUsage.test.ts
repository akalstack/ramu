import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { antigravityModelIds, antigravityUsage, antigravityUsageReadings } from '../src/providers/antigravityUsage'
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

  // As `agy models` and the group descriptions of `agy usage --json` 1.5.30 print them.
  const MODELS = [
    'Fetching available models...',
    'gemini-4-neon-high\tGemini 4 Neon (High)',
    'gemini-4-neon-low\tGemini 4 Neon (Low)',
    'gemini-pro-orchestrator\tOrchestrator (Carbon)',
    'claude-opus-5-5-high\tClaude Opus 5.5 (High)',
  ].join('\n')
  const described = (claude: string) => ({
    ...OUTPUT,
    command: {
      name: 'usage',
      data: {
        groups: [
          {
            ...OUTPUT.command.data.groups[0],
            description: 'Models within this group: Gemini 4 Neon, Orchestrator (Carbon)',
          },
          { ...OUTPUT.command.data.groups[1], description: `Models within this group: ${claude}` },
        ],
      },
    },
  })

  it('carries the models each group lists, under the ids they run as', () => {
    const readings = antigravityUsageReadings(
      JSON.stringify(described('Claude Opus 5.5')),
      9,
      antigravityModelIds(MODELS),
    )
    expect(readings.find((r) => r.scope === 'Gemini')?.models).toEqual([
      'gemini-4-neon-high',
      'gemini-4-neon',
      'gemini-4-neon-low',
      'gemini-pro-orchestrator',
    ])
    expect(readings.find((r) => r.scope === 'Claude and GPT')?.models).toEqual([
      'claude-opus-5-5-high',
      'claude-opus-5-5',
    ])
  })

  it('leaves out a list with a model it cannot name, so the group’s family still decides', () => {
    const readings = antigravityUsageReadings(
      JSON.stringify(described('Claude Opus 5.5, Claude Sonnet 9')),
      9,
      antigravityModelIds(MODELS),
    )
    expect(readings.find((r) => r.scope === 'Claude and GPT')).not.toHaveProperty('models')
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

  it('goes on with everything else while the program says its version, and asks it once', async () => {
    const asked = join(root, 'asked')
    setup('exit 7')
    writeFileSync(join(root, 'agy'), `#!/bin/sh\necho "$1" >> "${asked}"\nsleep 0.4\necho "agy 1.5.25"\n`)
    let ticks = 0
    const timer = setInterval(() => ticks++, 10)
    await antigravityUsage('work')
    await antigravityUsage('work')
    clearInterval(timer)
    expect(ticks).toBeGreaterThan(5)
    expect(readFileSync(asked, 'utf8')).toBe('--version\n')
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
