// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { createElement } from 'react'
import { expect, it, vi } from 'vitest'

const menus = vi.hoisted(() => ({ items: [] as { key: string; disabled?: boolean }[] }))
vi.mock('../src/Menu', () => ({
  useContextMenu: (_label: string, items: { key: string; disabled?: boolean }[]) => {
    menus.items = items
    return { open: vi.fn(), openBelow: vi.fn(), onContextMenu: vi.fn(), menu: null }
  },
}))
import { BrowserTabChip } from '../src/views/BrowserTabChip'

const external = (canOpen: boolean) => {
  render(
    createElement(BrowserTabChip, {
      tab: { id: 'tab', hostId: 'server', threadId: 't', url: 'http://localhost:3000/', title: 'App' } as never,
      index: 0,
      count: 1,
      active: true,
      disabled: false,
      actions: { canOpenExternal: () => canOpen } as never,
    }),
  )
  return menus.items.find((item) => item.key === 'external')
}

it('does not offer this computer’s browser for a page only the host can reach', () => {
  expect(external(false)?.disabled).toBe(true)
  expect(external(true)?.disabled).toBe(false)
})
