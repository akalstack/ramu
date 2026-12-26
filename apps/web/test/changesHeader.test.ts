// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { ChangesHeader } from '../src/changes/ChangesHeader'

afterEach(cleanup)
// The searchable list measures itself, which jsdom cannot.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}
Element.prototype.scrollIntoView ??= () => {}

const show = (width: number, given: Partial<Parameters<typeof ChangesHeader>[0]> = {}) => {
  const onSearch = vi.fn()
  const onRefresh = vi.fn()
  render(
    createElement(ChangesHeader, {
      scope: 'uncommitted',
      scopes: [{ id: 'uncommitted', label: 'Uncommitted', counts: { added: 12, removed: 0 } }],
      onScope: vi.fn(),
      branch: 'main',
      head: '1234567890',
      base: null,
      bases: [],
      onBase: vi.fn(),
      more: [{ key: 'fetch', label: 'Fetch' }],
      git: [{ key: 'commit', label: 'Commit…' }],
      onSearch,
      onRefresh,
      inlineOnly: false,
      width,
      ...given,
    }),
  )
  return { onSearch, onRefresh }
}
const openMenu = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  await screen.findByRole('menu')
}

it('keeps what is compared, search and Git in the row, and every other action in the menu', async () => {
  const { onSearch, onRefresh } = show(900)
  expect(screen.getByRole('button', { name: 'Changes shown' }).textContent).toBe('Uncommitted')
  expect(screen.getByRole('button', { name: 'Git · main' }).textContent).toBe('Gitmain')
  fireEvent.click(screen.getByRole('button', { name: 'Filter files' }))
  expect(onSearch).toHaveBeenCalledOnce()
  await openMenu()
  const switches = screen.getAllByRole('menuitemcheckbox').map((entry) => entry.textContent)
  expect(switches).toEqual(['Split', 'Wrap long lines', 'Collapse unchanged lines', 'Hide whitespace changes'])
  expect(screen.getAllByRole('menuitem').map((entry) => entry.textContent)).toEqual(['Refresh', 'Fetch'])
  fireEvent.click(screen.getByRole('menuitem', { name: 'Refresh' }))
  expect(onRefresh).toHaveBeenCalledOnce()
})

it('moves search into the menu where the row has no room for it', async () => {
  show(320)
  expect(screen.queryByRole('button', { name: 'Filter files' })).toBeNull()
  await openMenu()
  expect(screen.getByRole('menuitem', { name: 'Filter files' })).toBeTruthy()
})

const compare = (given: Partial<Parameters<typeof ChangesHeader>[0]> = {}, width = 900) => {
  const onBase = vi.fn()
  show(width, {
    scope: 'branch',
    scopes: [{ id: 'branch', label: 'Branch', counts: null }],
    branch: 'feat/checkout',
    base: 'origin/main',
    bases: ['origin/main', 'main', 'release'],
    onBase,
    ...given,
  })
  return { onBase, row: screen.getByRole('group', { name: 'Branches compared' }) }
}

it('names both sides of a branch comparison, in a narrow pane too, and says the branch once', () => {
  for (const width of [900, 280]) {
    const { row } = compare({}, width)
    expect(row.textContent).toContain('feat/checkout')
    expect(within(row).getByRole('button', { name: 'Compare with' }).textContent).toBe('origin/main')
    expect(screen.getByRole('button', { name: 'Git · feat/checkout' }).textContent).not.toContain('feat')
    cleanup()
  }
})

it('searches the branches to compare with, the chosen one checked', async () => {
  const { onBase, row } = compare()
  fireEvent.click(within(row).getByRole('button', { name: 'Compare with' }))
  const chosen = await screen.findByRole('option', { name: /origin\/main/ })
  expect(chosen.getAttribute('data-checked')).toBe('true')
  fireEvent.change(screen.getByPlaceholderText('Search branches…'), { target: { value: 'rel' } })
  expect(screen.getAllByRole('option')).toHaveLength(1)
  fireEvent.click(screen.getByRole('option', { name: /release/ }))
  expect(onBase).toHaveBeenCalledWith('release')
})

it('goes by the commit on a detached HEAD, and asks for a base while none is known', () => {
  const { row } = compare({ branch: null, base: null })
  expect(row.textContent).toContain('Detached at 1234567')
  expect(within(row).getByRole('button', { name: 'Compare with' }).textContent).toBe('Choose a branch')
})

it('switches the branch from its name in the comparison, and only while it can', () => {
  const onSwitchBranch = vi.fn()
  compare({ onSwitchBranch })
  fireEvent.click(screen.getByRole('button', { name: 'Switch branch · feat/checkout' }))
  expect(onSwitchBranch).toHaveBeenCalledOnce()
  cleanup()
  compare()
  expect(screen.getByRole('button', { name: 'Switch branch · feat/checkout' }).getAttribute('aria-disabled')).toBe(
    'true',
  )
})
