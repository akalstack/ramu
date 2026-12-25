/**
 * The home page's demo: one message to Ramu, told in frames. Everything it says lives here, so a change in the app's
 * wording or in the story is an edit to this file. The projects are made up.
 */
export type Glyph = 'running' | 'needs-you' | 'failed' | 'done' | 'idle'
type Tone = 'run' | 'need' | 'ok' | 'bad' | 'muted'

export const FRAME = {
  write: 0,
  sent: 1,
  started: 2,
  working: 3,
  asks: 4,
  answered: 5,
  failed: 6,
  green: 7,
  merged: 8,
} as const

/** What shows without JavaScript and with Reduce Motion: the whole story told, the merge still the person's. */
export const REST_FRAME: number = FRAME.green

/** How long each frame stays before the next, in milliseconds. The last ones wait for the visitor. */
export const HOLD: Record<number, number> = {
  [FRAME.write]: 2600,
  [FRAME.sent]: 900,
  [FRAME.started]: 2200,
  [FRAME.working]: 2600,
  [FRAME.asks]: 4800,
  [FRAME.answered]: 2400,
  [FRAME.failed]: 3800,
}

/** The story's four parts. `settled` is the frame that shows a part best when nothing plays. */
export const STEPS = [
  { title: 'Say it once', body: 'One message can hold several jobs.', from: FRAME.write, settled: FRAME.sent },
  {
    title: 'Threads start',
    body: 'Each job gets its own agent and branch.',
    from: FRAME.started,
    settled: FRAME.working,
  },
  { title: 'One asks you', body: 'Pick an answer. The others keep going.', from: FRAME.asks, settled: FRAME.asks },
  { title: 'You merge', body: 'A failed check gets fixed first.', from: FRAME.failed, settled: FRAME.green },
] as const

/** Attributes that show an element from one frame until (not including) another; the page's script switches them. */
export function during(from: number, until = Infinity) {
  return {
    'data-from': from,
    ...(until === Infinity ? {} : { 'data-until': until }),
    ...(REST_FRAME >= from && REST_FRAME < until ? {} : { 'data-off': '' }),
  }
}

export interface Phase {
  from: number
  until?: number
  glyph: Glyph
  text: string
  tone: Tone
  /** What a pull request's chip in the chat says, when its own page says something else. */
  row?: string
}

export interface DemoThread {
  title: string
  project: string
  /** An id in `PROVIDERS`. */
  provider: string
  phases: Phase[]
  pullRequest?: { number: number; phases: Omit<Phase, 'glyph'>[] }
}

export const MESSAGE =
  'Customers forget their appointments, receipts cut off the last line, and pricing needs a yearly plan. Sort all three and open pull requests.'
export const REPLY = 'Three threads are on it, each in its own repository and on its own branch.'

export const THREADS: DemoThread[] = [
  {
    title: 'Remind customers the day before',
    project: 'barbershop-booking',
    provider: 'claude',
    phases: [
      { from: FRAME.started, until: FRAME.green, glyph: 'running', text: 'Working', tone: 'run' },
      { from: FRAME.green, glyph: 'done', text: 'Finished', tone: 'ok' },
    ],
    pullRequest: {
      number: 24,
      phases: [
        { from: FRAME.working, until: FRAME.failed, text: 'Checks running', tone: 'muted' },
        { from: FRAME.failed, until: FRAME.green, text: 'Checks failed', tone: 'bad' },
        { from: FRAME.green, until: FRAME.merged, text: 'Ready to merge', row: 'Checks passed', tone: 'ok' },
        { from: FRAME.merged, text: 'Merged', tone: 'run' },
      ],
    },
  },
  {
    title: 'Fix the cut-off last line on receipts',
    project: 'warung-pos',
    provider: 'codex',
    phases: [
      { from: FRAME.started, until: FRAME.asks, glyph: 'running', text: 'Working', tone: 'run' },
      { from: FRAME.asks, glyph: 'done', text: 'Finished', tone: 'ok' },
    ],
    pullRequest: {
      number: 11,
      phases: [{ from: FRAME.asks, text: 'Ready to merge', row: 'Checks passed', tone: 'ok' }],
    },
  },
  {
    title: 'Add yearly plans to pricing',
    project: 'studio-site',
    provider: 'cursor',
    phases: [
      { from: FRAME.started, until: FRAME.asks, glyph: 'running', text: 'Working', tone: 'run' },
      { from: FRAME.asks, until: FRAME.answered, glyph: 'needs-you', text: 'Needs you', tone: 'need' },
      { from: FRAME.answered, glyph: 'running', text: 'Working', tone: 'run' },
    ],
  },
]

export const QUESTION = {
  text: 'What should people get for paying yearly?',
  options: ['Two months free', '10% off', 'No discount'],
  /** The option the agent recommends, first in the list as the app shows it. */
  recommended: 'Two months free',
}

export const CHECKS: { name: string; phases: Phase[] }[] = [
  {
    name: 'Build and test',
    phases: [
      { from: FRAME.working, until: FRAME.failed, glyph: 'running', text: 'Running', tone: 'muted' },
      { from: FRAME.failed, until: FRAME.green, glyph: 'failed', text: 'Failed', tone: 'bad' },
      { from: FRAME.green, glyph: 'done', text: 'Passed', tone: 'muted' },
    ],
  },
  { name: 'Lint', phases: [{ from: FRAME.working, glyph: 'done', text: 'Passed', tone: 'muted' }] },
]

export const FIX: Phase[] = [
  { from: FRAME.failed, until: FRAME.green, glyph: 'running', text: 'Fixing the reminder test', tone: 'run' },
  { from: FRAME.green, glyph: 'done', text: 'Fix pushed: use the shop’s time zone', tone: 'muted' },
]
