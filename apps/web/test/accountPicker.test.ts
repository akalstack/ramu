// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type UsageReading } from '@ramu/shared/types'
import { AccountList, AccountRow, useLoginChoices } from '../src/models/AccountPicker'

const reading = (accountId: string, over: Partial<UsageReading> = {}): UsageReading => ({
  provider: 'claude-code',
  accountId,
  window: 'weekly',
  usedPercent: 58,
  status: 'ok',
  updatedAt: Date.now(),
  resetsAt: Date.now() + 3 * 86_400_000,
  ...over,
})
const state = vi.hoisted(() => ({ readings: [] as UsageReading[] }))
const account = (id: string) => ({ id, label: id, binary: '' })

vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({
    preferences: {
      providerBinaries: { 'claude-code': { binary: '', accounts: ['told', 'work', 'key'].map(account) } },
    },
  }),
}))
vi.mock('../src/settings/Usage', () => ({
  toneBar: { ok: 'tone-ok', warn: 'tone-warn', bad: 'tone-bad' },
  useAccountLogins: () => ({}),
  useAccountUsage: () => state.readings,
}))
vi.mock('../src/settings/modelLimits', () => ({
  useModelLimits: () => ({ resolve: (_provider: string, model: string) => model }),
}))
vi.mock('../src/settings/accountNames', () => ({
  AccountNamesToggle: () => null,
  useAccountLabel: () => (_provider: string, id: string) => id,
  useAccountNamesShown: () => true,
}))
vi.mock('../src/models/LoginBadge', () => ({ LoginBadge: () => null }))
vi.mock('../src/usage/showUsage', () => ({ showUsage: vi.fn() }))

afterEach(cleanup)

const settings = { ...DEFAULT_AGENT_SETTINGS, provider: 'claude-code' as const, model: 'opus', accountId: 'work' }
function Picker({ closed = false }: { closed?: boolean }) {
  const choices = useLoginChoices(settings)!
  return closed
    ? createElement(AccountRow, { choices, disabled: false, onOpen: () => {} })
    : createElement(AccountList, { settings, choices, onChange: () => {}, onDone: () => {} })
}
const fill = (row: HTMLElement) => row.querySelector<HTMLElement>('[class*="tone-"]')

it('shows each login’s room and reset over a thin bar, with those at their limit last', () => {
  state.readings = [
    reading('default', { usedPercent: 100, status: 'limited' }),
    reading('told', { usedPercent: 100, status: 'limited', source: 'notice' }),
    reading('work'),
  ]
  render(createElement(Picker))
  const rows = screen.getAllByRole('menuitemradio')
  expect(rows.map((row) => row.textContent)).toEqual([
    expect.stringMatching(/^work42% weekly left · resets \w{3}\s.*57% of the window passed$/),
    'key',
    expect.stringMatching(/^defaultWeekly limit reached · resets \w{3}\s/),
    expect.stringMatching(/^toldWeekly limit reached · resets \w{3}\s/),
  ])
  expect(fill(rows[0]!)!.style.width).toBe('42%')
  expect(fill(rows[0]!)!.closest('[aria-hidden="true"]')).not.toBeNull()
  // Three of the seven days are left; a login at its limit has nothing to pace.
  const mark = (row: HTMLElement) => fill(row)!.parentElement!.querySelector<HTMLElement>('.bg-foreground')
  expect(mark(rows[0]!)!.style.left).toContain('42.8')
  expect(mark(rows[2]!)).toBeNull()
  expect(fill(rows[2]!)!.style.width).toBe('0%')
  expect(fill(rows[2]!)!.className).toContain('tone-bad')
  // A login billed by key and a limit known only from a notice have no measured percentage.
  expect(fill(rows[1]!)).toBeNull()
  expect(fill(rows[3]!)).toBeNull()
})

it('gives the closed row the line, read out once, and no bar', () => {
  state.readings = [reading('work')]
  render(createElement(Picker, { closed: true }))
  const row = screen.getByRole('button', { name: /^Account · work · 42% weekly left · resets / })
  expect(row.textContent).toMatch(/^work42% weekly left · resets /)
  expect(fill(row)).toBeNull()
})
