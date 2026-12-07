import { describe, expect, it } from 'vitest'
import type { AgentEvent } from '@ramu/shared/types'
import { filesMade, MADE_FILES_MAX } from '../src/background/chatFiles'

const ROOT = '/home/me/Ramu'
const write = (path: string): AgentEvent =>
  ({
    kind: 'tool-use',
    toolUseId: path,
    name: 'Write',
    summary: path,
    input: JSON.stringify({ file_path: path }),
  }) as AgentEvent
const edit = (path: string): AgentEvent =>
  ({
    kind: 'tool-use',
    toolUseId: path,
    name: 'edit',
    summary: path,
    toolKind: 'edit',
    locations: [{ path }],
  }) as AgentEvent

describe('files Ramu’s chat made', () => {
  it('lists what it wrote in the Ramu folder, newest first, once each', () => {
    const events = [write(`${ROOT}/notes.md`), edit(`${ROOT}/plans/trip.md`), write(`${ROOT}/notes.md`)]
    expect(filesMade(events, ROOT, () => true)).toEqual(['notes.md', 'plans/trip.md'])
  })

  it('leaves out files outside the folder, in Ramu’s trash, reads, and ones gone since', () => {
    const events: AgentEvent[] = [
      write('/home/me/code/shop/src/a.ts'),
      write(`${ROOT}/.trash/2026-12-07/x/items/1-old.md`),
      write(`${ROOT}/removed.md`),
      {
        kind: 'tool-use',
        toolUseId: 'r',
        name: 'Read',
        summary: `${ROOT}/read.md`,
        toolKind: 'read',
        locations: [{ path: `${ROOT}/read.md` }],
      } as AgentEvent,
      write(`${ROOT}/kept.md`),
    ]
    expect(filesMade(events, ROOT, (path) => !path.endsWith('removed.md'))).toEqual(['kept.md'])
  })

  it('stops at its limit', () => {
    const events = Array.from({ length: MADE_FILES_MAX + 5 }, (_, i) => write(`${ROOT}/f${i}.md`))
    expect(filesMade(events, ROOT, () => true)).toHaveLength(MADE_FILES_MAX)
  })
})
