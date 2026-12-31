// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ invoke: vi.fn(), answers: {} as Record<string, unknown> }))
vi.mock('../src/ipc', () => ({ ramu: { invoke: state.invoke }, invokeOn: state.invoke }))
vi.mock('../src/lib/VirtualList', () => ({
  VirtualList: ({ items, renderItem }: { items: object[]; renderItem(item: object): object }) =>
    createElement(
      'div',
      null,
      ...items.map((item, index) => createElement('div', { key: index }, renderItem(item) as never)),
    ),
}))
vi.mock('../src/Menu', () => ({
  Dropdown: ({
    label,
    value,
    options,
    onChange,
  }: {
    label: string
    value: string
    options: { value: string; label: string }[]
    onChange(value: string): void
  }) =>
    createElement(
      'select',
      { 'aria-label': label, value, onChange: (event: { target: { value: string } }) => onChange(event.target.value) },
      ...options.map((option) => createElement('option', { key: option.value, value: option.value }, option.label)),
    ),
}))
import { BrowserImportWizard } from '../src/settings/BrowserImportWizard'

const profile = (id: string, name: string, builtin = false) => ({
  id,
  name,
  builtin,
  temporary: id === 'temporary',
  createdAt: null,
})
const existing = [profile('default', 'Default', true), profile('temporary', 'Temporary', true), profile('work', 'Work')]
const onKept = vi.fn()

const open = async (newTabs: string) => {
  render(
    createElement(BrowserImportWizard, {
      hostId: 'local',
      source: { id: 'firefox', name: 'Firefox', installed: true, supported: true },
      existing,
      newTabs,
      onClose() {},
      onChanged() {},
      onKept,
    }),
  )
  fireEvent.click(await screen.findByText('Personal'))
  return (await screen.findByLabelText('Import into')) as HTMLSelectElement
}
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
const calls = (method: string) => state.invoke.mock.calls.filter(([called]) => called === `browser.import.${method}`)

beforeEach(() => {
  onKept.mockReset()
  state.answers = {
    'browser.import.profiles': [{ id: 'p', name: 'Personal' }],
    'browser.import.inspect': {
      token: 'token',
      domains: [
        { domain: 'a.test', cookies: 2 },
        { domain: 'b.test', cookies: 3 },
      ],
    },
    'browser.import.check': { held: 9, adds: 3, taken: [{ domain: 'a.test', held: 4, copies: 2 }] },
    'browser.import.run': {
      profileId: 'work',
      name: 'Work',
      saved: true,
      result: { imported: 3, skipped: [], failed: 0, kept: 1 },
    },
  }
  state.invoke.mockReset().mockImplementation(async (method: string) => state.answers[method])
})
afterEach(cleanup)

it('starts at the profile new tabs use, and never offers Temporary', async () => {
  const into = await open('work')
  expect(into.value).toBe('work')
  expect([...into.options].map((option) => option.text)).toEqual(['Default', 'Work', 'New profile'])
  cleanup()
  expect((await open('temporary')).value).toBe('')
})

it('keeps the sign-in a profile has unless Replace is ticked, and uses the profile afterwards', async () => {
  await open('work')
  fireEvent.click(screen.getByText('Select all'))
  fireEvent.click(button('Review'))
  await screen.findByText('Agents using this profile can open these websites signed in as you.', { exact: false })
  const replace = screen.getByLabelText('Replace a.test') as HTMLInputElement
  expect(replace.checked).toBe(false)
  fireEvent.click(button('Import sessions'))
  await screen.findByText('1 websites kept the cookies this profile already had.')
  expect(calls('run')[0]!.slice(2)).toEqual(['token', ['a.test', 'b.test'], { profileId: 'work', replace: [] }])
  // Nothing waits to be kept: the sign-ins are in the profile already.
  expect(screen.queryByText('Discard')).toBeNull()
  fireEvent.click(button('Done'))
  await waitFor(() => expect(onKept).toHaveBeenCalledWith({ id: 'work', name: 'Work' }))
  expect(calls('keep')).toEqual([])
})

it('says when it does not fit, and imports nothing then', async () => {
  state.answers['browser.import.check'] = { held: 3299, adds: 3, taken: [{ domain: 'a.test', held: 4, copies: 2 }] }
  await open('default')
  fireEvent.click(screen.getByText('Select all'))
  fireEvent.click(button('Review'))
  await screen.findByText(/would have 3302, but one profile keeps about 3300/)
  expect(button('Import sessions').disabled).toBe(true)
  // Two fewer cookies once a.test is replaced: exactly what fits.
  fireEvent.click(screen.getByLabelText('Replace a.test'))
  expect(button('Import sessions').disabled).toBe(false)
})

it('still makes a new profile, which stays hidden until it is kept', async () => {
  state.answers['browser.import.run'] = {
    profileId: 'new',
    name: 'Mine',
    result: { imported: 5, skipped: [], failed: 0 },
  }
  const into = await open('default')
  fireEvent.change(into, { target: { value: '' } })
  fireEvent.change(screen.getByLabelText('New profile name'), { target: { value: 'Mine' } })
  fireEvent.click(screen.getByText('Select all'))
  fireEvent.click(button('Review'))
  fireEvent.click(await screen.findByRole('button', { name: 'Import sessions' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Keep profile' }))
  await waitFor(() => expect(onKept).toHaveBeenCalledWith({ id: 'new', name: 'Mine' }))
  expect(calls('check')).toEqual([])
  expect(calls('run')[0]![4]).toBe('Mine')
  expect(calls('keep')).toHaveLength(1)
})
