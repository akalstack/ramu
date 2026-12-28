import { covers, stateAt } from './steps'

/**
 * What the server draws of a demo; scripts/demos.ts takes over from there. `still` is the complete step a page without
 * scripts or with Reduce Motion shows; every other visit begins on the first.
 */
export const demo = (still: number) => ({
  at: (spec: string) => ({
    'data-at': spec,
    'data-on': covers(spec, still) || undefined,
    'data-first': covers(spec, 0) ? 'on' : 'off',
  }),
  states: (spec: string) => ({
    'data-states': spec,
    'data-state': stateAt(spec, still),
    'data-first': stateAt(spec, 0),
  }),
})
export type Demo = ReturnType<typeof demo>

/** Shown while the visitor's choice `name` is `value`; the first value is the one a page starts with. */
export const when = (name: string, value: number | string, first: number | string = 0) => ({
  'data-when': `${name}:${value}`,
  hidden: value !== first,
})

/** The three requests a visitor can send in the hero. Each starts the same way: one finishes, one works, one asks. */
export const REQUESTS = [
  {
    short: 'The shop',
    text: 'Remind customers the day before, stop receipts losing their last line, and add yearly plans to pricing.',
    threads: [
      'Fix the cut-off last line on receipts',
      'Remind customers the day before',
      'Add yearly plans to pricing',
    ],
    question: 'What should people get for paying yearly?',
    answers: ['Two months free', '10% off', 'No discount'],
  },
  {
    short: 'Sign-up',
    text: 'Make the sign-up form shorter, speed up search, and tell people when nothing matches.',
    threads: ['Show a message when nothing matches', 'Speed up search', 'Shorten the sign-up form'],
    question: 'Which fields can the sign-up form lose?',
    answers: ['Phone and company', 'Only the phone number', 'Only the company'],
  },
  {
    short: 'Old issues',
    text: 'Fix the checkout test that fails now and then, update the payment library, and close the dead links in the docs.',
    threads: ['Repair the dead links in the docs', 'Fix the unreliable checkout test', 'Update the payment library'],
    question: 'The new version needs Node 24. Move to it?',
    answers: ['Yes, move to Node 24', 'Keep the older library', 'Show me what changes first'],
  },
]
/** Which agent each of the three threads runs on, in which of the shop's repositories, and its pull request there. */
export const RUNS = [
  { provider: 'codex', repository: 'warung-pos', pull: 11 },
  { provider: 'cursor', repository: 'barbershop-booking', pull: 24 },
  { provider: 'claude', repository: 'studio-site', pull: 7 },
]
