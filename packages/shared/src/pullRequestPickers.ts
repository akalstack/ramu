// What the reviewer, assignee, label and milestone pickers list, and what choosing in them changes. Both apps draw
// these the same way: a searchable list with a check on each chosen entry, and the choices as removable chips.
import { matchesWords, startsWithQuery } from './search/matchWords'
import type { ForgeFeature, ForgeProblem, PullRequestCandidates, PullRequestPerson } from './types'

export type PullRequestPickerKind = 'reviewers' | 'assignees' | 'labels' | 'milestone'

export interface PullRequestPickerOption {
  /** What a write sends: a login, a label's name or a milestone's id. */
  value: string
  label: string
  /** A display name beside a login, or a label's description. */
  detail?: string
  /** A label's colour, six hex digits. */
  color?: string
  avatarUrl?: string
  dueOn?: number
  suggested?: boolean
  team?: boolean
  /** Typed by hand and in no list the service gave. */
  custom?: boolean
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const has = (values: readonly string[], value: string) => values.some((entry) => same(entry, value))

/** Whether the picker takes one choice (a milestone) rather than several. */
export const singlePick = (kind: PullRequestPickerKind) => kind === 'milestone'

/** Whether the service has this kind at all, so a picker for it is offered. */
export const offersPick = (kind: PullRequestPickerKind, candidates: PullRequestCandidates) =>
  kind === 'reviewers'
    ? true
    : (kind === 'assignees' ? candidates.assignees : kind === 'labels' ? candidates.labels : candidates.milestones) !==
      null

/** What is chosen now for one kind. */
export function currentPick(kind: PullRequestPickerKind, candidates: PullRequestCandidates): string[] {
  const { current } = candidates
  if (kind === 'milestone') return current.milestone ? [current.milestone] : []
  return current[kind]
}

/** Every option of one kind, in the service's order with its suggestions first, chosen ones it did not list included. */
export function allPickOptions(
  kind: PullRequestPickerKind,
  candidates: PullRequestCandidates,
  chosen: readonly string[],
): PullRequestPickerOption[] {
  const listed: PullRequestPickerOption[] =
    kind === 'labels'
      ? (candidates.labels ?? []).map((label) => ({
          value: label.name,
          label: label.name,
          ...(label.description ? { detail: label.description } : {}),
          ...(label.color ? { color: label.color } : {}),
        }))
      : kind === 'milestone'
        ? (candidates.milestones ?? []).map((milestone) => ({
            value: milestone.id,
            label: milestone.title,
            ...(milestone.dueOn ? { dueOn: milestone.dueOn } : {}),
          }))
        : ((kind === 'reviewers' ? candidates.reviewers : candidates.assignees) ?? []).map((person) => ({
            value: person.login,
            label: person.login,
            ...(person.name && !same(person.name, person.login) ? { detail: person.name } : {}),
            ...(person.avatarUrl ? { avatarUrl: person.avatarUrl } : {}),
            ...(person.suggested ? { suggested: true } : {}),
            ...(person.team ? { team: true } : {}),
          }))
  const unique = listed.filter(
    (option, index) => listed.findIndex((other) => same(other.value, option.value)) === index,
  )
  const missing = chosen
    .filter(
      (value) =>
        !has(
          unique.map((option) => option.value),
          value,
        ),
    )
    .map((value): PullRequestPickerOption => ({ value, label: value }))
  return [...unique.filter((option) => option.suggested), ...missing, ...unique.filter((option) => !option.suggested)]
}

/**
 * The options matching `query`, every typed word in any order, closest first. Where names can be typed by hand
 * (people and labels), a query that names nothing listed is offered as itself, since the service's lists can be
 * partial: GitHub lists only people who can be assigned, Bitbucket only people who took part.
 */
export function filterPickOptions(
  kind: PullRequestPickerKind,
  options: readonly PullRequestPickerOption[],
  query: string,
): PullRequestPickerOption[] {
  const text = query.trim()
  const matches = options.filter((option) => matchesWords(`${option.label} ${option.detail ?? ''}`, text))
  const ordered = text
    ? [...matches].sort((a, b) => Number(startsWithQuery(b.label, text)) - Number(startsWithQuery(a.label, text)))
    : matches
  const typed = text.replace(/^@/, '')
  if (!typed || singlePick(kind) || options.some((option) => same(option.value, typed) || same(option.label, typed)))
    return ordered
  return [...ordered, { value: typed, label: typed, custom: true }]
}

/**
 * The candidates with the people a search found added after the ones already listed, so typing a name reaches past the
 * first page the service gave. Labels and milestones are left alone.
 */
export function withFound(
  candidates: PullRequestCandidates,
  kind: PullRequestPickerKind,
  found: readonly PullRequestPerson[],
): PullRequestCandidates {
  if (kind !== 'reviewers' && kind !== 'assignees') return candidates
  const listed = candidates[kind]
  if (!listed || !found.length) return candidates
  const extra = found.filter((person) => !listed.some((entry) => same(entry.login, person.login)))
  return extra.length ? { ...candidates, [kind]: [...listed, ...extra] } : candidates
}

/** Whether typing in this picker should also ask the service, rather than only filter what it listed. */
export const searchesPeople = (kind: PullRequestPickerKind, query: string) =>
  (kind === 'reviewers' || kind === 'assignees') && query.trim().replace(/^@/, '').length >= 2

/** The choice after tapping one option: toggled among several, or the only one (tapped again, none). */
export function togglePick(kind: PullRequestPickerKind, chosen: readonly string[], value: string): string[] {
  if (has(chosen, value)) return chosen.filter((entry) => !same(entry, value))
  return singlePick(kind) ? [value] : [...chosen, value]
}

/** What to add and remove to go from `before` to `after`; nothing for a change of letter case alone. */
export function pickChange(before: readonly string[], after: readonly string[]) {
  return {
    add: after.filter((value) => !has(before, value)),
    remove: before.filter((value) => !has(after, value)),
  }
}

/** The candidates with one kind's choice in place, for showing a change before the service confirms it. */
export function withPick(
  candidates: PullRequestCandidates,
  kind: PullRequestPickerKind,
  chosen: readonly string[],
): PullRequestCandidates {
  const current =
    kind === 'milestone'
      ? { ...candidates.current, milestone: chosen[0] ?? null }
      : { ...candidates.current, [kind]: [...chosen] }
  return { ...candidates, current }
}

/** The write one kind's change becomes; null when nothing changed. */
export function pickWrite(
  kind: PullRequestPickerKind,
  before: readonly string[],
  after: readonly string[],
):
  | { kind: 'reviewers'; add: string[]; remove: string[] }
  | {
      kind: 'update'
      update:
        | { labels: { add: string[]; remove: string[] } }
        | { assignees: { add: string[]; remove: string[] } }
        | { milestone: string | null }
    }
  | null {
  const change = pickChange(before, after)
  if (!change.add.length && !change.remove.length) return null
  if (kind === 'reviewers') return { kind: 'reviewers', ...change }
  if (kind === 'milestone') return { kind: 'update', update: { milestone: after[0] ?? null } }
  return { kind: 'update', update: kind === 'labels' ? { labels: change } : { assignees: change } }
}

/** A label's colour as a CSS colour, or null for none or one the service sent malformed. */
export const labelColor = (color: string | undefined) =>
  color && /^[0-9a-f]{6}$/i.test(color) ? `#${color.toLowerCase()}` : null

/** The lists each picker is read from, the first one that names its own people or values first. */
const PICK_FEATURES: Record<PullRequestPickerKind, readonly ForgeFeature[]> = {
  reviewers: ['people', 'pull-requests', 'default-reviewers'],
  assignees: ['people', 'pull-requests'],
  labels: ['labels'],
  milestone: ['milestones'],
}

/**
 * What one picker shows above its list when the service refused or failed to send what it lists: a missing permission
 * before a failure to retry, since retrying will not fix it. Null when its lists all arrived.
 */
export function pickProblem(kind: PullRequestPickerKind, candidates: PullRequestCandidates): ForgeProblem | null {
  const problems = (candidates.problems ?? []).filter((problem) => PICK_FEATURES[kind].includes(problem.what))
  const rank = (problem: ForgeProblem) =>
    (problem.kind === 'missing-permission' ? 0 : 10) + PICK_FEATURES[kind].indexOf(problem.what)
  return [...problems].sort((a, b) => rank(a) - rank(b))[0] ?? null
}

/** Whether a people picker lists the recent pull requests' people because the service would not list its own. */
export const peopleFromRecent = (kind: PullRequestPickerKind, candidates: PullRequestCandidates) =>
  (kind === 'reviewers' || kind === 'assignees') && candidates.peopleFrom === 'recent-pull-requests'
