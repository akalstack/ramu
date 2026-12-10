import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

vi.mock('../src/ipc', () => ({ invoke: vi.fn(), ramu: {} }))
vi.mock('@/components/app-toaster', () => ({ notify: vi.fn() }))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
const { PairingCode } = await import('../src/settings/PairingRequestDialog')

it('draws the pairing code a character to a cell, in its groups, and reads it whole to screen readers', () => {
  const html = renderToStaticMarkup(createElement(PairingCode, { code: 'AB3D7-K9QX2' }))
  expect(html).toContain('<span class="sr-only">AB3D7-K9QX2</span>')
  const groups = html.match(/<span class="flex gap-1" aria-hidden="true">/g) ?? []
  expect(groups).toHaveLength(2)
  const cells = [...html.matchAll(/font-semibold">([^<]+)<\/span>/g)].map((match) => match[1])
  expect(cells.join('')).toBe('AB3D7K9QX2')
})
