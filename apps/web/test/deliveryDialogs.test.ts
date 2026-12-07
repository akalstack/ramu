import { expect, it, vi } from 'vitest'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values?: Record<string, unknown>) =>
    text.replace(/\{(\d+)\}/g, (_, index: string) => {
      const value = values?.[index]
      return typeof value === 'object' && value ? `#${(value as { ordinal: number }).ordinal}` : String(value ?? '')
    }),
}))
vi.mock('../src/ipc', () => ({ invokerFor: () => vi.fn() }))
vi.mock('../src/live/ShipSection', () => ({ ShipSection: () => null }))
import { deliveryLabel } from '../src/live/DeliveryDialogs'

it('says where a thread waits in its repository’s line to deliver, or the step under way', () => {
  expect(deliveryLabel({ position: 3, state: 'queued' })).toBe('In line to deliver · #3')
  expect(deliveryLabel({ position: 1, state: 'landing', step: 'checking' })).toBe('Delivering · running checks')
  expect(deliveryLabel({ position: 1, state: 'landing' })).toBe('Delivering')
})
