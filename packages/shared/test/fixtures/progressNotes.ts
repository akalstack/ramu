import type { AgentEvent, AgentSessionState } from '../../src/types'

/**
 * Turns as both apps must draw them, so the desktop's and the phone's own rows are checked against one answer. A row
 * reads as its words: `[…]` a turn's line or fold, `~` a note in the quieter colour, `#` a run of
 * calls with `>` before a note that is a row among them, anything else as is.
 */
export interface NotesCase {
  name: string
  events: AgentEvent[]
  state: AgentSessionState
  /** With tool calls shown, and as a chat hides them. */
  shown: string[]
  hidden: string[]
}

const at = (seconds: number) => ({ at: 1_000_000 + seconds * 1_000 })
const user = (
  text: string,
  seconds: number,
  more: Partial<Extract<AgentEvent, { kind: 'user' }>> = {},
): AgentEvent => ({
  kind: 'user',
  text,
  ...at(seconds),
  ...more,
})
const say = (text: string, seconds: number): AgentEvent => ({ kind: 'text', text, ...at(seconds) })
const call = (id: string, seconds: number, done = true): AgentEvent[] => [
  { kind: 'tool-use', toolUseId: id, name: 'Bash', title: id, summary: id, toolKind: 'execute', ...at(seconds) },
  ...(done ? [{ kind: 'tool-result' as const, toolUseId: id, summary: 'ok', isError: false, ...at(seconds + 1) }] : []),
]
const result = (seconds: number, text = '', isError = false): AgentEvent => ({
  kind: 'result',
  isError,
  text,
  costUsd: null,
  ...at(seconds),
})
/** A note and the call after it, `count` times. */
const notes = (count: number) =>
  Array.from({ length: count }, (_, i) => [say(`Note ${i + 1}`, i * 10 + 1), ...call(`c${i + 1}`, i * 10 + 2)]).flat()
const thanks = user('Thanks', 300)

export const NOTES_CASES: NotesCase[] = [
  {
    name: 'a running turn makes each note a row among its calls',
    events: [user('Go', 0), ...notes(3)],
    state: 'running',
    shown: ['Go', '[Working]', '#>Note 1,c1,>Note 2,c2,>Note 3,c3'],
    hidden: ['Go', '[Working]', '~Note 1', '~Note 2', 'Note 3'],
  },
  {
    name: 'a reply still streaming stands as a reply, after the note that became a row',
    events: [user('Go', 0), ...notes(1), say('All done, and here is', 20)],
    state: 'running',
    shown: ['Go', '[Working]', '#>Note 1,c1', 'All done, and here is'],
    hidden: ['Go', '[Working]', '~Note 1', 'All done, and here is'],
  },
  {
    name: 'a long running turn is one run of work; hidden, its last three notes stay open',
    events: [user('Go', 0), ...notes(6)],
    state: 'running',
    shown: ['Go', '[Working]', '#>Note 1,c1,>Note 2,c2,>Note 3,c3,>Note 4,c4,>Note 5,c5,>Note 6,c6'],
    hidden: ['Go', '[Working]', '[3 earlier steps]', '~Note 4', '~Note 5', 'Note 6'],
  },
  {
    name: 'an older note that asks the person something stays in view at full strength',
    events: [user('Go', 0), ...notes(2), say('Which branch?', 25), ...call('q', 26), ...notes(4).map(later)],
    state: 'running',
    shown: [
      'Go',
      '[Working]',
      '#>Note 1,c1,>Note 2,c2',
      'Which branch?',
      '#q,>Note 1,c1,>Note 2,c2,>Note 3,c3,>Note 4,c4',
    ],
    hidden: ['Go', '[Working]', '[3 earlier steps]', 'Which branch?', '~Note 2', '~Note 3', 'Note 4'],
  },
  {
    name: 'a running turn with no notes',
    events: [user('Go', 0), ...call('a', 1), ...call('b', 3, false)],
    state: 'running',
    shown: ['Go', '[Working]', '#a,b'],
    hidden: ['Go', '[Working]'],
  },
  {
    name: 'a finished turn leaves only its answer',
    events: [user('Go', 0), ...notes(6), say('Done.', 70), result(71)],
    state: 'idle',
    shown: ['Go', '[Worked for 1m 11s]', 'Done.'],
    hidden: ['Go', '[Worked for 1m 11s]', 'Done.'],
  },
  {
    name: 'a turn that ended well on a call keeps its last reply as the answer',
    events: [user('Go', 0), ...notes(2), result(20)],
    state: 'idle',
    shown: ['Go', '[Worked for 20s]', 'Note 2'],
    hidden: ['Go', '[Worked for 20s]', 'Note 2'],
  },
  {
    name: 'a stopped turn folds and keeps its last note',
    events: [user('Go', 0), ...notes(3), result(240, 'interrupted', true)],
    state: 'stopped',
    shown: ['Go', '[Stopped after 4m]', 'Note 3'],
    hidden: ['Go', '[Stopped after 4m]', 'Note 3'],
  },
  {
    name: 'a stopped turn with a message after it stays folded',
    events: [user('Go', 0), ...notes(3), { kind: 'state', state: 'stopped', ...at(240) }, thanks],
    state: 'running',
    shown: ['Go', '[Stopped after 4m]', 'Note 3', 'Thanks', '[Working]'],
    hidden: ['Go', '[Stopped after 4m]', 'Note 3', 'Thanks', '[Working]'],
  },
  {
    name: 'a turn cut off by a restart says so',
    events: [user('Go', 0), ...notes(3)],
    state: 'restored',
    shown: ['Go', '[Interrupted after 22s]', 'Note 3'],
    hidden: ['Go', '[Interrupted after 22s]', 'Note 3'],
  },
  {
    name: 'a turn taken over by the next message says so',
    events: [user('Go', 0), ...notes(3), thanks],
    state: 'running',
    shown: ['Go', '[Continued with your next message]', 'Note 3', 'Thanks', '[Working]'],
    hidden: ['Go', '[Continued with your next message]', 'Note 3', 'Thanks', '[Working]'],
  },
  {
    name: 'a turn that answered before the next message simply worked',
    events: [user('Go', 0), ...notes(1), say('Done.', 20), thanks],
    state: 'running',
    shown: ['Go', '[Worked for 20s]', 'Done.', 'Thanks', '[Working]'],
    hidden: ['Go', '[Worked for 20s]', 'Done.', 'Thanks', '[Working]'],
  },
  {
    name: 'a message sent mid-turn stays where it was among the steps',
    events: [
      user('Go', 0),
      ...notes(1),
      user('Use b.ts', 15, { steered: true }),
      say('Using b.ts', 16),
      ...call('d', 17),
    ],
    state: 'running',
    shown: ['Go', '[Working]', '#>Note 1,c1', 'Use b.ts', '#>Using b.ts,d'],
    hidden: ['Go', '[Working]', '~Note 1', 'Use b.ts', 'Using b.ts'],
  },
  {
    name: 'a reply that shows a result stays at full strength among the work',
    events: [
      user('Go', 0),
      ...notes(1),
      say('| a | b |\n| --- | --- |\n| 1 | 2 |', 15),
      ...call('t', 16),
      say('Checking [a.ts](/p/a.ts:12)', 20),
      ...call('u', 21),
    ],
    state: 'running',
    shown: [
      'Go',
      '[Working]',
      '#>Note 1,c1',
      '| a | b |\n| --- | --- |\n| 1 | 2 |',
      '#t,>Checking [a.ts](/p/a.ts:12),u',
    ],
    hidden: ['Go', '[Working]', '~Note 1', '| a | b |\n| --- | --- |\n| 1 | 2 |', 'Checking [a.ts](/p/a.ts:12)'],
  },
  {
    name: 'work a goal carries on with keeps what came before it folded',
    events: [
      user('Go', 0),
      ...notes(3),
      say('First part done.', 40),
      result(41),
      say('Next part', 45),
      ...call('n', 46),
      say('Checking it', 50),
      ...call('m', 51),
    ],
    state: 'running',
    shown: ['Go', '[Working]', 'First part done.', '#>Next part,n,>Checking it,m'],
    hidden: ['Go', '[Working]', 'First part done.', '~Next part', 'Checking it'],
  },
]

/** The same steps a minute on, under ids of their own time. */
function later(event: AgentEvent): AgentEvent {
  return { ...event, at: (event.at ?? 0) + 60_000 }
}
