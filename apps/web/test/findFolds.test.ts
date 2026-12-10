import { expect, it } from 'vitest'
import { foldHolds, UNFOLD_EVENT, unfoldAround } from '../src/chat/unfold'

it('finds the words a fold shows anywhere in its data, ignoring case', () => {
  const tool = {
    name: 'Bash',
    input: { command: 'pnpm test' },
    content: [{ type: 'text', text: 'FAIL src/Bakery.test.ts' }],
  }
  expect(foldHolds([tool, new Map([['t1', { summary: 'exit 1' }]])], 'bakery')).toBe(true)
  expect(foldHolds([tool, new Map([['t1', { summary: 'exit 1' }]])], 'exit 1')).toBe(true)
  expect(foldHolds(tool, 'croissant')).toBe(false)
  expect(foldHolds(tool, '')).toBe(false)
  expect(foldHolds(null, 'bakery')).toBe(false)
})

it('keeps a fold too large to look through, so Find searches what it draws', () => {
  const lines = Array.from({ length: 6000 }, (_, i) => `line ${i}`)
  expect(foldHolds(lines, 'croissant')).toBe(true)
})

type FakeElement = {
  attributes: Record<string, string>
  parentElement: FakeElement | null
  heard: string[]
  getAttribute(name: string): string | null
  hasAttribute(name: string): boolean
  dispatchEvent(event: Event): boolean
}

const element = (attributes: Record<string, string>, parent: FakeElement | null, log: string[], name: string) => {
  const node: FakeElement = {
    attributes,
    parentElement: parent,
    heard: [],
    getAttribute: (key) => attributes[key] ?? null,
    hasAttribute: (key) => key in attributes,
    dispatchEvent: (event) => {
      log.push(`${name}:${event.type}`)
      return true
    },
  }
  return node
}

it('opens every fold around a match, outermost first, each the way it listens', () => {
  const log: string[] = []
  const summary = element({ hidden: 'until-found' }, null, log, 'summary')
  const group = element({ hidden: 'until-found' }, summary, log, 'group')
  const open = element({}, group, log, 'open')
  const message = element({ 'data-folded': 'true' }, open, log, 'message')
  const text = element({}, message, log, 'text')
  expect(unfoldAround(text as unknown as Element)).toBe(true)
  expect(log).toEqual(['summary:beforematch', 'group:beforematch', `message:${UNFOLD_EVENT}`])
})

it('says when a match was in no fold, so it is shown at once', () => {
  const log: string[] = []
  expect(unfoldAround(element({}, element({}, null, log, 'row'), log, 'text') as unknown as Element)).toBe(false)
  expect(unfoldAround(null)).toBe(false)
  expect(log).toEqual([])
})
