// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { Dropdown, Menu, type MenuEntry } from '../src/Menu'

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})
afterEach(cleanup)

const repositories = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ value: `p${index}`, label: `Repo-${index}` }))
const dropdown = (count: number, more: { value?: string; plain?: boolean } = {}) => {
  const onChange = vi.fn()
  const options = [{ value: '', label: 'No repository' }, ...repositories(count)]
  render(createElement(Dropdown, { label: 'Repository', value: '', options, onChange, ...more }))
  fireEvent.click(screen.getByLabelText('Repository'))
  return onChange
}
const names = () => screen.getAllByRole('option').map((option) => option.textContent)

it('gives a dropdown a search field once its list is long, and leaves short and fixed ones plain', async () => {
  dropdown(7)
  const field = await screen.findByPlaceholderText('Search…')
  await waitFor(() => expect(document.activeElement).toBe(field))
  expect(names()[0]).toBe('No repository')
  cleanup()
  dropdown(6)
  expect(screen.queryByPlaceholderText('Search…')).toBeNull()
  cleanup()
  dropdown(20, { plain: true })
  expect(screen.queryByPlaceholderText('Search…')).toBeNull()
})

it('finds a dropdown choice anywhere in its name, picks it with Enter and says when nothing matches', async () => {
  const onChange = dropdown(9, { value: 'p4' })
  const field = await screen.findByPlaceholderText('Search…')
  expect(screen.getByRole('option', { name: 'Repo-4' }).getAttribute('data-checked')).toBe('true')
  fireEvent.change(field, { target: { value: 'nowhere' } })
  expect(screen.getByText('No matches')).toBeTruthy()
  fireEvent.change(field, { target: { value: 'PO-7' } })
  expect(names()).toEqual(['Repo-7'])
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(onChange).toHaveBeenCalledExactlyOnceWith('p7')
})

const choices = (count: number, onSelect: (key: string) => void = () => {}): MenuEntry[] =>
  Array.from({ length: count }, (_, index) => ({
    key: `h${index}`,
    // A drawn label is found by its words.
    label: createElement('span', null, createElement('b', null, `Host-${index}`)),
    selected: index === 2,
    onSelect: () => onSelect(`h${index}`),
  }))
const menu = (items: MenuEntry[]) => {
  render(createElement(Menu, { label: 'Host', icon: null, items }))
  fireEvent.click(screen.getByRole('button', { name: 'Host' }))
  return screen.findByRole('menu')
}

it('searches a menu with a long list to pick from, by keyboard, and brings its actions back when emptied', async () => {
  const picked = vi.fn()
  await menu([
    ...choices(8, picked),
    { key: 'sep', separator: true },
    { key: 'manage', label: 'Manage hosts…', onSelect: () => picked('manage') },
  ])
  const field = screen.getByPlaceholderText('Search…')
  await waitFor(() => expect(document.activeElement).toBe(field))
  fireEvent.change(field, { target: { value: 'ST-5' } })
  expect(screen.getAllByRole('menuitemradio').map((row) => row.textContent)).toEqual(['Host-5'])
  expect(screen.queryByText('Manage hosts…')).toBeNull()
  fireEvent.change(field, { target: { value: 'zzz' } })
  expect(screen.getByText('No matches')).toBeTruthy()
  fireEvent.change(field, { target: { value: '' } })
  expect(screen.getByText('Manage hosts…')).toBeTruthy()
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  expect(document.activeElement?.textContent).toBe('Host-2')
  // A letter typed on a row goes on in the field.
  fireEvent.keyDown(document.activeElement!, { key: 'h' })
  expect(document.activeElement).toBe(field)
  fireEvent.change(field, { target: { value: 'host-6' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(picked).toHaveBeenCalledExactlyOnceWith('h6')
})

it('closes a searched menu with Escape', async () => {
  await menu(choices(9))
  const field = screen.getByPlaceholderText('Search…')
  fireEvent.keyDown(field, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
})

it('leaves a menu of actions, short choices or several short sets without a search', async () => {
  const action = (key: string): MenuEntry => ({ key, label: key, onSelect: () => {} })
  const opened = await menu([
    ...Array.from({ length: 12 }, (_, index) => action(`Action ${index}`)),
    { key: 's1', separator: true },
    ...choices(5),
    { key: 's2', separator: true },
    ...choices(5).map((entry) => ({ ...entry, key: `again-${entry.key}` })),
  ])
  expect(within(opened).queryByPlaceholderText('Search…')).toBeNull()
})
