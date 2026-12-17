import { describe, expect, it } from 'vitest'
import type { MenuEntry } from '../src/Menu'
import { titleMenu } from '../src/workspace/titleMenu'

const item = (key: string): MenuEntry => ({ key, label: key })
const sep = (key: string): MenuEntry => ({ key: `sep-${key}`, separator: true })
const keys = (entries: MenuEntry[]) => entries.map((entry) => (entry.separator ? '|' : entry.key))

const thread = [
  item('rename'),
  item('pin'),
  item('copy'),
  sep('stop'),
  item('stop-started'),
  sep('done'),
  item('archive'),
  item('delete'),
]

describe('title menu', () => {
  it('starts with Rename, then what the conversation views, then the thread’s other groups, then the tail', () => {
    const menu = titleMenu(thread, [item('find'), item('tool-calls')], [item('merge-back'), item('continue')])
    expect(keys(menu)).toEqual([
      'rename',
      'pin',
      'copy',
      '|',
      'find',
      'tool-calls',
      '|',
      'stop-started',
      '|',
      'archive',
      'delete',
      '|',
      'merge-back',
      'continue',
    ])
  })

  it('leads with the group holding Rename even when a settings group comes first', () => {
    const chat = [item('change-model'), sep('rename'), item('rename'), item('pin'), sep('clear'), item('clear-chat')]
    expect(keys(titleMenu(chat, [item('find')], []))).toEqual([
      'rename',
      'pin',
      '|',
      'find',
      '|',
      'change-model',
      '|',
      'clear-chat',
    ])
  })

  it('lists a key once and leaves no empty, leading or trailing divider', () => {
    const menu = titleMenu([sep('a'), item('rename'), sep('b')], [item('rename'), item('find')], [])
    expect(keys(menu)).toEqual(['rename', '|', 'find'])
    expect(titleMenu([], [], [])).toEqual([])
  })

  it('works before the conversation has published anything', () => {
    expect(keys(titleMenu(thread, [], []))).toEqual([
      'rename',
      'pin',
      'copy',
      '|',
      'stop-started',
      '|',
      'archive',
      'delete',
    ])
  })
})
