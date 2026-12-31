import { expect, it } from 'vitest'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
import { readNeedle } from '@ramu/shared/chat/readText'
import type { AgentEvent } from '@ramu/shared/types'
import {
  findParts,
  partMatcher,
  nearestMatch,
  placeOf,
  sameMatch,
  type FindSource,
} from '../src/views/agent/lib/transcriptFind'
import type { ToolUse } from '../src/views/agent/types'

const event = (value: object) => ({ kind: 'event', event: value as AgentEvent }) as ChatBlock
const tool = (id: string, summary: string) =>
  ({ kind: 'tool-use', toolUseId: id, name: 'Bash', summary, input: '{"secret":"walnut"}' }) as ToolUse
const calls = (...tools: ToolUse[]) => ({ kind: 'tools', tools }) as ChatBlock

function source(blocks: ChatBlock[]): FindSource {
  const order = new Map<AgentEvent, number>()
  for (const block of blocks)
    for (const item of block.kind === 'tools' ? block.tools : [block.event]) order.set(item, order.size + 1)
  return {
    blocks,
    sequences: order,
    reports: { rows: new Map(), left: new Map(), asked: new Set(), later: new Map(), older: new Map() },
    answers: (id) => (id === 'q' ? { Size: 'Typed pistachio' } : undefined),
    callLine: (call) => `ran ${call.summary}`,
    groupLine: (tools) => `ran ${tools.length} commands`,
    earlier: () => undefined,
    earlierLine: (marker) => `folded ${marker.steps} commands`,
  }
}
const found = (blocks: ChatBlock[], words: string, details = new Map<string, string>()) =>
  [...findParts(source(blocks), details)].flatMap(partMatcher(readNeedle(words)))

it('searches what people and agents wrote, thoughts, one line per call and the words on cards', () => {
  const blocks = [
    event({ kind: 'user', text: 'Bake a **walnut** cake', attachments: [{ name: 'recipe-hazelnut.pdf' }] }),
    event({ kind: 'thinking', text: 'Maybe almonds' }),
    calls(tool('a', 'pnpm bake'), tool('b', 'pnpm cool')),
    event({
      kind: 'question',
      requestId: 'q',
      questions: [{ question: 'Which size?', options: [{ label: 'Large', description: 'feeds macadamia' }] }],
    }),
    event({ kind: 'plan', entries: [{ content: 'Toast the cashews' }] }),
    event({ kind: 'threads-started', threads: [{ title: 'Peel chestnuts' }] }),
    event({ kind: 'text', text: 'See the [bak**ed** cake](https://pecan.test).' }),
  ]
  for (const words of [
    'walnut cake',
    'hazelnut',
    'almonds',
    'ran pnpm bake',
    'ran 2 commands',
    'macadamia',
    'pistachio',
    'cashews',
    'chestnuts',
    'the baked cake',
  ])
    expect([words, found(blocks, words).length]).toEqual([words, 1])
  // A link's target is not on screen.
  expect(found(blocks, 'pecan')).toEqual([])
})

it('leaves out what a call was given and printed until that call is opened, and what Ramu told the agent', () => {
  const blocks = [
    calls(tool('a', 'pnpm bake')),
    event({ kind: 'user', text: 'walnut', from: { kind: 'ramu', title: 'walnut', detail: 'walnut' } }),
  ]
  expect(found(blocks, 'walnut')).toEqual([])
  const [opened] = found(blocks, 'walnut', new Map([['a', 'secret: walnut']]))
  expect(opened?.part).toMatchObject({ area: 'detail', toolUseId: 'a' })
})

it('starts at the last match at or above what is read, and at the first when all are below', () => {
  const blocks = ['one oat', 'two', 'three oat', 'four', 'five oat'].map((text) => event({ kind: 'text', text }))
  const { sequences } = source(blocks)
  const matches = [...findParts({ ...source(blocks), sequences }, new Map())].flatMap(partMatcher('oat'))
  expect(nearestMatch(matches, sequences, 4)).toBe(1)
  expect(nearestMatch(matches, sequences, Infinity)).toBe(2)
  expect(nearestMatch(matches, sequences, 0)).toBe(0)
})

it('keeps the same match as earlier and newer messages arrive, and the one before it when it is gone', () => {
  const text = (words: string) => event({ kind: 'text', text: words })
  const first = [text('oat a'), text('oat b')]
  const order = new Map<AgentEvent, number>([
    [(first[0] as { event: AgentEvent }).event, 10],
    [(first[1] as { event: AgentEvent }).event, 11],
  ])
  const early = text('oat early')
  order.set((early as { event: AgentEvent }).event, 1)
  const look = (blocks: ChatBlock[]) =>
    [...findParts({ ...source(blocks), sequences: order }, new Map())].flatMap(partMatcher('oat'))
  const before = look(first)
  expect(sameMatch(before, 1, look([early, ...first]))).toBe(2)
  expect(sameMatch(before, 1, look([early, first[0]!]))).toBe(1)
  expect(sameMatch(before, 1, look([early]))).toBeNull()
})

it('tells a match from the same words its row draws elsewhere', () => {
  const [match] = found([event({ kind: 'text', text: 'put the oat in a bowl' })], 'oat')
  const drawn = 'oat · copy oat put the oat in a bowl oat'
  expect(drawn.slice(placeOf(match!, 'oat', drawn)! - 4, placeOf(match!, 'oat', drawn)! + 6)).toBe('the oat in')
  expect(placeOf(match!, 'oat', 'nothing here')).toBeNull()
})

it('looks again only through what changed while a reply is written', () => {
  const matcher = partMatcher('oat')
  const event = { kind: 'text', text: 'oat' } as AgentEvent
  const part = { id: 'row:1', event, area: 'row' as const, text: 'oat and oat' }
  const first = matcher(part)
  expect(first.map(({ id }) => id)).toEqual(['row:1:0', 'row:1:1'])
  expect(matcher({ ...part })).toBe(first)
  // A newer copy of the event holds the same words: its row is the one to show.
  const newer = { ...event } as AgentEvent
  expect(matcher({ ...part, event: newer }).every((match) => match.part.event === newer)).toBe(true)
  expect(matcher({ ...part, text: 'oat, oat, oat' })).toHaveLength(3)
})

it('searches earlier work beside the conversation, each match naming the row that opens to it', () => {
  const marker = { kind: 'earlier-work', from: 4, to: 9, steps: 2, tools: [{ name: 'Bash' }] } as unknown as AgentEvent
  const blocks = [event({ kind: 'user', text: 'Go' }), event(marker)]
  const work = [event({ kind: 'thinking', text: 'Maybe **almonds**' }), calls(tool('a', 'pnpm bake'), tool('b', 'x'))]
  const look = (words: string, read: boolean, details = new Map<string, string>()) =>
    [
      ...findParts(
        {
          ...source(blocks),
          earlier: () => (read ? { blocks: work, callLine: (call) => `did ${call.summary}` } : undefined),
        },
        details,
      ),
    ].flatMap(partMatcher(readNeedle(words)))
  expect(look('folded 2 commands', false)).toHaveLength(1)
  expect(look('almonds', false)).toEqual([])
  for (const [words, area] of [
    ['almonds', 'thought'],
    ['did pnpm bake', 'call'],
  ] as const) {
    const [match, ...more] = look(words, true)
    expect(more).toEqual([])
    expect(match!.part).toMatchObject({ area })
    expect(match!.part.event).toBe(marker)
  }
  expect(look('walnut', true)).toEqual([])
  expect(look('walnut', true, new Map([['a', 'walnut']]))).toHaveLength(1)
})
