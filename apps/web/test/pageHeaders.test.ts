// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HostPicker, hostPlaceName, type HostChoice } from '../src/components/host-picker'
import { ChipMenu } from '../src/components/chip-menu'
import {
  DetailHeader,
  HeaderFact,
  PageHeader,
  RefreshButton,
  ServiceLink,
  ToolbarFilter,
} from '../src/components/page-header'

afterEach(cleanup)

const host = (id: string, name: string, status: HostChoice['status'] = 'connected'): HostChoice => ({
  id,
  name,
  status,
})
const picker = (hosts: HostChoice[], every?: string, value = hosts[0]?.id ?? '') =>
  createElement(HostPicker, { hosts, value, label: 'Host', every, onChange: vi.fn() })

describe('the host a header names', () => {
  it('is plain text with one host, so it does not look like something to press', () => {
    render(picker([host('mini', 'Mini')]))
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('Mini')).toBeTruthy()
  })

  it('is a menu button at the same height with several', () => {
    const { container } = render(picker([host('mini', 'Mini')]))
    const label = container.querySelector('[data-host-label]')!
    cleanup()
    render(picker([host('mini', 'Mini'), host('laptop', 'Laptop')]))
    const button = screen.getByRole('button', { name: 'Host' })
    expect(button.textContent).toBe('Mini')
    for (const shared of ['h-7', 'max-w-[200px]', 'min-w-0', 'gap-1.5']) {
      expect(label.classList.contains(shared)).toBe(true)
      expect(button.classList.contains(shared)).toBe(true)
    }
  })

  it('offers every host at once where a page allows it, even with one host', () => {
    render(picker([host('mini', 'Mini')], 'Every host', ''))
    expect(screen.getByRole('button', { name: 'Host' }).textContent).toBe('Every host')
  })

  it('calls this computer by that name and an unknown one another host', () => {
    expect(hostPlaceName('local', 'Work laptop')).toBe('This computer')
    expect(hostPlaceName('mini', 'Mini')).toBe('Mini')
    expect(hostPlaceName('gone')).toBe('another host')
  })
})

describe('headers', () => {
  it('names the page once and the chosen item one level below it', () => {
    render(
      createElement(
        'div',
        null,
        createElement(PageHeader, { title: 'Issues' }),
        createElement(DetailHeader, {
          title: 'Fix the header',
          actions: createElement(ServiceLink, { href: 'https://example.com/1', label: 'Open on GitHub' }),
        }),
      ),
    )
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Issues')
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Fix the header')
    expect(screen.getByRole('link', { name: 'Open on GitHub' }).getAttribute('href')).toBe('https://example.com/1')
  })
})

describe('toolbar controls', () => {
  const filter = (value: string, onClear = vi.fn()) =>
    createElement(ToolbarFilter, {
      chosen: value !== 'all',
      clearLabel: 'Clear project filter',
      onClear,
      children: createElement(ChipMenu, {
        label: 'Project',
        value,
        onChange: vi.fn(),
        options: [
          { value: 'all', label: 'All projects' },
          { value: 'long', label: 'bop-specification' },
        ],
      }),
    })

  it('clears a filter from inside it and keeps the keyboard on it', () => {
    const onClear = vi.fn()
    const view = render(filter('all', onClear))
    expect(screen.queryByRole('button', { name: 'Clear project filter' })).toBeNull()
    view.rerender(filter('long', onClear))
    const trigger = screen.getByRole('button', { name: 'Project: bop-specification' })
    fireEvent.click(screen.getByRole('button', { name: 'Clear project filter' }))
    expect(onClear).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(trigger)
  })

  it('reads and refreshes a list with one button', () => {
    const onClick = vi.fn()
    render(createElement(RefreshButton, { label: 'Refresh issues', updatedAt: Date.now(), busy: false, onClick }))
    const button = screen.getByRole('button')
    expect(button.textContent).toMatch(/^Updated /)
    expect(button.getAttribute('aria-label')).toBe(`Refresh issues · ${button.textContent}`)
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledOnce()
  })
})

// Pages drew their own title, toolbar and host mark, and each came out a little different.
describe('pages use the shared header pieces', () => {
  const SRC = join(import.meta.dirname, '../src')
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.tsx'))
    .map((path) => ({ path, text: readFileSync(join(SRC, path), 'utf8') }))
  const using = (pattern: RegExp) =>
    files.filter(({ text }) => pattern.test(text)).map(({ path }) => relative('.', path))
  const pages = files.filter(({ text }) => text.includes('<PageHeader'))

  it('leaves page titles, detail titles and list toolbars to them', () => {
    expect(pages.length).toBeGreaterThanOrEqual(8)
    for (const { path, text } of pages) {
      expect(text, path).not.toMatch(/<h1\b/)
      expect(text, path).not.toMatch(/text-heading|--font-heading/)
      expect(text, path).not.toMatch(/h-11[^"]*border-b/)
    }
  })

  it('leaves clearing a filter and refreshing a list to them', () => {
    for (const { path, text } of pages) {
      expect(text, path).not.toMatch(/aria-label=\{t\('(Clear [^']*filter|Refresh [^']*)'/)
    }
  })

  it('keeps the arrow-out mark for leaving Ramu, never for a thread', () => {
    expect(using(/SquareArrowOutUpRight/)).toEqual([])
    expect(using(/<ExternalLink[^>]*>\s*\{t\('(Open|Start) (in )?thread'\)\}/)).toEqual([])
  })
})

it('keeps a separator with the fact before it, so no wrapped line starts with a dot', () => {
  render(
    createElement(
      'div',
      null,
      createElement(HeaderFact, { more: true, key: 'first', children: 'main' }),
      createElement(HeaderFact, { key: 'last', children: '3 files' }),
    ),
  )
  expect(screen.getByText('main').textContent).toBe('main·')
  expect(screen.getByText('3 files').textContent).toBe('3 files')
})
