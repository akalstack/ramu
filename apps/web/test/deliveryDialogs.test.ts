import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values?: Record<string, string | number>) =>
    text.replace(/\{(\d+)\}/g, (_, index: string) => String(values?.[index] ?? '')),
}))
vi.mock('../src/ipc', () => ({ invokerFor: () => vi.fn() }))
vi.mock('../src/live/ShipSection', () => ({ ShipSection: () => null }))
import { DeliveryChip, deliveryLabel } from '../src/live/DeliveryDialogs'

it('says where a thread waits to land on main, or that it is landing', () => {
  expect(deliveryLabel({ position: 3, state: 'queued' })).toBe('In line to merge: 3')
  expect(deliveryLabel({ position: 1, state: 'landing' })).toBe('Landing on main')
  expect(renderToStaticMarkup(createElement(DeliveryChip, { place: { position: 2, state: 'queued' } }))).toContain(
    'In line to merge: 2',
  )
})
