import type { AgentEvent, AgentSessionState } from '../../src/types'

/**
 * Turns as both apps must draw them, so the desktop's and the phone's own rows are checked against one answer. A row
 * reads as its words: `[…]` a turn's line or fold, `~` the note a turn was cut off on, in the quieter colour, `#`
 * calls, anything else as is.
 */
export interface NotesCase {
  name: string
  events: AgentEvent[]
  state: AgentSessionState
  /** With tool calls shown, and as a chat hides them. */
  shown: string[]
  hidden: string[]
  /** What the turn's line holds with tool calls hidden, once opened, and what is left beside it then. */
  opened?: { line: string[]; beside: string[] }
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
const call = (id: string, seconds: number, done = true, isError = false): AgentEvent[] => [
  { kind: 'tool-use', toolUseId: id, name: 'Bash', title: id, summary: id, toolKind: 'execute', ...at(seconds) },
  ...(done ? [{ kind: 'tool-result' as const, toolUseId: id, summary: 'ok', isError, ...at(seconds + 1) }] : []),
]
const result = (seconds: number, text = '', isError = false): AgentEvent => ({
  kind: 'result',
  isError,
  text,
  costUsd: null,
  ...at(seconds),
})
/** Another thread reporting back. */
const report = (seconds: number) =>
  user('Report', seconds, { from: { kind: 'thread-report', taskId: 't', title: 'Other', outcome: 'completed' } })
/** A note and the call after it, `count` times. */
const notes = (count: number) =>
  Array.from({ length: count }, (_, i) => [say(`Note ${i + 1}`, i * 10 + 1), ...call(`c${i + 1}`, i * 10 + 2)]).flat()
const thanks = user('Thanks', 300)

export const NOTES_CASES: NotesCase[] = [
  {
    name: 'a running turn keeps every note in the full text colour',
    events: [user('Go', 0), ...notes(3)],
    state: 'running',
    shown: ['Go', '[Working]', 'Note 1', '#c1', 'Note 2', '#c2', 'Note 3', '#c3'],
    hidden: ['Go', '[Working]', 'Note 1', 'Note 2', 'Note 3'],
    opened: { line: ['Note 1', '#c1', 'Note 2', '#c2', 'Note 3', '#c3'], beside: ['Go', '[Working]'] },
  },
  {
    name: 'a reply still streaming leaves the note before it as it was',
    events: [user('Go', 0), ...notes(1), say('All done, and here is', 20)],
    state: 'running',
    shown: ['Go', '[Working]', 'Note 1', '#c1', 'All done, and here is'],
    hidden: ['Go', '[Working]', 'Note 1', 'All done, and here is'],
    opened: { line: ['Note 1', '#c1'], beside: ['Go', '[Working]', 'All done, and here is'] },
  },
  {
    name: 'a long running turn keeps its last three notes open',
    events: [user('Go', 0), ...notes(6)],
    state: 'running',
    shown: ['Go', '[Working]', '[6 earlier steps]', 'Note 4', '#c4', 'Note 5', '#c5', 'Note 6', '#c6'],
    hidden: ['Go', '[Working]', 'Note 4', 'Note 5', 'Note 6'],
  },
  {
    name: 'an older note that asks the person something stays in view at full strength',
    events: [user('Go', 0), ...notes(2), say('Which branch?', 25), ...call('q', 26), ...notes(4).map(later)],
    state: 'running',
    shown: ['Go', '[Working]', '[7 earlier steps]', 'Which branch?', 'Note 2', '#c2', 'Note 3', '#c3', 'Note 4', '#c4'],
    hidden: ['Go', '[Working]', 'Which branch?', 'Note 2', 'Note 3', 'Note 4'],
  },
  {
    name: 'a running turn with no notes',
    events: [user('Go', 0), ...call('a', 1), ...call('b', 3, false)],
    state: 'running',
    shown: ['Go', '[Working]', '#a,b'],
    hidden: ['Go', '[Working]'],
    opened: { line: ['#a,b'], beside: ['Go', '[Working]'] },
  },
  {
    name: 'a finished turn leaves only its answer',
    events: [user('Go', 0), ...notes(6), say('Done.', 70), result(71)],
    state: 'idle',
    shown: ['Go', '[Worked for 1m 11s]', 'Done.'],
    hidden: ['Go', '[Worked for 1m 11s]', 'Done.'],
    opened: {
      line: ['Note 1', '#c1', 'Note 2', '#c2', 'Note 3', '#c3', 'Note 4', '#c4', 'Note 5', '#c5', 'Note 6', '#c6'],
      beside: ['Go', '[Worked for 1m 11s]', 'Done.'],
    },
  },
  {
    name: 'a failed call the agent dealt with is a step like the others, where it was made',
    events: [user('Go', 0), ...call('x', 1, true, true), ...notes(1).map(later), say('Done.', 70), result(71)],
    state: 'idle',
    shown: ['Go', '[Worked for 1m 11s]', '#x', 'Done.'],
    hidden: ['Go', '[Worked for 1m 11s]', 'Done.'],
    opened: { line: ['#x', 'Note 1', '#c1'], beside: ['Go', '[Worked for 1m 11s]', 'Done.'] },
  },
  {
    name: 'a turn whose only call failed has a line to open once that call is hidden',
    events: [user('Go', 0), ...call('x', 1, true, true), say('Done.', 5), result(6)],
    state: 'idle',
    shown: ['Go', '#x', 'Done.'],
    hidden: ['Go', '[Worked for 6s]', 'Done.'],
    opened: { line: ['#x'], beside: ['Go', '[Worked for 6s]', 'Done.'] },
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
    shown: ['Go', '[Stopped after 4m]', '~Note 3'],
    hidden: ['Go', '[Stopped after 4m]', '~Note 3'],
  },
  {
    name: 'a stopped turn with a message after it stays folded',
    events: [user('Go', 0), ...notes(3), { kind: 'state', state: 'stopped', ...at(240) }, thanks],
    state: 'running',
    shown: ['Go', '[Stopped after 4m]', '~Note 3', 'Thanks', '[Working]'],
    hidden: ['Go', '[Stopped after 4m]', '~Note 3', 'Thanks', '[Working]'],
  },
  {
    name: 'a turn cut off by a restart says so',
    events: [user('Go', 0), ...notes(3)],
    state: 'restored',
    shown: ['Go', '[Interrupted after 22s]', '~Note 3'],
    hidden: ['Go', '[Interrupted after 22s]', '~Note 3'],
  },
  {
    name: 'a turn taken over by the next message says so',
    events: [user('Go', 0), ...notes(3), thanks],
    state: 'running',
    shown: ['Go', '[Continued with your next message]', '~Note 3', 'Thanks', '[Working]'],
    hidden: ['Go', '[Continued with your next message]', '~Note 3', 'Thanks', '[Working]'],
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
    shown: ['Go', '[Working]', 'Note 1', '#c1', 'Use b.ts', 'Using b.ts', '#d'],
    hidden: ['Go', '[Working]', 'Note 1', 'Use b.ts', 'Using b.ts'],
  },
  {
    name: 'opened, what followed a message sent into a running turn stands under that message',
    events: [
      user('Go', 0),
      ...call('a', 1),
      user('Also b', 10, { steered: true }),
      say('Doing b', 11),
      ...call('b', 12),
      ...call('c', 14, false),
    ],
    state: 'running',
    shown: ['Go', '[Working]', '#a', 'Also b', 'Doing b', '#b,c'],
    hidden: ['Go', '[Working]', 'Also b', 'Doing b'],
    opened: { line: ['#a'], beside: ['Go', '[Working]', 'Also b', 'Doing b', '#b,c'] },
  },
  {
    name: 'opened, a finished turn keeps its steps where they stood',
    events: [
      user('Go', 0),
      ...call('a', 1),
      user('Also b', 10, { steered: true }),
      ...call('b', 12),
      say('Done.', 20),
      result(21),
    ],
    state: 'idle',
    shown: ['Go', '[Worked for 21s]', 'Also b', '[Continued for 11s]', 'Done.'],
    hidden: ['Go', '[Worked for 21s]', 'Also b', 'Done.'],
    opened: { line: ['#a'], beside: ['Go', '[Worked for 21s]', 'Also b', '#b', 'Done.'] },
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
    shown: ['Go', '[Working]', 'First part done.', 'Next part', '#n', 'Checking it', '#m'],
    hidden: ['Go', '[Working]', 'First part done.', 'Next part', 'Checking it'],
    opened: {
      line: ['Note 1', '#c1', 'Note 2', '#c2', 'Note 3', '#c3', 'Next part', '#n', 'Checking it', '#m'],
      beside: ['Go', '[Working]', 'First part done.'],
    },
  },
  {
    name: 'a report the running turn carried on from keeps the work after it in the one line',
    events: [
      user('Go', 0),
      ...call('a', 1),
      say('Waiting', 10),
      result(11),
      report(15),
      ...call('b', 16),
      ...call('c', 18),
    ],
    state: 'running',
    shown: ['Go', '[Working]', '#a', 'Waiting', 'Report', '#b,c'],
    hidden: ['Go', '[Working]', 'Waiting', 'Report'],
    opened: { line: ['#a', 'Waiting'], beside: ['Go', '[Working]', 'Report', '#b,c'] },
  },
  {
    name: 'a turn that a report carried on has one line once it is done',
    events: [
      user('Go', 0),
      ...call('a', 1),
      say('Waiting', 10),
      result(11),
      report(15),
      ...call('b', 16),
      say('Done.', 20),
      result(21),
    ],
    state: 'idle',
    shown: ['Go', '[Worked for 21s]', 'Report', '[Continued for 6s]', 'Done.'],
    hidden: ['Go', '[Worked for 21s]', 'Report', 'Done.'],
    opened: { line: ['#a', 'Waiting'], beside: ['Go', '[Worked for 21s]', 'Report', '#b', 'Done.'] },
  },
  {
    name: 'an opened line reads the same once the next turn starts',
    events: [
      user('Go', 0),
      ...call('a', 1),
      user('Also b', 10, { steered: true }),
      ...call('b', 12),
      say('Done.', 20),
      result(21),
      thanks,
    ],
    state: 'running',
    shown: ['Go', '[Worked for 21s]', 'Also b', '[Continued for 11s]', 'Done.', 'Thanks', '[Working]'],
    hidden: ['Go', '[Worked for 21s]', 'Also b', 'Done.', 'Thanks', '[Working]'],
    opened: { line: ['#a'], beside: ['Go', '[Worked for 21s]', 'Also b', '#b', 'Done.', 'Thanks', '[Working]'] },
  },
  {
    name: 'a reply no call followed stays when a message sent in overtakes it',
    events: [
      user('Go', 0),
      ...call('a', 1),
      say('Half the answer', 10),
      user('Shorter', 12, { steered: true }),
      say('Done.', 20),
      result(21),
    ],
    state: 'idle',
    shown: ['Go', '[Worked for 21s]', 'Shorter', 'Done.'],
    hidden: ['Go', '[Worked for 21s]', 'Half the answer', 'Shorter', 'Done.'],
  },
  {
    name: 'a turn at work whose start is still on the host has its line',
    events: [...call('a', 1), say('Note', 5), ...call('b', 6)],
    state: 'running',
    shown: ['[Working]', '#a', 'Note', '#b'],
    hidden: ['[Working]', 'Note'],
    opened: { line: ['#a', 'Note', '#b'], beside: ['[Working]'] },
  },
]

/** The same steps a minute on, under ids of their own time. */
function later(event: AgentEvent): AgentEvent {
  return { ...event, at: (event.at ?? 0) + 60_000 }
}
