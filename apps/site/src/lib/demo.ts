/**
 * The home page's demo: one message to Ramu, told in screens of the app itself. scripts/showcase/demo-shots.mjs takes
 * the screens and notes where each button is on them; publish.mjs puts both here.
 */
import places from './demo-spots.json' with { type: 'json' }

/** Where something is on a screen, as parts of its width and height: left, top, width, height. */
export type Place = readonly number[]
export const PLACES: Record<'desktop' | 'phone', Partial<Record<string, Place>>> = places

export interface Screen {
  id: string
  alt: string
  /** How long it stays when the demo plays, in milliseconds, and what follows. Without one it waits for the visitor. */
  then?: { after: number; to: string }
}

export const SCREENS: Screen[] = [
  {
    id: 'message',
    alt: 'One message to Ramu: customers forget their appointments, receipts cut off the last line, and pricing needs a yearly plan. Sort all three and open pull requests.',
    then: { after: 2800, to: 'started' },
  },
  {
    id: 'started',
    alt: 'Ramu answers that three threads are on it, each in its own repository and on its own branch. All three say Working.',
    then: { after: 2800, to: 'asks' },
  },
  {
    id: 'asks',
    alt: 'The receipts thread finished and its checks passed. The pricing thread needs you, with an Answer button. The reminders thread is still working.',
    then: { after: 3000, to: 'question' },
  },
  {
    id: 'question',
    alt: 'The question: what should people get for paying yearly? Two months free (recommended), 10% off or no discount.',
    then: { after: 2800, to: 'chosen1' },
  },
  { id: 'chosen1', alt: '“Two months free” is chosen, ready to send.', then: { after: 1400, to: 'done' } },
  { id: 'chosen2', alt: '“10% off” is chosen, ready to send.' },
  { id: 'chosen3', alt: '“No discount” is chosen, ready to send.' },
  {
    id: 'done',
    alt: 'All three threads finished, and each has a pull request whose checks passed.',
    then: { after: 3400, to: 'pull' },
  },
  { id: 'pull', alt: 'Pull request 11, “Feed the paper before the cut”, is ready to merge.' },
  { id: 'merged', alt: 'Pull request 11 is merged.' },
]

/** What shows without JavaScript: the work done, the merge still the person's. */
export const REST = 'done'
/** Where the demo waits when it doesn't play by itself: a question to answer, on a computer and on a phone. */
export const WAITING = 'asks'

export interface Spot {
  /** Its name in demo-spots.json. */
  at: string
  label: string
  on: string[]
  to: string
  /** The screens on which it is the next thing to press. */
  next: string[]
}

const CHOSEN = ['chosen1', 'chosen2', 'chosen3']
export const SPOTS: Spot[] = [
  { at: 'message', label: 'Send the message', on: ['message'], to: 'started', next: ['message'] },
  { at: 'asks', label: 'Answer', on: ['asks'], to: 'question', next: ['asks'] },
  ...['Two months free, recommended', '10% off', 'No discount'].map((label, index) => ({
    at: `option${index + 1}`,
    label,
    on: ['question', ...CHOSEN],
    to: CHOSEN[index]!,
    next: index ? [] : ['question'],
  })),
  { at: 'send', label: 'Send answer', on: CHOSEN, to: 'done', next: CHOSEN },
  { at: 'done', label: 'Open pull request 11', on: ['done'], to: 'pull', next: ['done'] },
  { at: 'pull', label: 'Merge', on: ['pull'], to: 'merged', next: ['pull'] },
]

/** The story's four parts. `opens` is the screen a part shows when someone picks it. */
export const STEPS = [
  { title: 'Say it once', body: 'One message can hold several jobs.', screens: ['message'], opens: 'message' },
  { title: 'Threads start', body: 'Each job gets its own agent and branch.', screens: ['started'], opens: 'started' },
  {
    title: 'One asks you',
    body: 'Pick an answer. The others keep going.',
    screens: ['asks', 'question', ...CHOSEN],
    opens: 'asks',
  },
  {
    title: 'You merge',
    body: 'Checks have passed. The last word is yours.',
    screens: ['done', 'pull', 'merged'],
    opens: 'pull',
  },
]
