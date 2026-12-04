import { expect, it } from 'vitest'
import { clearDraftDestination, draftDestination, rememberDraftDestination } from '../src/startProject'

it('keeps the draft destination until the draft is sent', () => {
  const data = new Map<string, string>()
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  }
  expect(draftDestination(storage)).toBeNull()
  rememberDraftDestination('b', storage)
  expect(draftDestination(storage)).toBe('b')
  clearDraftDestination(storage)
  expect(draftDestination(storage)).toBeNull()
})
