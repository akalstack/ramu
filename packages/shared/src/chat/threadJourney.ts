import type { DeliveryEntry, DeliveryPlace, DeliveryReturn, FinishLine } from '../ship'
import { deliveryLines } from './deliveryTimeline'
import type { Ordinal } from '../i18n'
import { DELIVERY_STEP_LABELS, lifecycleChip, progressStep, type ThreadLifecycle } from './threadLifecycle'

/** English catalog key with `{0}`-style places, translated where it is shown. */
interface JourneyText {
  label: string
  values?: Record<string, string | number | Ordinal>
}

/**
 * The way a thread's work reaches done: landed on main by the repository's lander, a pull request the person merges, a
 * pull request Ramu merges after its checks, or, when the project's finish line is not known, just delivered.
 */
type JourneyRoute = 'main' | 'pull-request' | 'merged-pull-request' | 'any'

type JourneyStepId = 'work' | 'verify' | 'deliver' | 'land'

export interface JourneyStep extends JourneyText {
  id: JourneyStepId
  /** `current` is where the thread stands; `skipped` a step it passed without (delivered with no checks seen). */
  state: 'done' | 'current' | 'todo' | 'skipped' | 'failed'
  /** Why it waits there, or what it reached. */
  note?: JourneyText
  /** A second line: the threads landing in the same batch. */
  detail?: JourneyText
  /** The pull request it reached. */
  url?: string
  /** The commit it landed as, in full. */
  commit?: string
}

export interface ThreadJourney {
  route: JourneyRoute
  steps: JourneyStep[]
  /** Who takes finished work on from here, when the project's settings are known. */
  rule?: JourneyText
}

export interface JourneyInput {
  lifecycle: ThreadLifecycle
  /** The project's finish line; null or left out when it is not known (no project, an older host, a viewer). */
  finishLine?: FinishLine | null
  /** Whether the project delivers finished work by itself; null or left out when not known. */
  autoShip?: boolean | null
  /** Its place in its repository's line to deliver. */
  place?: DeliveryPlace | null
  /** Its last delivery, handed back to it. */
  returned?: DeliveryReturn | null
  /** The steps of its newest delivery, as its transcript keeps them. */
  entries?: readonly DeliveryEntry[]
  /** Whether it has work of its own to deliver: its own branch, checks Ramu saw pass, or a pull request. */
  hasChanges: boolean
}

/** Finish lines that end once the pull request is open or approved: the person merges it. */
const PERSON_MERGES: readonly FinishLine[] = ['pull-request', 'review']

function routeOf({ lifecycle, finishLine, place, returned }: JourneyInput): JourneyRoute {
  const delivered = lifecycle.delivered
  if (delivered?.url || delivered?.via === 'pull-request')
    return delivered.via === 'merged' || (finishLine && !PERSON_MERGES.includes(finishLine))
      ? 'merged-pull-request'
      : 'pull-request'
  // Only the repository's lander takes a place in line or hands a delivery back, and it lands on main.
  if (delivered || place || returned) return 'main'
  if (!finishLine) return 'any'
  if (finishLine === 'main') return 'main'
  return PERSON_MERGES.includes(finishLine) ? 'pull-request' : 'merged-pull-request'
}

/** Where it stands in the line: how many are ahead, else the step under way, with the threads landing beside it. */
function lineNote(
  place: DeliveryPlace,
  entries: readonly DeliveryEntry[] | undefined,
): Pick<JourneyStep, 'note' | 'detail'> {
  if (place.position > 1) return { note: { label: 'In line · {0} ahead', values: { 0: place.position - 1 } } }
  if (place.state !== 'landing') return { note: { label: 'In line · next' } }
  const live = entries ? deliveryLines(entries).findLast((line) => line.state === 'live') : undefined
  const note = live
    ? { label: live.label, ...(live.values ? { values: live.values } : {}) }
    : { label: place.step ? DELIVERY_STEP_LABELS[place.step] : 'Delivering' }
  const batch = entries?.findLast((entry) => entry.step === 'merging')
  const others = batch?.step === 'merging' ? (batch.with?.length ?? 0) : 0
  // The merge line already names the batch; the steps after it keep it in view.
  return others && live?.label !== 'Merging main, with {0} other threads'
    ? { note, detail: { label: 'Landing with {0} other threads', values: { 0: others } } }
    : { note }
}

/** Why the delivery came back, and where: the conflicting files, or the check that failed. */
function returnedNotes(returned: DeliveryReturn): Pick<JourneyStep, 'note' | 'detail'> {
  if (returned.reason === 'checks')
    return {
      note: { label: 'Came back: a check failed' },
      detail: {
        label: '{0} failed in {1}. The thread is fixing it and joins the line again by itself.',
        values: { 0: returned.command ?? '', 1: returned.repo },
      },
    }
  return {
    note: returned.owner
      ? { label: 'Came back: conflicts with "{0}"', values: { 0: returned.owner.title } }
      : { label: 'Came back: conflicts with main' },
    detail: {
      label: 'In {0}: {1}. The thread is fixing it and joins the line again by itself.',
      values: { 0: returned.repo, 1: returned.files.slice(0, 5).join(', ') },
    },
  }
}

/**
 * The thread's path to done along its project's finish line, the steps the desktop's header, Deliver line and report
 * read: its work, checks Ramu saw pass, then the Deliver line and main, or the pull request and its merge. One step is
 * current, with why it waits there; a delivered step carries its pull request or commit. Null for a thread with nothing
 * to deliver, nothing sent yet, or archived undelivered.
 */
export function threadJourney(input: JourneyInput): ThreadJourney | null {
  const { lifecycle, autoShip, hasChanges, entries } = input
  const place = input.place ?? null
  const returned = place ? null : (input.returned ?? null)
  const delivered = lifecycle.delivered
  if (!progressStep(lifecycle)) return null
  if (!hasChanges && !delivered && !place && !returned) return null
  const route = routeOf(input)
  const ids: JourneyStepId[] =
    route === 'main' || route === 'merged-pull-request'
      ? ['work', 'verify', 'deliver', 'land']
      : ['work', 'verify', 'deliver']

  const openPullRequest = delivered?.via === 'pull-request'
  const resting = lifecycle.state === 'verified' || (lifecycle.state === 'running' && lifecycle.outcome === 'finished')
  const reached = (delivered && lifecycle.state === 'delivered') || lifecycle.state === 'archived'
  const current: JourneyStepId | null = place
    ? 'deliver'
    : reached
      ? route === 'merged-pull-request' && openPullRequest
        ? 'land'
        : null
      : lifecycle.goal === 'verifying'
        ? 'verify'
        : resting
          ? 'deliver'
          : 'work'
  const at = current ? ids.indexOf(current) : ids.length

  const waitingRule: JourneyText | undefined =
    autoShip === true
      ? { label: 'Ramu delivers it by itself' }
      : autoShip === false
        ? { label: 'Waits for you to press Deliver' }
        : undefined
  const commit = delivered?.commit

  const steps = ids.map((id, index): JourneyStep => {
    const state: JourneyStep['state'] = index < at ? 'done' : index === at ? 'current' : 'todo'
    switch (id) {
      case 'work':
        return {
          id,
          label: lifecycle.goal ? 'Work toward goal' : 'Work',
          state: state === 'current' && lifecycle.outcome === 'failed' ? 'failed' : state,
        }
      case 'verify': {
        const checks = lifecycle.verified?.checks ?? []
        if (state === 'done' && !lifecycle.verified) return { id, label: 'Verified', state: 'skipped' }
        return {
          id,
          label: 'Verified',
          state,
          ...(state === 'current'
            ? { note: { label: 'Verifying goal' } }
            : checks.length
              ? { note: { label: 'Checks passed: {0}', values: { 0: checks.slice(0, 3).join(', ') } } }
              : {}),
        }
      }
      case 'deliver': {
        if (route === 'main') {
          if (returned && state !== 'done')
            return { id, label: 'Deliver line', state: 'failed', ...returnedNotes(returned) }
          if (state === 'current' && place) return { id, label: 'Deliver line', state, ...lineNote(place, entries) }
          return {
            id,
            label: 'Deliver line',
            state,
            ...(state === 'current' && waitingRule ? { note: waitingRule } : {}),
          }
        }
        if (state === 'done' && delivered) {
          if (route === 'any') {
            const chip = lifecycleChip({ state: 'delivered', delivered })
            return {
              id,
              label: chip.label,
              ...(chip.values ? { values: chip.values } : {}),
              state,
              ...(delivered.url ? { url: delivered.url } : {}),
              ...(commit ? { commit } : {}),
            }
          }
          return {
            id,
            ...(delivered.number
              ? { label: 'Pull request #{0}', values: { 0: delivered.number } }
              : { label: 'Pull request' }),
            state,
            ...(delivered.url ? { url: delivered.url } : {}),
          }
        }
        return {
          id,
          label: route === 'any' ? 'Delivered' : 'Pull request',
          state,
          ...(state === 'current' && waitingRule ? { note: waitingRule } : {}),
        }
      }
      case 'land':
        if (route === 'merged-pull-request')
          return {
            id,
            label: 'Merged',
            state,
            ...(state === 'current' ? { note: { label: 'Merges once its checks pass' } } : {}),
          }
        if (state === 'done' && commit && delivered?.branch)
          return {
            id,
            label: 'Landed on {0} as {1}',
            values: { 0: delivered.branch, 1: commit.slice(0, 7) },
            state,
            commit,
          }
        return { id, label: 'On main', state }
    }
  })
  // Once delivered, who would deliver it no longer matters.
  const rule: JourneyText | null =
    reached || autoShip == null
      ? null
      : autoShip
        ? { label: 'Ramu delivers finished work in this project by itself.' }
        : { label: 'Nothing leaves this thread until you press Deliver.' }
  return { route, steps, ...(rule ? { rule } : {}) }
}
