import { describe, expect, it } from 'vitest'
import { type AgentModel, type FallbackStep, type ProviderCatalog, type UsageReading } from '../src/types'
import {
  accountDisplayName,
  providerAccountOrder,
  providerAccountRows,
  startingAccountId,
  usableAccountId,
  type ProviderConfiguration,
} from '../src/providers/providers'
import {
  accountKey,
  defaultOrder,
  fallbackRowState,
  fallbackRowStates,
  noFallbackOf,
  isOver,
  limitChoice,
  limitedLast,
  loginPeak,
  nearLimit,
  nearestEffort,
  nextAccount,
  nextStep,
  ownPeak,
  peakFor,
  planRoute,
  readingCounts,
  resolveStep,
} from '../src/providers/routing'

const NOW = 1_800_000_000_000
const model = (provider: AgentModel['provider'], id: string, extra: Partial<AgentModel> = {}): AgentModel => ({
  provider,
  id,
  name: id,
  efforts: ['low', 'medium', 'high'],
  defaultEffort: 'medium',
  isDefault: false,
  ...extra,
})
const catalogs: ProviderCatalog[] = [
  {
    provider: 'claude-code',
    models: [
      model('claude-code', 'claude-opus', { isDefault: true }),
      model('claude-code', 'claude-sonnet'),
      model('claude-code', 'claude-haiku', { efforts: [], defaultEffort: null }),
    ],
  },
  {
    provider: 'codex',
    models: [
      model('codex', 'gpt-sol', {
        isDefault: true,
        efforts: ['low', 'medium', 'high', 'xhigh'],
        serviceTiers: ['fast'],
      }),
    ],
  },
  { provider: 'opencode', models: [] },
]
const reading = (r: Partial<UsageReading>): UsageReading => ({
  provider: 'claude-code',
  window: 'five_hour',
  usedPercent: 50,
  status: 'ok',
  updatedAt: NOW,
  ...r,
})
const step = (
  provider: FallbackStep['provider'],
  model: string,
  effort: FallbackStep['effort'] = null,
): FallbackStep => ({ id: `${provider}-${model}`, provider, model, effort })
const claude = { provider: 'claude-code' as const, model: 'claude-opus', autoFallback: true }

describe('usage readings', () => {
  it('keep counting until their window resets, and age out without a reset time', () => {
    expect(readingCounts(reading({ resetsAt: NOW + 1000, updatedAt: NOW - 86_400_000 }), NOW)).toBe(true)
    expect(readingCounts(reading({ resetsAt: NOW - 1 }), NOW)).toBe(false)
    expect(readingCounts(reading({ updatedAt: NOW - 20 * 60_000 }), NOW)).toBe(false)
    expect(readingCounts(reading({ updatedAt: NOW - 60_000 }), NOW)).toBe(true)
  })
  it('apply a model-specific window only to that model', () => {
    const usage = [reading({ window: 'weekly', scope: 'Opus', usedPercent: 97 }), reading({ usedPercent: 20 })]
    expect(peakFor(usage, 'claude-code', 'claude-opus', NOW)?.usedPercent).toBe(97)
    expect(peakFor(usage, 'claude-code', 'claude-sonnet', NOW)?.usedPercent).toBe(20)
  })
  it('treat a limited window as over whatever the threshold', () => {
    expect(isOver(reading({ usedPercent: 40, status: 'limited' }), 95)).toBe(true)
    expect(isOver(reading({ usedPercent: 94 }), 95)).toBe(false)
    expect(isOver(reading({ usedPercent: 99 }), null)).toBe(false)
  })
})

describe('fallback steps', () => {
  it('maps an unsupported effort to the nearest supported level', () => {
    expect(nearestEffort('xhigh', model('claude-code', 'x'))).toBe('high')
    expect(nearestEffort('minimal', model('claude-code', 'x'))).toBe('low')
    expect(nearestEffort('high', model('claude-code', 'x', { efforts: [], defaultEffort: null }))).toBeNull()
    expect(nearestEffort(null, model('claude-code', 'x'))).toBe('medium')
  })
  it('fills in the default model and skips what is not installed', () => {
    expect(resolveStep(step('codex', '', 'low'), catalogs)).toMatchObject({
      model: 'gpt-sol',
      effort: 'low',
      serviceTier: 'standard',
    })
    expect(resolveStep(step('codex', 'gone'), catalogs)).toBeNull()
    expect(resolveStep(step('opencode', ''), catalogs)).toBeNull()
  })
  it('defaults to Claude Code, then Codex, on their default models', () => {
    expect(defaultOrder(catalogs)).toMatchObject([
      { provider: 'claude-code', model: 'claude-opus', effort: 'medium' },
      { provider: 'codex', model: 'gpt-sol', effort: 'medium' },
    ])
  })
  it('picks the first available entry under the threshold that was not tried', () => {
    const chain = [step('opencode', ''), step('codex', 'gpt-sol', 'high'), step('claude-code', 'claude-sonnet')]
    const usage = [reading({ provider: 'codex', usedPercent: 96, resetsAt: NOW + 5000 })]
    expect(nextStep(chain, { usage, catalogs, switchAt: 90, now: NOW })?.model).toBe('claude-sonnet')
    expect(nextStep(chain, { usage: [], catalogs, switchAt: 90, now: NOW })?.model).toBe('gpt-sol')
    expect(
      nextStep(chain, {
        usage: [],
        catalogs,
        switchAt: 90,
        now: NOW,
        attempted: new Set(['codex:gpt-sol', 'claude-code:claude-sonnet']),
      }),
    ).toBeNull()
  })
})

describe('planRoute', () => {
  const chain = [step('claude-code', 'claude-sonnet', 'high'), step('codex', 'gpt-sol', 'xhigh')]
  it('stays put until the provider reaches the threshold', () => {
    expect(
      planRoute(claude, chain, {
        usage: [reading({ usedPercent: 89, resetsAt: NOW + 1 })],
        catalogs,
        switchAt: 90,
        now: NOW,
      }),
    ).toBeNull()
  })
  it('stays put when fallback is off for the thread', () => {
    expect(
      planRoute({ ...claude, autoFallback: false }, chain, {
        usage: [reading({ usedPercent: 99, resetsAt: NOW + 1 })],
        catalogs,
        switchAt: 90,
        now: NOW,
      }),
    ).toBeNull()
  })
  it('changes model with a single provider when only that model window is exhausted', () => {
    const decision = planRoute(claude, chain, {
      usage: [reading({ window: 'weekly', scope: 'Opus', usedPercent: 98, resetsAt: NOW + 1 })],
      catalogs: catalogs.filter((catalog) => catalog.provider === 'claude-code'),
      switchAt: 90,
      now: NOW,
    })
    expect(decision?.step).toMatchObject({ provider: 'claude-code', model: 'claude-sonnet', effort: 'high' })
    expect(decision?.reason).toContain('Opus weekly')
  })
  it('skips entries that are also over and never returns to the current step', () => {
    const usage = [
      reading({ usedPercent: 93, resetsAt: NOW + 1 }),
      reading({ provider: 'claude-code', window: 'weekly', usedPercent: 95, resetsAt: NOW + 1 }),
    ]
    expect(
      planRoute(claude, [step('claude-code', 'claude-opus'), ...chain], { usage, catalogs, switchAt: 90, now: NOW })
        ?.step.provider,
    ).toBe('codex')
    expect(
      planRoute(claude, [step('claude-code', 'claude-opus')], { usage, catalogs, switchAt: 90, now: NOW }),
    ).toBeNull()
  })
  it('keeps a lower-ranked model while higher-ranked models recover', () => {
    const order = [step('claude-code', 'claude-opus'), step('codex', 'gpt-sol'), step('claude-code', 'claude-sonnet')]
    const sonnet = { ...claude, model: 'claude-sonnet' }
    for (const usage of [
      [],
      [reading({ window: 'weekly', scope: 'Opus', usedPercent: 99, resetsAt: NOW + 1 })],
      [reading({ window: 'weekly', scope: 'Opus', usedPercent: 99, resetsAt: NOW - 1 })],
    ]) {
      expect(planRoute(sonnet, order, { usage, catalogs, switchAt: 90, now: NOW })).toBeNull()
    }
  })
  it('can return to a higher-ranked model when the current model reaches its threshold', () => {
    const order = [step('claude-code', 'claude-opus'), step('codex', 'gpt-sol')]
    expect(
      planRoute({ ...claude, provider: 'codex', model: 'gpt-sol' }, order, {
        usage: [reading({ provider: 'codex', usedPercent: 95, resetsAt: NOW + 1 })],
        catalogs,
        switchAt: 90,
        now: NOW,
      })?.step.model,
    ).toBe('claude-opus')
  })
  it('maps effort onto the target model', () => {
    const usage = [reading({ usedPercent: 99, resetsAt: NOW + 1 })]
    expect(
      planRoute(claude, [step('codex', 'gpt-sol', 'ultra')], { usage, catalogs, switchAt: 90, now: NOW })?.step.effort,
    ).toBe('xhigh')
  })
})

describe('account rotation', () => {
  const limited = (accountId: string | undefined) => ({
    provider: 'codex' as const,
    ...(accountId ? { accountId } : {}),
    window: 'five_hour' as const,
    usedPercent: 100,
    status: 'limited' as const,
    updatedAt: Date.now(),
  })
  const chat = { provider: 'codex' as const, model: 'gpt-sol', accountId: 'a' }
  it('orders the selected account first, then default, then the others', () => {
    const config = {
      codex: {
        binary: '',
        accountId: 'b',
        accounts: [
          { id: 'a', name: 'A' },
          { id: 'b', name: 'B' },
          { id: 'c', name: 'C', enabled: false },
        ],
      },
    }
    expect(providerAccountOrder(config, 'codex')).toEqual(['b', 'default', 'a'])
    // An account added without an explicit flag is active; turning it off removes it from the rotation.
    expect(
      providerAccountOrder({ codex: { ...config.codex, accounts: [{ id: 'a', name: 'A', enabled: false }] } }, 'codex'),
    ).toEqual(['default'])
    expect(providerAccountOrder({ codex: { binary: '' } }, 'codex')).toEqual(['default'])
    expect(providerAccountOrder(config, 'claude-code')).toEqual(['default'])
  })
  it('follows the arranged order, top first, and ignores unknown or turned-off accounts', () => {
    const config = {
      codex: {
        binary: '',
        accountId: 'b',
        accountOrder: ['a', 'gone', 'default', 'b'],
        accounts: [{ id: 'a' }, { id: 'b', enabled: false }, { id: 'c' }],
      },
    }
    // Arranged accounts first, the unarranged one last; `b` is off and `gone` no longer exists.
    expect(providerAccountOrder(config, 'codex')).toEqual(['a', 'default', 'c'])
    // The list shows turned-off logins too, so they can be turned back on in place.
    expect(providerAccountRows(config, 'codex')).toEqual(['a', 'default', 'b', 'c'])
  })
  it('can turn the default login off, but never leaves a provider with no login', () => {
    const accounts = [{ id: 'a' }]
    expect(providerAccountOrder({ codex: { binary: '', defaultAccountEnabled: false, accounts } }, 'codex')).toEqual([
      'a',
    ])
    expect(
      providerAccountOrder({ codex: { binary: '', defaultAccountEnabled: false, accounts: [] } }, 'codex'),
    ).toEqual(['default'])
  })
  it('leaves a removed default login off the list while another login is there', () => {
    const removed = { binary: '', defaultAccountEnabled: false, defaultAccountRemoved: true }
    expect(providerAccountRows({ codex: { ...removed, accounts: [{ id: 'a' }] } }, 'codex')).toEqual(['a'])
    expect(providerAccountRows({ codex: { ...removed, accounts: [] } }, 'codex')).toEqual(['default'])
    // Turned back on, it is listed again whatever the flag says.
    expect(
      providerAccountRows({ codex: { binary: '', defaultAccountRemoved: true, accounts: [{ id: 'a' }] } }, 'codex'),
    ).toEqual(['default', 'a'])
  })
  it('names an account by its label, then its sign-in email, then its position', () => {
    const config = { codex: { binary: '', accounts: [{ id: 'a', name: ' Work ' }, { id: 'b' }, { id: 'c' }] } }
    expect(accountDisplayName(config, 'codex', 'a', 'a@x.io').name).toBe('Work')
    expect(accountDisplayName(config, 'codex', 'b', 'b@x.io').name).toBe('b@x.io')
    expect(accountDisplayName(config, 'codex', 'c')).toMatchObject({ fallback: 'numbered', number: 4 })
    expect(accountDisplayName(config, 'codex', 'default', 'me@x.io').name).toBe('me@x.io')
    expect(accountDisplayName(config, 'codex', 'default')).toMatchObject({ fallback: 'default' })
  })
  const apiKeyLogins = new Set([accountKey('codex', 'default'), accountKey('codex', 'b')])
  it('skips accounts that are limited or already tried', () => {
    const accounts = ['a', 'default', 'b']
    const base = { catalogs, switchAt: null, apiKeyLogins }
    expect(nextAccount(chat, accounts, { ...base, usage: [limited('default')] })).toBe('b')
    expect(nextAccount(chat, accounts, { ...base, usage: [] })).toBe('default')
    expect(
      nextAccount(chat, accounts, { ...base, usage: [], attempted: new Set([accountKey('codex', 'default')]) }),
    ).toBe('b')
    expect(nextAccount(chat, accounts, { ...base, usage: [limited(undefined), limited('b')] })).toBeNull()
  })
  it('moves on only to logins billed per use, never to another subscription', () => {
    const accounts = ['a', 'default', 'b']
    expect(nextAccount(chat, accounts, { usage: [], catalogs, switchAt: null })).toBeNull()
    expect(
      nextAccount(chat, accounts, {
        usage: [],
        catalogs,
        switchAt: null,
        apiKeyLogins: new Set([accountKey('codex', 'b')]),
      }),
    ).toBe('b')
  })
})

describe('account-aware routing across providers', () => {
  const providers = ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity'] as const
  const allCatalogs = providers.map((provider) => ({
    provider,
    models: [model(provider, 'main', { isDefault: true })],
  }))
  const configuration = Object.fromEntries(
    providers.map((provider) => [
      provider,
      {
        binary: '',
        accountId: 'a',
        defaultAccountEnabled: false,
        accounts: [{ id: 'a' }, { id: 'b' }],
      },
    ]),
  )
  const settings = (provider: (typeof providers)[number]) => ({
    provider,
    model: 'main',
    accountId: 'a',
    autoFallback: true,
    effort: 'high' as const,
    serviceTier: 'fast' as const,
  })
  const windows = (provider: (typeof providers)[number], weekly = 98) => [
    reading({ provider, accountId: 'a', usedPercent: 100, status: 'limited', resetsAt: NOW + 10000 }),
    reading({ provider, accountId: 'b', usedPercent: 3, resetsAt: NOW + 10000 }),
    reading({ provider, accountId: 'b', window: 'weekly', usedPercent: weekly, resetsAt: NOW + 100000 }),
  ]
  it.each(providers)(
    '%s tries another account before leaving the model, even with 98%% weekly usage in limit-only mode',
    (provider) => {
      const route = planRoute(settings(provider), [], {
        usage: [],
        accounts: { configuration, usage: windows(provider) },
        apiKeyLogins: new Set([`${provider}:b`]),
        catalogs: allCatalogs,
        switchAt: null,
        now: NOW,
      })
      expect(route?.step).toMatchObject({
        provider,
        model: 'main',
        accountId: 'b',
        effort: 'high',
        serviceTier: 'fast',
      })
    },
  )
  it.each(providers)('%s respects the weekly threshold despite room in the 5-hour window', (provider) => {
    const context = {
      usage: [],
      accounts: { configuration, usage: windows(provider) },
      catalogs: allCatalogs,
      switchAt: 95 as const,
      now: NOW,
    }
    expect(planRoute(settings(provider), [], context)).toBeNull()
    expect(
      planRoute(settings(provider), [], {
        ...context,
        accounts: {
          configuration,
          usage: windows(provider, 100).map((r) => (r.window === 'weekly' ? { ...r, status: 'limited' as const } : r)),
        },
        switchAt: null,
      }),
    ).toBeNull()
  })
  it('moves the next provider to another of its logins only when that login runs on an API key', () => {
    const usage = [
      ...windows('claude-code', 100).map((r) => ({ ...r, status: 'limited' as const })),
      ...windows('codex', 30),
    ]
    const context = { usage: [], accounts: { configuration, usage }, catalogs: allCatalogs, switchAt: null, now: NOW }
    expect(planRoute(settings('claude-code'), [step('codex', 'main')], context)).toBeNull()
    const route = planRoute(settings('claude-code'), [step('codex', 'main')], {
      ...context,
      apiKeyLogins: new Set([accountKey('codex', 'b')]),
    })
    expect(route?.step).toMatchObject({ provider: 'codex', accountId: 'b' })
  })
  it('never starts another model of the same provider on a different subscription login', () => {
    const twoModels = allCatalogs.map((catalog) =>
      catalog.provider === 'claude-code'
        ? { ...catalog, models: [...catalog.models, model('claude-code', 'small')] }
        : catalog,
    )
    const limited = [
      reading({ provider: 'claude-code', accountId: 'a', usedPercent: 100, status: 'limited', resetsAt: NOW + 10000 }),
    ]
    const context = {
      usage: [],
      accounts: { configuration, usage: limited },
      catalogs: twoModels,
      switchAt: null,
      now: NOW,
    }
    expect(planRoute(settings('claude-code'), [step('claude-code', 'small')], context)).toBeNull()
    expect(
      nextStep([step('claude-code', 'small')], { ...context, from: { provider: 'claude-code', accountId: 'a' } }),
    ).toBeNull()
  })
  it('isolates the current login, disabled logins, expired windows and fallback opt-out', () => {
    const context = {
      usage: [],
      accounts: { configuration, usage: windows('codex') },
      catalogs: allCatalogs,
      switchAt: null,
      now: NOW,
    }
    expect(planRoute({ ...settings('codex'), accountId: 'b' }, [], context)).toBeNull()
    expect(planRoute({ ...settings('codex'), autoFallback: false }, [], context)).toBeNull()
    expect(planRoute(settings('codex'), [], { ...context, now: NOW + 1000000 })).toBeNull()
    const disabled = {
      ...configuration,
      codex: { binary: '', defaultAccountEnabled: false, accounts: [{ id: 'a' }, { id: 'b', enabled: false }] },
    }
    expect(
      planRoute(settings('codex'), [], { ...context, accounts: { configuration: disabled, usage: windows('codex') } }),
    ).toBeNull()
    expect(
      planRoute(settings('codex'), [], { ...context, attemptedAccounts: new Set([accountKey('codex', 'b')]) }),
    ).toBeNull()
  })
})

describe('the warning before a usage limit', () => {
  it('starts at 80%, and covers a limit the provider reported without a percentage', () => {
    expect(nearLimit(reading({ usedPercent: 79 }))).toBe(false)
    expect(nearLimit(reading({ usedPercent: 80 }))).toBe(true)
    expect(nearLimit(reading({ usedPercent: 0, status: 'limited' }))).toBe(true)
  })

  it("reads only the thread's own login, the first one unless another was chosen, and current windows", () => {
    const usage = [
      reading({ accountId: 'default', usedPercent: 30 }),
      reading({ accountId: 'default', usedPercent: 95, resetsAt: NOW - 1 }),
      reading({ accountId: 'second', window: 'weekly', usedPercent: 99 }),
      reading({ provider: 'codex', usedPercent: 100 }),
    ]
    const peak = (accountId?: string) =>
      ownPeak(
        usage,
        { provider: 'claude-code', model: '', ...(accountId ? { accountId } : {}) },
        undefined,
        catalogs,
        NOW,
      )
    expect(peak()?.usedPercent).toBe(30)
    expect(peak('second')?.usedPercent).toBe(99)
  })
})

describe('the login a thread runs on', () => {
  it('keeps a login that is on, and moves off one turned off or removed to the next that is on', () => {
    const config = {
      'claude-code': {
        binary: '',
        defaultAccountEnabled: false,
        accounts: [
          { id: 'paused', name: 'Paused', enabled: false },
          { id: 'work', name: 'Work' },
        ],
      },
    } as ProviderConfiguration
    expect(usableAccountId(config, 'claude-code', 'work')).toBe('work')
    expect(usableAccountId(config, 'claude-code', 'default')).toBe('work')
    expect(usableAccountId(config, 'claude-code', undefined)).toBe('work')
    expect(usableAccountId(config, 'claude-code', 'paused')).toBe('work')
    expect(usableAccountId(config, 'claude-code', 'gone')).toBe('work')
    // Nothing on: nothing to move to.
    const none = { 'claude-code': { binary: '', defaultAccountEnabled: false } } as ProviderConfiguration
    expect(usableAccountId(none, 'claude-code', 'default')).toBeNull()
    expect(usableAccountId(undefined, 'codex', undefined)).toBe('default')
  })

  it('starts a thread that names no login on the selected login, even when another comes first in the order', () => {
    const config = {
      'claude-code': {
        binary: '',
        accountId: 'work',
        accountOrder: ['default', 'work'],
        accounts: [{ id: 'work', name: 'Work' }],
      },
    } as ProviderConfiguration
    expect(providerAccountOrder(config, 'claude-code')[0]).toBe('default')
    expect(startingAccountId(config, 'claude-code', undefined)).toBe('work')
    expect(startingAccountId(config, 'claude-code', 'default')).toBe('default')
    // A selected login turned off gives way to the next one that is on.
    const paused = {
      'claude-code': { ...config['claude-code']!, accounts: [{ id: 'work', name: 'Work', enabled: false }] },
    } as ProviderConfiguration
    expect(startingAccountId(paused, 'claude-code', undefined)).toBe('default')
    expect(startingAccountId(undefined, 'codex', undefined)).toBe('default')
  })
})

describe('the usage a picker shows for a provider', () => {
  it('reads the login the thread would use, not the fullest of every login, and skips lapsed readings', () => {
    const now = 1_800_000_000_000
    const reading = (accountId: string | undefined, usedPercent: number, extra: object = {}) =>
      ({
        provider: 'claude-code',
        ...(accountId ? { accountId } : {}),
        window: 'five_hour',
        usedPercent,
        status: usedPercent >= 100 ? 'limited' : 'ok',
        updatedAt: now,
        resetsAt: now + 3_600_000,
        ...extra,
      }) as UsageReading
    const usage = [reading(undefined, 97), reading('work', 20), reading('work', 60, { resetsAt: now - 1 })]
    const config = {
      'claude-code': { binary: '', accounts: [{ id: 'work', name: 'Work' }] },
    } as ProviderConfiguration
    expect(loginPeak(usage, 'claude-code', 'work', config, now)?.usedPercent).toBe(20)
    expect(loginPeak(usage, 'claude-code', undefined, config, now)?.usedPercent).toBe(97)
    // The chosen login is Work: a full default login says nothing about it.
    const chosen = { 'claude-code': { ...config['claude-code']!, accountId: 'work' } } as ProviderConfiguration
    expect(loginPeak(usage, 'claude-code', undefined, chosen, now)?.usedPercent).toBe(20)
    // The default login turned off: the picker reads the login a thread moves to.
    const off = { 'claude-code': { ...config['claude-code']!, defaultAccountEnabled: false } } as ProviderConfiguration
    expect(loginPeak(usage, 'claude-code', 'default', off, now)?.usedPercent).toBe(20)
  })
})

describe('the choice offered at a limit', () => {
  const configuration: ProviderConfiguration = {
    'claude-code': { binary: '', accounts: [{ id: 'work', name: 'Work' }] },
    codex: { binary: '', accounts: [{ id: 'team', name: 'Team' }] },
  }
  const full = (provider: UsageReading['provider'], accountId = 'default') =>
    reading({ provider, accountId, usedPercent: 100, status: 'limited', resetsAt: NOW + 1000 })
  const chat = { provider: 'claude-code' as const, model: 'claude-opus', effort: 'high' as const }
  const offer = (
    order: FallbackStep[],
    usage: UsageReading[],
    extra: Partial<Parameters<typeof limitChoice>[2]> = {},
  ) =>
    limitChoice(chat, order, {
      usage,
      accounts: { configuration, usage },
      catalogs,
      switchAt: null,
      now: NOW,
      ...extra,
    })
  const claudeFirst = [step('claude-code', 'claude-opus'), step('codex', 'gpt-sol')]

  it('follows the order, with a row of the chat’s own provider meaning its own model on another login', () => {
    const usage = [full('claude-code')]
    expect(offer(claudeFirst, usage)).toMatchObject({ model: 'claude-opus', effort: 'high', accountId: 'work' })
    expect(offer(claudeFirst.toReversed(), usage)).toMatchObject({ provider: 'codex', accountId: 'default' })
    // The chat has tried its own row already, which says nothing about another login.
    expect(offer(claudeFirst, usage, { attempted: new Set(['claude-code:claude-opus']) })).toMatchObject({
      accountId: 'work',
    })
  })

  it('offers a row naming another subscription login, and an API-key login before any row', () => {
    const pinned = [{ ...step('codex', 'gpt-sol'), accountId: 'team' }]
    expect(offer(pinned, [full('claude-code')])).toMatchObject({ provider: 'codex', accountId: 'team' })
    expect(
      offer(claudeFirst.toReversed(), [full('claude-code')], { apiKeyLogins: new Set(['claude-code:work']) }),
    ).toMatchObject({ provider: 'claude-code', accountId: 'work' })
  })

  it('skips what is full, signed out or blocked, down to nothing', () => {
    const usage = [full('claude-code'), full('codex')]
    expect(offer(claudeFirst, usage, { signedOut: new Set(['claude-code:work']) })).toMatchObject({ accountId: 'team' })
    expect(offer(claudeFirst, [...usage, full('claude-code', 'work')], { blocked: new Set(['codex']) })).toBeNull()
  })

  it('keeps picker rows in order with those at their limit last, and a full provider after the others', () => {
    const rows = [
      { provider: 'claude-code' as const, id: 'opus' },
      { provider: 'claude-code' as const, id: 'sonnet' },
      { provider: 'codex' as const, id: 'gpt' },
    ]
    const ids = (...limited: string[]) => limitedLast(rows, (row) => limited.includes(row.id)).map((row) => row.id)
    expect(ids()).toEqual(['opus', 'sonnet', 'gpt'])
    expect(ids('opus')).toEqual(['sonnet', 'opus', 'gpt'])
    expect(ids('opus', 'sonnet')).toEqual(['gpt', 'opus', 'sonnet'])
  })
})

describe('what each row of the fallback order can do now', () => {
  const config: ProviderConfiguration = {
    'claude-code': {
      binary: '',
      accounts: [
        { id: 'work', name: 'Work' },
        { id: 'old', name: 'Old', enabled: false },
      ],
    },
  }
  const offered: ProviderCatalog[] = [
    { provider: 'claude-code', models: [model('claude-code', 'opus', { isDefault: true })] },
    { provider: 'codex', models: [model('codex', 'gpt', { isDefault: true })] },
  ]
  const row = (provider: FallbackStep['provider'], id: string, accountId?: string): FallbackStep => ({
    id: `${id}@${accountId}`,
    provider,
    model: id,
    effort: null,
    ...(accountId ? { accountId } : {}),
  })
  const full = (provider: UsageReading['provider'], usedPercent = 100, accountId?: string): UsageReading => ({
    provider,
    ...(accountId ? { accountId } : {}),
    window: 'five_hour',
    usedPercent,
    status: usedPercent >= 100 ? 'limited' : 'ok',
    source: 'notice',
    updatedAt: NOW,
    resetsAt: NOW + 1000,
  })
  const states = (order: FallbackStep[], extra: Partial<Parameters<typeof fallbackRowStates>[1]> = {}) =>
    fallbackRowStates(order, {
      usage: [],
      catalogs: offered,
      configuration: config,
      logins: {},
      switchAt: null,
      now: NOW,
      ...extra,
    })

  it('is ready, at its limit until its reset, or skipped with why', () => {
    const rows = [
      row('claude-code', 'opus'),
      row('codex', 'gpt'),
      row('claude-code', 'opus', 'work'),
      row('claude-code', 'opus', 'old'),
      row('codex', 'gone'),
    ]
    expect(states(rows, { usage: [full('codex')] }).map((each) => each.state)).toEqual([
      'ready',
      'limited',
      'subscription',
      'off',
      'unavailable',
    ])
    expect(states([row('codex', 'gpt')], { usage: [full('codex')] })).toEqual([{ state: 'limited', until: NOW + 1000 }])
    expect(states([row('codex', 'gpt')], { usage: [full('codex', 92)], switchAt: 90 })).toEqual([
      { state: 'limited', until: NOW + 1000, near: true },
    ])
  })

  it('says a login is signed out, and takes one that runs on an API key', () => {
    const signedOut = { codex: { default: { signedOut: true as const } } }
    expect(states([row('codex', 'gpt'), row('codex', 'gpt', 'default')], { logins: signedOut })).toEqual([
      { state: 'signed-out' },
      { state: 'signed-out' },
    ])
    expect(
      states([row('claude-code', 'opus', 'work')], { logins: { 'claude-code': { work: { apiKey: true } } } })[0]!.state,
    ).toBe('ready')
  })

  it('knows the row the thread runs on from the ones it could move to', () => {
    const context = {
      usage: [],
      catalogs: offered,
      switchAt: null,
      now: NOW,
      accounts: { configuration: config, usage: [full('claude-code')] },
      from: { provider: 'claude-code' as const, model: 'opus', accountId: 'default' },
      attempted: new Set(['claude-code:opus']),
    }
    expect(fallbackRowState(row('claude-code', 'opus'), context)).toEqual({ state: 'current' })
    expect(fallbackRowState(row('claude-code', 'opus', 'default'), context)).toEqual({ state: 'current' })
  })

  it('comes to one reason when none can take over', () => {
    const why = (...rows: Parameters<typeof noFallbackOf>[0][number]['state'][]) =>
      noFallbackOf(rows.map((state) => ({ state })))
    expect(why('current', 'ready', 'limited')).toBeNull()
    expect(why()).toBe('empty')
    expect(why('current')).toBe('empty')
    expect(why('current', 'limited', 'signed-out')).toBe('limited')
    expect(why('current', 'subscription', 'subscription')).toBe('subscription')
    expect(why('current', 'signed-out')).toBe('signed-out')
    expect(why('off')).toBe('off')
    expect(why('unavailable')).toBe('unavailable')
    expect(why('off', 'subscription')).toBe('mixed')
  })
})
