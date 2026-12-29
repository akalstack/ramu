// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react'
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentProvider, AgentSettings, UsageReading } from '@ramu/shared/types'
import { relevantUsage, providerUsage } from '@ramu/shared/usage/presentation'
import type { HostLogins } from '@ramu/shared/usageAcrossHosts'

const place = vi.hoisted(() => ({ host: 'here' }))
vi.mock('../src/workspace/HostProvider', async () => {
  const { createContext, useContext } = await import('react')
  const Host = createContext(place.host)
  return { useHost: () => ({ id: useContext(Host) }), Host }
})
vi.mock('../src/navigation/SectionLayout', () => ({ useSectionActive: () => true }))
const { ReportShownModel, useShownModels } = await import('../src/models/shownModel')
const { Host } = (await import('../src/workspace/HostProvider')) as unknown as {
  Host: React.Context<string>
}
const { BesideChat } = await import('../src/workspace/summaryPane')
const { PaneShown } = await import('../src/workspace/paneShown')
const { barsWithRoom, usageBars } = await import('../src/settings/usageBars')

const reading = (
  provider: AgentProvider,
  accountId: string,
  usedPercent: number,
  more: Partial<UsageReading> = {},
): UsageReading => ({ provider, accountId, window: 'weekly', usedPercent, status: 'ok', updatedAt: 1, ...more })
const host = (hostId: string, readings: UsageReading[], keys: Record<string, string> = {}): HostLogins => ({
  hostId,
  host: hostId,
  readings,
  emails: {},
  accountKeys: { 'claude-code': keys },
  config: { 'claude-code': { accounts: [{ id: 'work' }, { id: 'spare' }] } } as HostLogins['config'],
})
const here = host('here', [
  reading('claude-code', 'default', 10),
  reading('claude-code', 'default', 70, { scope: 'Opus' }),
  reading('claude-code', 'work', 36),
  reading('codex', 'default', 0),
])
const limits = {
  model: (readings: UsageReading[], provider: AgentProvider, model: string) =>
    relevantUsage(readings, { provider, model }),
  provider: (readings: readonly UsageReading[], provider: AgentProvider) =>
    providerUsage(readings, provider, ['claude-sonnet-5-5']),
}

type Pane = { hostId?: string; accountId?: string; model?: string; provider?: AgentProvider }
let models: ReturnType<typeof useShownModels> = []
function Seen() {
  models = useShownModels()
  return null
}
const pane = (name: 'main' | 'beside', { hostId = 'here', ...settings }: Pane, shown = true): ReactNode =>
  createElement(
    Host.Provider,
    { key: name, value: hostId },
    createElement(
      BesideChat.Provider,
      { value: name === 'beside' ? ({ host: hostId, taskId: 't' } as never) : null },
      createElement(
        PaneShown.Provider,
        { value: shown },
        createElement(ReportShownModel, {
          settings: { provider: 'claude-code', model: 'claude-sonnet-5-5', ...settings } as AgentSettings,
        }),
      ),
    ),
  )
const openPanes = (...panes: ReactNode[]) => createElement('div', null, createElement(Seen, { key: 'seen' }), ...panes)
const bars = (hosts = [here]) =>
  usageBars({
    order: ['claude-code', 'codex'],
    shown: models,
    hosts,
    selected: here.readings.filter((entry) => entry.accountId === 'default'),
    limits,
  }).map((bar) => [bar.provider, bar.login?.accountId ?? null, bar.peak.usedPercent, bar.marked])
afterEach(cleanup)

/** What the meter shows with both panes open, however they came to be: the same each time. */
function inEveryOrder(main: Pane, beside: Pane, hosts?: HostLogins[]) {
  const results = [
    [pane('main', main)],
    [pane('beside', beside)],
    [pane('main', main), pane('beside', beside, false)],
    [pane('main', main, false), pane('beside', beside)],
  ].map((first) => {
    const view = render(openPanes(...first))
    view.rerender(openPanes(pane('main', main), pane('beside', beside)))
    const result = bars(hosts)
    view.unmount()
    return result
  })
  for (const result of results) expect(result).toEqual(results[0])
  return results[0]
}

it('shows two logins of a provider as two marked bars, the main pane first, in any order of opening', () => {
  expect(inEveryOrder({ accountId: 'work' }, { accountId: 'default' })).toEqual([
    ['claude-code', 'work', 36, true],
    ['claude-code', 'default', 10, true],
    ['codex', null, 0, false],
  ])
  expect(inEveryOrder({ accountId: 'default' }, { accountId: 'work' })?.map((bar) => bar[1])).toEqual([
    'default',
    'work',
    null,
  ])
})

it('goes back to the other pane when one closes, from either side', () => {
  const main = pane('main', { accountId: 'work' })
  const beside = pane('beside', { accountId: 'default' })
  const view = render(openPanes(main, beside))
  view.rerender(openPanes(main))
  expect(bars()[0]).toEqual(['claude-code', 'work', 36, false])
  view.rerender(openPanes(main, beside))
  view.rerender(openPanes(beside))
  expect(bars()[0]).toEqual(['claude-code', 'default', 10, false])
  view.rerender(openPanes())
  expect(bars()).toEqual([
    ['claude-code', null, 10, false],
    ['codex', null, 0, false],
  ])
})

it('shows one login once, at the limit closest to running out for either model', () => {
  const opus = { accountId: 'default', model: 'claude-opus-5-5' }
  const sonnet = { accountId: 'default', model: 'claude-sonnet-5-5' }
  const one = [
    ['claude-code', 'default', 70, false],
    ['codex', null, 0, false],
  ]
  expect(inEveryOrder(opus, sonnet)).toEqual(one)
  expect(inEveryOrder(sonnet, opus)).toEqual(one)
  expect(inEveryOrder(sonnet, sonnet)?.[0]).toEqual(['claude-code', 'default', 10, false])
})

it('keeps every provider in its place when the panes use different ones', () => {
  expect(inEveryOrder({ provider: 'codex', model: 'gpt' }, { accountId: 'work' })).toEqual([
    ['claude-code', 'work', 36, false],
    ['codex', 'default', 0, false],
  ])
})

it('reads a login on another host from that host, and one signed in on both as one bar', () => {
  const there = host('there', [reading('claude-code', 'default', 90)])
  expect(inEveryOrder({}, { hostId: 'there' }, [here, there])?.slice(0, 2)).toEqual([
    ['claude-code', 'default', 10, true],
    ['claude-code', 'default', 90, true],
  ])
  const keyed = [
    host('here', [reading('claude-code', 'default', 10)], { default: 'same' }),
    host('there', [reading('claude-code', 'work', 12, { updatedAt: 2 })], { work: 'same' }),
  ]
  expect(inEveryOrder({}, { hostId: 'there', accountId: 'work' }, keyed)).toEqual([
    ['claude-code', 'default', 12, false],
    ['codex', null, 0, false],
  ])
})

it('makes room with whole bars, never those on screen, and says when even those are too wide', () => {
  const bar = (onScreen: boolean) => ({ width: 100, onScreen })
  const three = [bar(false), bar(true), bar(false)]
  expect(barsWithRoom(three, 324, 12)).toEqual({ kept: [true, true, true], tight: false })
  expect(barsWithRoom(three, 323, 12)).toEqual({ kept: [true, true, false], tight: false })
  expect(barsWithRoom(three, 211, 12)).toEqual({ kept: [false, true, false], tight: false })
  expect(barsWithRoom(three, 99, 12)).toEqual({ kept: [false, true, false], tight: true })
})
