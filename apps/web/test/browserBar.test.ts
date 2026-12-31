// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement, createRef, useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { AddressField, BarMenu, type ToolItem } from '../src/views/BrowserBar'
import { ADDRESS_MIN, addressRoom, barLayout, restingAddress, type Bar } from '../src/lib/browserBar'
import { PANEL_MIN } from '../src/workspace/paneSizes'

vi.mock('../src/i18n', async (original) => ({
  ...(await original<typeof import('../src/i18n')>()),
  useLanguage() {},
  t: (text: string, values?: Record<string, string>) => text.replace('{0}', values?.[0] ?? ''),
}))
afterEach(cleanup)

const OTHER_HOST: Bar = {
  host: true,
  tools: ['forward', 'reload', 'keys', 'upload', 'downloads', 'newTab', 'close'],
}
const THIS_HOST: Bar = {
  host: false,
  tools: ['forward', 'reload', 'downloads', 'pick', 'external', 'newTab', 'close'],
}

it('keeps the address readable and half of the bar at every width of a panel, whoever has the page', () => {
  for (const bar of [OTHER_HOST, THIS_HOST])
    for (let width = 420; width <= 1600; width += 10) {
      const { field, address } = addressRoom(width, bar, barLayout(width, bar))
      expect(address, `address at ${width}`).toBeGreaterThanOrEqual(ADDRESS_MIN)
      expect(field, `field at ${width}`).toBeGreaterThanOrEqual(width / 2)
    }
})

it('leaves about as much in the narrowest panel, where only Back and the menu stand beside it', () => {
  for (const bar of [OTHER_HOST, THIS_HOST]) {
    const layout = barLayout(PANEL_MIN, bar)
    const { field, address } = addressRoom(PANEL_MIN, bar, layout)
    expect(field).toBe(300)
    expect(address).toBeGreaterThanOrEqual(ADDRESS_MIN - 30)
    expect(layout.control).toBe('brief')
  }
})

it('shortens the words first, then moves the tools into the menu in their order', () => {
  const left: string[] = []
  const words: string[] = []
  for (let width = 1600; width >= PANEL_MIN; width -= 1) {
    const layout = barLayout(width, OTHER_HOST)
    if (words.at(-1) !== layout.control) words.push(layout.control)
    for (const tool of layout.menu) if (!left.includes(tool)) left.push(tool)
    if (layout.menu.size) expect(layout.control).toBe('brief')
  }
  expect(words).toEqual(['status', 'short', 'dot', 'brief'])
  expect(left).toEqual(['keys', 'upload', 'downloads', 'newTab', 'close', 'forward', 'reload'])
  expect(barLayout(1200, OTHER_HOST).hostName).toBe(true)
  expect(barLayout(700, OTHER_HOST).hostName).toBe(false)
})

it('keeps the downloads out of the menu while one runs', () => {
  for (let width = PANEL_MIN; width <= 1600; width += 10)
    expect(barLayout(width, { ...OTHER_HOST, kept: 'downloads' }).menu.has('downloads')).toBe(false)
})

it('starts an address at rest with the name of its site', () => {
  expect(restingAddress('https://www.example.com/a/b?c=1')).toBe('example.com/a/b?c=1')
  expect(restingAddress('http://localhost:5173/')).toBe('localhost:5173')
  expect(restingAddress('about:blank')).toBe('about:blank')
  expect(restingAddress('two words')).toBe('two words')
  expect(restingAddress('https://')).toBe('https://')
})

const Field = ({ host }: { host?: string }) => {
  const [value, setValue] = useState('https://www.example.com/page')
  const [field] = useState(() => createRef<HTMLInputElement>())
  return createElement(AddressField, {
    value,
    'aria-label': 'Address',
    host,
    field,
    disabled: false,
    onFocus() {},
    onBlur() {},
    onChange: (event) => setValue(event.target.value),
  })
}

it('shows and selects the whole address on focus, and keeps what is typed', () => {
  render(createElement(Field))
  const input = screen.getByLabelText<HTMLInputElement>('Address')
  expect(input.value).toBe('example.com/page')
  // A press brings the focus itself, so that it does not put the caret where it landed.
  expect(fireEvent.mouseDown(input)).toBe(false)
  expect(document.activeElement).toBe(input)
  expect(input.value).toBe('https://www.example.com/page')
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, input.value.length])
  // Once focused, a press places the caret as in any field.
  expect(fireEvent.mouseDown(input)).toBe(true)
  fireEvent.change(input, { target: { value: 'https://other.example/' } })
  expect(input.value).toBe('https://other.example/')
  fireEvent.blur(input)
  expect(input.value).toBe('other.example')
})

it('says whose browser it is, for another host only', () => {
  const { rerender } = render(createElement(Field, { host: 'MacBook' }))
  expect(screen.getByRole('img', { name: 'On MacBook' }).title).toBe('On MacBook')
  rerender(createElement(Field))
  expect(screen.queryByRole('img')).toBeNull()
})

it('opens what the bar has no room for with the keyboard', async () => {
  const reload = vi.fn()
  const tools: ToolItem[] = [
    { id: 'reload', label: 'Reload', icon: null, onSelect: reload },
    { id: 'upload', label: 'Upload a file', icon: null, disabled: true },
  ]
  render(createElement(BarMenu, { tools, anchor: createRef<HTMLSpanElement>() }))
  const more = screen.getByRole('button', { name: 'More' })
  more.focus()
  fireEvent.keyDown(more, { key: 'ArrowDown' })
  const item = await screen.findByRole('menuitem', { name: 'Reload' })
  expect(screen.getByRole('menuitem', { name: 'Upload a file' }).getAttribute('aria-disabled')).toBe('true')
  fireEvent.keyDown(item, { key: 'Enter' })
  fireEvent.click(item)
  expect(reload).toHaveBeenCalled()
})
