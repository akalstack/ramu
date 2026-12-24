// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { ChangesHeader } from '../src/changes/ChangesHeader'

afterEach(cleanup)

const show = (width: number) => {
  const onSearch = vi.fn()
  const onRefresh = vi.fn()
  render(
    createElement(ChangesHeader, {
      scope: 'uncommitted',
      scopes: [{ id: 'uncommitted', label: 'Uncommitted', counts: { added: 12, removed: 0 } }],
      onScope: vi.fn(),
      branch: 'main',
      base: null,
      bases: [],
      onBase: vi.fn(),
      more: [{ key: 'fetch', label: 'Fetch' }],
      git: [{ key: 'commit', label: 'Commit…' }],
      onSearch,
      onRefresh,
      inlineOnly: false,
      width,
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
  expect(screen.getByRole('button', { name: 'Changes shown' }).textContent).toBe('Uncommitted+12')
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
