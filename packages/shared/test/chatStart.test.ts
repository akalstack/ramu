import { expect, it } from 'vitest'
import { chatGreeting } from '../src/chat/chatStart'

const t = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (_all, key: string) => String(values[key]))

it('greets for the time of day', () => {
  expect([0, 4, 5, 11, 12, 17, 18, 23].map((hour) => chatGreeting(hour, t))).toEqual([
    'Good evening',
    'Good evening',
    'Good morning',
    'Good morning',
    'Good afternoon',
    'Good afternoon',
    'Good evening',
    'Good evening',
  ])
})
