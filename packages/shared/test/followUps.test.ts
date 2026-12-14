import { describe, expect, it } from 'vitest'
import {
  firstSentenceTitle,
  followUpLabel,
  followUpSheet,
  followUpThreadState,
  shortFollowUpLabel,
  weakLabel,
} from '../src/chat/followUps'

const waiting = (id: string, threadIds: string[], createdAt: number, extra: object = {}) => ({
  id,
  note: `Note ${id}. Then more.`,
  threadIds,
  reported: [] as string[],
  createdAt,
  ...extra,
})

describe('followUpLabel', () => {
  it('uses the label the agent gave', () => {
    expect(followUpLabel({ label: ' Verify on main, then push ', note: 'long instruction' })).toBe(
      'Verify on main, then push',
    )
  })
  it('makes a short label from the note when there is none, never the note itself', () => {
    const note = 'Check each commit is on main. Then push and tell the person.'
    expect(followUpLabel({ note })).toBe(shortFollowUpLabel(note))
    expect(followUpLabel({ label: '  ', note })).not.toBe(note)
  })
})

describe('shortFollowUpLabel', () => {
  it('names the first instruction in a few words', () => {
    expect(shortFollowUpLabel('Verify on main, then push the branch and tell the person.')).toBe('Verify on main')
    expect(shortFollowUpLabel('Once both threads report, verify on main and then push.')).toBe('Verify on main')
    expect(shortFollowUpLabel('When they finish: then I should deliver both threads.')).toBe('When they finish')
    expect(shortFollowUpLabel("Then I'll deliver both threads and sum up for the person.")).toBe('Deliver both threads')
  })
  it('keeps at most six words and never ends on a dangling word', () => {
    const label = shortFollowUpLabel(
      'Compare the benchmark numbers from every run against the baseline recorded last week',
    )
    expect(label.split(' ').length).toBeLessThanOrEqual(6)
    expect(label).toBe('Compare the benchmark numbers')
  })
  it('falls back to the text for a note with no words to keep', () => {
    expect(shortFollowUpLabel('...')).toBe('...')
    expect(shortFollowUpLabel('push')).toBe('Push')
  })
})

describe('firstSentenceTitle', () => {
  it('takes the first sentence, cut to a line', () => {
    expect(firstSentenceTitle('Check each commit is on main. Then push.')).toBe('Check each commit is on main')
    const long = firstSentenceTitle(`${'word '.repeat(40)}end`)
    expect(long.length).toBeLessThanOrEqual(80)
    expect(long.endsWith('…')).toBe(true)
  })
})

describe('followUpSheet', () => {
  it('lists each waiting follow-up with every thread it waits on and whether that one reported', () => {
    const { open } = followUpSheet([
      waiting('b', ['t3'], 2, { label: 'Push' }),
      waiting('a', ['t1', 't2'], 1, { label: 'Verify', reported: ['t1'] }),
    ])
    expect(open).toEqual([
      {
        id: 'a',
        label: 'Verify',
        note: 'Note a. Then more.',
        threads: [
          { id: 't1', reported: true },
          { id: 't2', reported: false },
        ],
      },
      { id: 'b', label: 'Push', note: 'Note b. Then more.', threads: [{ id: 't3', reported: false }] },
    ])
  })
  it('puts the ones that fired in a separate list, newest first', () => {
    const { open, done } = followUpSheet(
      [],
      [
        { id: 'a', label: 'Verify', threadIds: ['t1'], createdAt: 1, firedAt: 5 },
        { id: 'b', label: 'Push', threadIds: ['t1'], createdAt: 2, firedAt: 9 },
      ],
    )
    expect(open).toEqual([])
    expect(done.map((entry) => entry.label)).toEqual(['Push', 'Verify'])
  })
})

describe('labels that only name the threads', () => {
  it('gives way to one made from the note when the label restates a thread or says it reported', () => {
    const note = 'Once it reports, land and verify on main.'
    expect(followUpLabel({ label: 'Account/Providers thread reported', note })).toBe('Land and verify on main')
    expect(followUpLabel({ label: 'Fix login', note }, ['Fix login'])).toBe('Land and verify on main')
    expect(followUpLabel({ label: 'Waiting for Fix login', note })).toBe('Land and verify on main')
    expect(followUpLabel({ label: 'Land test fix', note }, ['Fix login'])).toBe('Land test fix')
  })
  it('keeps an action label even when it mentions a thread', () => {
    expect(weakLabel('Deliver Fix login', ['Fix login'])).toBe(false)
    expect(weakLabel('fix login threads', ['Fix login'])).toBe(true)
  })
})

describe('the sheet’s order and each thread’s state', () => {
  it('lists first the follow-ups closest to firing, then in the order they were left', () => {
    const { open } = followUpSheet([
      waiting('a', ['t1', 't2', 't3'], 1, { label: 'All three' }),
      waiting('b', ['t1', 't2'], 2, { label: 'Two left', reported: [] }),
      waiting('c', ['t4', 't5'], 3, { label: 'One left', reported: ['t4'] }),
    ])
    expect(open.map((entry) => entry.label)).toEqual(['One left', 'Two left', 'All three'])
  })
  it('says whether a thread works, waits its turn or reported', () => {
    expect(followUpThreadState({ id: 't', reported: true }, { status: 'running' })).toBe('reported')
    expect(followUpThreadState({ id: 't', reported: false }, { status: 'running' })).toBe('working')
    expect(
      followUpThreadState({ id: 't', reported: false }, { status: 'running', hold: { kind: 'room', host: 'mac' } }),
    ).toBe('waiting')
    expect(followUpThreadState({ id: 't', reported: false }, { status: 'idle' })).toBe('waiting')
    expect(followUpThreadState({ id: 't', reported: false })).toBe('waiting')
  })
})
