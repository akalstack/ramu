// First run on a host: connect a provider, add projects, start the first chat. The host keeps one record of when each
// step was done or skipped, so the desktop and the phone show the same steps and the time each took. The timings stay
// in the host's own database; nothing is sent anywhere.

export const FIRST_RUN_STEPS = ['provider', 'projects', 'thread'] as const
export type FirstRunStep = (typeof FIRST_RUN_STEPS)[number]

/** What the host keeps: when setup began, when each step was done or skipped, and when it finished. */
export interface FirstRunRecord {
  startedAt: number
  steps: Partial<Record<FirstRunStep, { at: number; skipped?: boolean }>>
  finishedAt?: number
}

/** What the host can see for itself, which counts a step done without the person pressing anything. */
export interface FirstRunFacts {
  /** Agents installed, turned on and signed in. */
  providers: number
  projects: number
  threads: number
}

export type FirstRunStepState = 'done' | 'skipped' | 'current' | 'upcoming'

export interface FirstRunView {
  /** Whether setup shows on its own: it was never finished or skipped on this host. */
  needed: boolean
  finished: boolean
  steps: { step: FirstRunStep; state: FirstRunStepState; ms: number | null }[]
  /** From the start of setup to its last step, once every step is done or skipped. */
  totalMs: number | null
}

/** The goal: a new person is talking to an agent within five minutes of opening Ramu. */
export const FIRST_RUN_TARGET_MS = 5 * 60_000

/**
 * How the last step tells chats and threads apart. That step is stored as `thread`, the key hosts and released phones
 * already use, and a chat counts for it: a chat is a thread on the host.
 */
export const FIRST_CHAT_EXPLAINED =
  'A project is one long conversation where you talk and plan; a thread does work in one repository and reports back to the project.'

/** Starting points for the first chat. The first one is prefilled once there is a project to ask about. */
export const FIRST_CHAT_EXAMPLES = ['What’s broken in my repository?', 'Plan a feature'] as const

/** The prefilled message for a first thread instead, a read-only task any repository answers. */
export const FIRST_THREAD_PROMPT =
  'Explain this repository: what it does, how it is laid out, how to build and test it, and where a newcomer should start reading.'

export const FIRST_THREAD_TITLE = 'Explain this repository'

const met = (step: FirstRunStep, facts: FirstRunFacts) =>
  step === 'provider' ? facts.providers > 0 : step === 'projects' ? facts.projects > 0 : facts.threads > 0

/**
 * Marks a step done (or skipped) at `now`. A step already marked keeps its first time, so pressing again, or another
 * device marking it too, does not stretch the timing.
 */
export function markStep(record: FirstRunRecord, step: FirstRunStep, now: number, skipped = false): FirstRunRecord {
  if (record.steps[step]) return record
  return { ...record, steps: { ...record.steps, [step]: skipped ? { at: now, skipped: true } : { at: now } } }
}

/**
 * Marks every step the host already satisfies, such as a provider signed in before Ramu was installed, so it shows
 * done with no click. Those steps count as taking no time.
 */
export function markMet(record: FirstRunRecord, facts: FirstRunFacts, now: number): FirstRunRecord {
  return FIRST_RUN_STEPS.reduce(
    (next, step) => (met(step, facts) && !next.steps[step] ? markStep(next, step, now) : next),
    record,
  )
}

/**
 * Each step's state and time. A step is done once it is marked (or the host satisfies it), skipped when it was passed
 * over, and the first remaining step is current. A step's time runs from the previous mark, or the start, to its own.
 */
export function firstRunView(record: FirstRunRecord | null, facts: FirstRunFacts, needed: boolean): FirstRunView {
  const marks = record?.steps ?? {}
  const start = record?.startedAt ?? 0
  const marked = FIRST_RUN_STEPS.flatMap((step) => (marks[step] ? [{ step, at: marks[step].at }] : [])).sort(
    (a, b) => a.at - b.at,
  )
  const timeOf = (step: FirstRunStep) => {
    const at = marked.findIndex((entry) => entry.step === step)
    if (at < 0) return null
    return Math.max(0, marked[at]!.at - (at > 0 ? marked[at - 1]!.at : start))
  }
  let current = false
  const steps = FIRST_RUN_STEPS.map((step) => {
    const mark = marks[step]
    // A skipped step the person went back and did anyway counts as done.
    const state: FirstRunStepState = met(step, facts)
      ? 'done'
      : mark?.skipped
        ? 'skipped'
        : mark
          ? 'done'
          : current
            ? 'upcoming'
            : ((current = true), 'current')
    return { step, state, ms: timeOf(step) }
  })
  const complete = record !== null && marked.length === FIRST_RUN_STEPS.length
  return {
    needed,
    finished: !!record?.finishedAt,
    steps,
    totalMs: complete ? marked[marked.length - 1]!.at - start : null,
  }
}

/** A duration as minutes and seconds, such as `1:05`, for the step list and the total. */
export function clockText(ms: number): string {
  const seconds = Math.round(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
