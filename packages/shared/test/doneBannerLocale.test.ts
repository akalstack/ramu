import { expect, it } from 'vitest'
import { indonesian } from '../src/locales/id'

it('translates the done banner copy, keeping its time placeholder', () => {
  expect(indonesian['Done · {time}']).toBe('Selesai · {time}')
  expect(indonesian['Reopen']).toBeTruthy()
})
