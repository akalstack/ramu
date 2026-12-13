import type { ChecksProposal } from '../checkSetup'
import { PRE_LAND_REVIEW, findingLine, reviewCost } from '@ramu/shared/landingReview'
import type { CheckName, DeliveryEntry, DeliveryRequester, DeliverySkip, DeliveryThread, DeployState } from '../ship'
import type { AgentEvent } from '../types/agent'

export type DeliveryEvent = Extract<AgentEvent, { kind: 'delivery' }>

/**
 * Each delivery's steps as one card at the place it started: the first event of a delivery stands for all of its
 * entries, in order, and its later events draw nothing. The card so updates in place while the delivery runs.
 */
export function foldDeliveries(events: readonly AgentEvent[]): Map<AgentEvent, DeliveryEvent | null> {
  const folded = new Map<AgentEvent, DeliveryEvent | null>()
  const cards = new Map<string, DeliveryEvent>()
  for (const event of events) {
    if (event.kind !== 'delivery') continue
    const card = cards.get(event.deliveryId)
    if (card) {
      card.entries.push(...event.entries)
      folded.set(event, null)
      continue
    }
    const first: DeliveryEvent = { ...event, entries: [...event.entries] }
    cards.set(event.deliveryId, first)
    folded.set(event, first)
  }
  return folded
}

/** Steps after which nothing more happens in this delivery, until the person tries it again. */
const ENDS = new Set<DeliveryEntry['step']>([
  'returned',
  'blocked',
  'done',
  'stopped',
  'landed',
  'reverted',
  // Waiting for the person to choose on the card.
  'checks-missing',
  'checks-cancelled',
  'checks-proposed',
])
/** What the person did to a delivery: noted between its steps, never the step under way. */
const ASIDES = new Set<DeliveryEntry['step']>(['skipped', 'unskipped', 'moved'])

/**
 * How a delivery stands: under way, landed, went back to the thread, could not land, stopped, or reverted; or, for a
 * project with no checks, asking how to go on (`checks`) or showing the checks Set up checks found (`proposed`).
 */
export type DeliveryOutcome =
  'running' | 'landed' | 'returned' | 'failed' | 'blocked' | 'stopped' | 'reverted' | 'checks' | 'proposed'

export function deliveryOutcome(entries: readonly DeliveryEntry[]): DeliveryOutcome {
  if (entries.some((entry) => entry.step === 'reverted')) return 'reverted'
  if (entries.some((entry) => entry.step === 'landed')) return 'landed'
  const last = entries.findLast((entry) => !ASIDES.has(entry.step))
  if (last?.step === 'returned') return last.waiting ? 'failed' : 'returned'
  if (last?.step === 'blocked') return 'blocked'
  if (last?.step === 'stopped') return 'stopped'
  if (last?.step === 'checks-missing' || last?.step === 'checks-cancelled') return 'checks'
  if (last?.step === 'checks-proposed') return 'proposed'
  return 'running'
}

/**
 * Where a delivery's checks card stands, for its controls: asking how to go on, finding checks (Cancel), or showing
 * what it found. Null once the person chose and the delivery went on, or when the project had checks.
 */
export type ChecksStage = { stage: 'ask' } | { stage: 'finding' } | { stage: 'proposed'; proposals: ChecksProposal[] }

export function checksStage(entries: readonly DeliveryEntry[]): ChecksStage | null {
  const last = entries.findLast((entry) => !ASIDES.has(entry.step))
  if (last?.step === 'checks-missing' || last?.step === 'checks-cancelled') return { stage: 'ask' }
  if (last?.step === 'finding-checks') return { stage: 'finding' }
  if (last?.step === 'checks-proposed') return { stage: 'proposed', proposals: last.proposals }
  return null
}

/** One line of the card: an English catalog key with `{0}`-style places, how it went, and what it adds below. */
export interface DeliveryLine {
  label: string
  values?: Record<string, string | number>
  /**
   * `live` is the step under way now; a finished step is `done`, `failed` when it went wrong, or `warning` for a risk
   * the person took, such as landing without CI.
   */
  state: 'done' | 'live' | 'failed' | 'warning'
  /** Files or a reason, shown under the line. */
  detail?: string
  /** The step's full output: the raw command and its log, shown when the person expands the line. */
  output?: string
  /** When the step started, and how long it took once it ended. */
  at: number
  ms?: number
  /** A live step the person may tell the delivery to go without. */
  skip?: DeliverySkip
  /** The CI run to open while waiting for it, or the pull request in the merge queue. */
  url?: string
  /** What `url` opens, when it is not a CI run. */
  urlLabel?: string
  /** The step this line stands for, so its card offers the right actions. */
  step: DeliveryEntry['step']
  /** Other threads the line names, for the card to link: the batch it lands with, or the thread bisecting blamed. */
  links?: DeliveryThread[]
  /** What the step cost, such as a pre-land review's model call: shown where the duration is. */
  cost?: string
  /** A deploy stage's place in `deliver.after` and where it stands, so its card offers that stage's controls. */
  deploy?: { stage: number; state: DeployState; logs?: string }
  /** The part of the delivery the step belongs to, so the card groups its steps. */
  phase: DeliveryPhaseKey
  /**
   * Set apart from an earlier line that reads the same in this try: the command's name, or a count. Shown as is after
   * the label, never translated.
   */
  qualifier?: string
  /** A sentence for the phase after landing, such as that CI runs the full suite on main now. */
  note?: string
}

const REQUESTED: Record<DeliveryRequester, string> = {
  person: 'You asked to deliver',
  thread: 'The thread asked to deliver',
  'ramu-chat': 'Ramu’s chat asked to deliver',
  other: 'Another thread asked to deliver',
  parent: 'The thread that started it asked to deliver',
  auto: 'Goal verified, so Ramu is delivering',
}

/** Each step as it reads while under way, and once finished. */
const STEP: Record<'regenerating' | 'bisecting' | 'landing' | 'reverting', { live: string; done: string }> = {
  regenerating: { live: 'Rebuilding generated files', done: 'Rebuilt generated files' },
  bisecting: { live: 'Finding the branch that fails', done: 'Found the branch that fails' },
  landing: { live: 'Landing on main', done: 'Landed on main' },
  reverting: { live: 'Reverting the landing', done: 'Reverted the landing' },
}

type CheckKind = 'install' | 'generate' | 'typecheck' | 'lint' | 'format' | 'test' | 'build' | 'other'

const CHECK_KINDS: [CheckKind, RegExp][] = [
  ['install', /\b(install|ci|i)\b|\bbundle\b|\bpip\b.*\binstall\b|\bgo mod download\b/],
  ['generate', /\b(generate|codegen|gen|rpc-results|prisma)\b/],
  ['typecheck', /\b(typecheck|type-check|tsc|mypy|pyright)\b/],
  ['lint', /\b(lint|eslint|clippy|ruff|vet)\b/],
  ['format', /\b(format|prettier|fmt)\b/],
  ['test', /\b(test|tests|vitest|jest|pytest|spec)\b/],
  ['build', /\b(build|compile)\b/],
]

/** What a check command does, read from each of its parts: `pnpm install && pnpm test` installs and tests. */
export function checkKinds(command: string): CheckKind[] {
  const kinds = command
    .split(/&&|\|\||;|\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => CHECK_KINDS.find(([, pattern]) => pattern.test(part))?.[0] ?? 'other')
  return [...new Set(kinds)]
}

const CHECK_LABELS: Record<Exclude<CheckKind, 'other'>, { live: string; done: string; failed: string }> = {
  install: {
    live: 'Installing dependencies',
    done: 'Installed dependencies',
    failed: 'Installing dependencies failed',
  },
  generate: {
    live: 'Rebuilding generated files',
    done: 'Rebuilt generated files',
    failed: 'Rebuilding generated files failed',
  },
  typecheck: { live: 'Type-checking', done: 'Type-checked', failed: 'Type check failed' },
  lint: { live: 'Linting', done: 'Linted', failed: 'Lint failed' },
  format: { live: 'Checking formatting', done: 'Checked formatting', failed: 'Formatting check failed' },
  test: { live: 'Running the tests', done: 'Ran the tests', failed: 'Tests failed' },
  build: { live: 'Building', done: 'Built the project', failed: 'Build failed' },
}

/**
 * A check as a person reads it, not as the shell does: `pnpm install --frozen-lockfile && pnpm test` reads "Installed
 * dependencies and ran checks". The raw command stays in the step's output.
 */
export function checkLabel(command: string | undefined, state: 'live' | 'done' | 'failed'): string {
  const kinds = command ? checkKinds(command) : []
  const known = kinds.filter((kind): kind is Exclude<CheckKind, 'other'> => kind !== 'other')
  if (kinds.includes('install') && kinds.length > 1)
    return state === 'live'
      ? 'Installing dependencies and running checks'
      : state === 'done'
        ? 'Installed dependencies and ran checks'
        : 'Installing dependencies or checks failed'
  if (known.length === 1 && kinds.length === 1) return CHECK_LABELS[known[0]!][state]
  return state === 'live' ? 'Running checks' : state === 'done' ? 'Checks passed' : 'Checks failed'
}

const NAMED: Record<'quick', { live: string; done: string; failed: string }> = {
  quick: { live: 'Quick check', done: 'Quick check', failed: 'Quick check failed' },
}

/** Words a package manager or task runner puts before a script's name. */
const RUNNERS = new Set(['pnpm', 'npm', 'yarn', 'bun', 'npx', 'bunx', 'run', 'exec', 'make', 'just', 'cargo', 'go'])
/** Script names that mean the whole suite, so they read as "Full test suite" rather than as their name. */
const SUITE_SCRIPTS = new Set(['check', 'checks', 'test', 'tests', 'ci', 'verify', 'validate', 'all'])

/**
 * The name a check command's script gives it: `pnpm test:desktop-smoke` reads "Desktop smoke test", `pnpm lint:css`
 * "Lint css". Null when it names the whole suite (`pnpm check`, `npm test`), only installs, or has no script to read.
 */
export function commandName(command: string): string | null {
  const parts = command
    .split(/&&|\|\||;|\n/)
    .map((part) => part.trim())
    .filter((part) => part && !checkKinds(part).every((kind) => kind === 'install'))
  if (parts.length !== 1) return null
  const words = parts[0]!.split(/\s+/)
  let script: string | undefined
  for (let index = 0; index < words.length; index++) {
    const word = words[index]!
    if (/^\w+=/.test(word) || RUNNERS.has(word)) continue
    if (word.startsWith('-')) {
      // A flag's value is the next word, as in `--filter @ramu/web`.
      if (!word.includes('=') && /^--?(filter|F|C|dir|prefix|workspace|w|p|package)$/.test(word)) index++
      continue
    }
    script = word
    break
  }
  if (!script) return null
  const base = script
    .split('/')
    .at(-1)!
    .replace(/\.(m?[jt]s|sh|py)$/, '')
  if (SUITE_SCRIPTS.has(base.toLowerCase())) return null
  let pieces = base.split(/[:_\-]+/).filter(Boolean)
  if (pieces.length > 1 && pieces[0] === 'test') pieces = [...pieces.slice(1), 'test']
  const name = pieces.join(' ')
  return name ? name[0]!.toUpperCase() + name.slice(1) : null
}

/**
 * A check's line, named by what it is for when the host said (`name`), else read from its command. A suite command
 * reads by the label the project gave it, else by its script's name, else as the full test suite.
 */
export function checkLine(
  command: string | undefined,
  name: CheckName | undefined,
  state: 'live' | 'done' | 'failed',
): { label: string; values?: Record<string, string | number> } {
  if (!name) return { label: checkLabel(command, state) }
  const named = (text: string) => ({ label: state === 'failed' ? '{0} failed' : '{0}', values: { 0: text } })
  switch (name.role) {
    case 'install':
      return { label: CHECK_LABELS.install[state] }
    case 'generated':
      return { label: CHECK_LABELS.generate[state] }
    case 'quick':
      return { label: NAMED.quick[state] }
    case 'related': {
      const values = { 0: name.files, ...(name.dir ? { 1: name.dir } : {}) }
      if (state === 'failed')
        return name.dir
          ? { label: 'Tests for what changed in {1} failed', values }
          : { label: 'Tests for what changed failed' }
      const one = name.files === 1
      return name.dir
        ? {
            label: one ? 'Tests for what changed in {1} (1 file)' : 'Tests for what changed in {1} ({0} files)',
            values,
          }
        : { label: one ? 'Tests for what changed (1 file)' : 'Tests for what changed ({0} files)', values }
    }
    case 'suite': {
      if (name.label) return named(name.label)
      const script = command ? commandName(command) : null
      if (script) return named(script)
      if (command && checkKinds(command).every((kind) => kind === 'install'))
        return { label: CHECK_LABELS.install[state] }
      return { label: state === 'failed' ? 'Full test suite failed' : 'Full test suite' }
    }
  }
}

const isCi = (command: string | undefined) => !command || command === 'CI' || command.startsWith('CI:')

const FILES_SHOWN = 8
const files = (list: readonly string[] | undefined) =>
  list?.length
    ? list.slice(0, FILES_SHOWN).join('\n') + (list.length > FILES_SHOWN ? `\n+${list.length - FILES_SHOWN}` : '')
    : undefined

const SKIPPED: Record<DeliverySkip, string> = {
  ci: 'You chose to land without waiting for CI',
  checks: 'You chose to land without checks',
}

const LANDED_WITHOUT: Record<DeliverySkip, string> = {
  ci: 'Landed without waiting for CI, as you chose.',
  checks: 'Landed without its checks, as you chose.',
}

type Draft = Omit<DeliveryLine, 'state' | 'at' | 'step' | 'phase'> & { state?: DeliveryLine['state'] }

/**
 * The card's lines, oldest first. A check that started and ended reads as one line, its result, with how long it took;
 * the newest step of a delivery still under way is live. What the person did along the way (a skip, a move) reads
 * between the steps without ending the one under way. `ended` reads them as a try a later one replaced, so none is live.
 */
export function deliveryLines(given: readonly DeliveryEntry[], ended = false): DeliveryLine[] {
  const entries = joinDeploys(joinReview(joinLatest(joinLatest(joinCi(given), 'main-ci'), 'merge-queue')))
  const lines: DeliveryLine[] = []
  // Each check's command, to set apart two checks that read the same.
  const commands = new Map<DeliveryLine, string>()
  const steps = entries.filter((entry) => !ASIDES.has(entry.step) && entry.step !== 'deploy')
  const current = steps.at(-1)
  const running =
    !ended &&
    !!current &&
    !ENDS.has(current.step) &&
    !(current.step === 'main-ci' && current.state !== 'running' && current.state !== 'outage') &&
    !(current.step === 'merge-queue' && current.state === 'dropped')
  entries.forEach((entry, index) => {
    const next = entries.slice(index + 1).find((candidate) => !ASIDES.has(candidate.step))
    // A check's start, and the wait for CI, fold into the line that says how it ended.
    if (entry.step === 'checking' && next?.step === 'check' && (!entry.command || entry.command === next.command))
      return
    if (entry.step === 'ci' && next?.step === 'check' && isCi(next.command)) return
    if (entry.step === 'landing' && next?.step === 'landed') return
    // A deploy stage is live by its own state, after the landing ended the rest of the delivery.
    if (entry.step === 'deploy') {
      const draft = deployLine(entry)
      lines.push({
        ...draft,
        state: draft.state ?? (DEPLOY_LIVE.has(entry.state) ? 'live' : 'done'),
        at: entry.at,
        step: entry.step,
        phase: 'after',
        deploy: { stage: entry.stage, state: entry.state, ...(entry.logs ? { logs: entry.logs } : {}) },
      })
      return
    }
    // The review runs beside the checks, so it stays live in its place while the checks go on below it.
    const live = (running && entry === current) || (running && entry.step === 'review' && entry.state === 'running')
    const started = entry.step === 'check' ? (startOf(entries, index) ?? entry.at) : entry.at
    let line = lineOf(entry, live)
    if (!line) return
    // A step the person skipped while it ran reads as skipped, not as passed.
    const skip = entry.step === 'ci' ? 'ci' : entry.step === 'checking' ? 'checks' : null
    if (skip && !live && skippedAfter(entries, index, skip))
      line = { ...line, label: skip === 'ci' ? 'Did not wait for CI' : 'Skipped the checks', state: 'warning' }
    // Stopped while it ran, it never finished, so it must not read as passed.
    else if (skip && !live && next?.step === 'stopped')
      line = { ...line, label: skip === 'ci' ? 'Stopped waiting for CI' : 'Stopped the checks' }
    const ended = TIMED.has(entry.step) ? (entry.step === 'check' ? entry.at : next?.at) : undefined
    lines.push({
      ...line,
      state: line.state ?? (live ? 'live' : 'done'),
      at: started,
      ...(ended !== undefined && ended > started && !live ? { ms: ended - started } : {}),
      step: entry.step,
      phase: phaseOf(entry, lines.at(-1)?.phase),
    })
    if ((entry.step === 'check' || entry.step === 'checking') && entry.command)
      commands.set(lines.at(-1)!, entry.command)
    if (entry.step === 'landed' && entry.keptMain)
      lines.push({
        label: entry.keptMain === 1 ? 'Kept main’s translation for 1 key' : 'Kept main’s translation for {0} keys',
        ...(entry.keptMain > 1 ? { values: { 0: entry.keptMain } } : {}),
        state: 'done',
        at: entry.at,
        step: entry.step,
        phase: 'land',
      })
  })
  // Asked and not yet in line: the next step shows as pending, so the card never stops at what the person did.
  if (running && JOINING.has(current.step)) {
    const last = lines.at(-1)
    if (last) last.state = 'done'
    lines.push({ label: 'Joining the line', state: 'live', at: current.at, step: 'queued', phase: 'queue' })
  }
  return distinct(lines, commands)
}

/**
 * The lines with no two alike: a line reading the same as an earlier one is set apart by its command's name, else its
 * shortened command, else a count.
 */
function distinct(lines: DeliveryLine[], commands: ReadonlyMap<DeliveryLine, string>): DeliveryLine[] {
  const seen = new Set<string>()
  const key = (line: DeliveryLine, qualifier?: string) =>
    JSON.stringify([line.label, line.values ?? null, qualifier ?? ''])
  lines.forEach((line) => {
    if (!seen.has(key(line))) {
      seen.add(key(line))
      return
    }
    const command = commands.get(line)
    const candidates = [
      ...(command ? [commandName(command), clipCommand(command)] : []),
      ...Array.from({ length: lines.length }, (_, index) => `(${index + 2})`),
    ]
    const qualifier = candidates.find(
      (candidate): candidate is string => !!candidate && !seen.has(key(line, candidate)),
    )!
    seen.add(key(line, qualifier))
    line.qualifier = qualifier
  })
  return lines
}

/** The parts of a delivery, in the order its card shows them. */
export const DELIVERY_PHASES = ['queue', 'merge', 'checks', 'land', 'after'] as const
export type DeliveryPhaseKey = (typeof DELIVERY_PHASES)[number]

/** English titles for each part of a delivery. */
export const PHASE_TITLES: Record<DeliveryPhaseKey, string> = {
  queue: 'Queue',
  merge: 'Merge main',
  checks: 'Checks',
  land: 'Land',
  after: 'After landing',
}

const PHASE_OF: Partial<Record<DeliveryEntry['step'], DeliveryPhaseKey>> = {
  requested: 'queue',
  retried: 'queue',
  queued: 'queue',
  fixing: 'queue',
  'checks-missing': 'queue',
  'checks-cancelled': 'queue',
  'checks-skipped': 'queue',
  'checks-saved': 'queue',
  'checks-proposed': 'queue',
  'finding-checks': 'queue',
  merging: 'merge',
  regenerating: 'merge',
  checking: 'checks',
  check: 'checks',
  ci: 'checks',
  review: 'checks',
  bisecting: 'checks',
  blamed: 'checks',
  landing: 'land',
  landed: 'land',
  'merge-queue': 'land',
  blocked: 'land',
  done: 'after',
  'main-ci': 'after',
  deploy: 'after',
  reverting: 'after',
  reverted: 'after',
}

/** Which part of a delivery a step belongs to; what the person did along the way stays in the part under way. */
function phaseOf(entry: DeliveryEntry, before: DeliveryPhaseKey | undefined): DeliveryPhaseKey {
  if (entry.step === 'returned') return entry.reason === 'conflict' ? 'merge' : 'checks'
  if ((entry.step === 'check' || entry.step === 'checking') && entry.name?.role === 'generated') return 'merge'
  return PHASE_OF[entry.step] ?? before ?? 'queue'
}

/** One part of a delivery as its card shows it: one line with how it stands and how long it took, its steps inside. */
export interface DeliveryPhase {
  key: DeliveryPhaseKey
  title: string
  lines: DeliveryLine[]
  /** Failed when a step failed, live while one runs, a warning for a risk taken, else done. */
  state: DeliveryLine['state']
  /** When its first step started, and when its last one ended once none is live. */
  at: number
  end?: number
  /** Sentences shown in the part as plain text, such as that CI runs the full suite on main now. */
  notes: string[]
}

/** A try's lines by part, in order, leaving out parts it never reached. */
export function deliveryPhases(lines: readonly DeliveryLine[]): DeliveryPhase[] {
  const phases = new Map<DeliveryPhaseKey, DeliveryPhase>()
  const phase = (key: DeliveryPhaseKey, at: number) => {
    let found = phases.get(key)
    if (!found) {
      found = { key, title: PHASE_TITLES[key], lines: [], state: 'done', at, notes: [] }
      phases.set(key, found)
    }
    return found
  }
  for (const line of lines) {
    phase(line.phase, line.at).lines.push(line)
    if (line.note) phase('after', line.at + (line.ms ?? 0)).notes.push(line.note)
  }
  const rank = { done: 0, warning: 1, live: 2, failed: 3 } as const
  for (const found of phases.values()) {
    found.state = found.lines.reduce<DeliveryLine['state']>(
      (state, line) => (rank[line.state] > rank[state] ? line.state : state),
      'done',
    )
    if (found.lines.length) found.at = Math.min(...found.lines.map((line) => line.at))
    if (found.state !== 'live' && found.lines.length)
      found.end = Math.max(...found.lines.map((line) => line.at + (line.ms ?? 0)))
  }
  return DELIVERY_PHASES.flatMap((key) => phases.get(key) ?? [])
}

/** What a landed delivery collapses to: where it landed, how long it took, and how CI on main or its deploys stand. */
export interface LandedSummary {
  label: string
  values: Record<string, string | number>
  ms?: number
  /** CI on main or the deploys after it, as an English catalog key. */
  after?: { label: string; values?: Record<string, string | number> }
  /** Something after landing failed, so the card stays open. */
  failed: boolean
}

const MAIN_CI: Record<Extract<DeliveryEntry, { step: 'main-ci' }>['state'], string> = {
  running: 'CI running',
  outage: 'CI waiting for runners',
  stalled: 'CI not followed',
  passed: 'CI passed',
  failed: 'CI failed',
}

export function landedSummary(entries: readonly DeliveryEntry[]): LandedSummary | null {
  const landed = entries.findLast(
    (entry): entry is Extract<DeliveryEntry, { step: 'landed' }> => entry.step === 'landed',
  )
  if (!landed || entries.some((entry) => entry.step === 'reverted')) return null
  // Timed from the newest ask, so a delivery tried again does not count the wait in between.
  const asked = entries.findLast((entry) => entry.step === 'requested' || entry.step === 'retried') ?? entries[0]
  const ci = entries.findLast((entry): entry is Extract<DeliveryEntry, { step: 'main-ci' }> => entry.step === 'main-ci')
  const deploys = deployPhase(entries)
  return {
    label: 'Landed on {0} as {1}',
    values: { 0: landed.branch, 1: landed.commit.slice(0, 7) },
    ...(asked && landed.at > asked.at ? { ms: landed.at - asked.at } : {}),
    ...(deploys
      ? { after: { label: DEPLOY_TITLES[deploys] } }
      : ci
        ? { after: { label: MAIN_CI[ci.state] } }
        : landed.ciAfter
          ? { after: { label: MAIN_CI.running } }
          : {}),
    failed: ci?.state === 'failed' || deploys === 'failed',
  }
}

/** What the card shows first when a step failed: the step, the end of its log, and the files it names. */
export interface DeliveryFailure {
  line: DeliveryLine
  excerpt?: string
  files: string[]
}

const EXCERPT_LINES = 12
const FILES_NAMED = 8
const FILE_PATTERN =
  /(?:^|[\s('"`])((?:[\w@.-]+\/)*[\w@.-]+\.(?:[cm]?[jt]sx?|json|css|md|py|rs|go|swift|kt|java|rb|ya?ml|toml|sh))(?::\d+(?::\d+)?)?/g

export function deliveryFailure(lines: readonly DeliveryLine[]): DeliveryFailure | null {
  const failed = lines.filter((line) => line.state === 'failed' && !line.deploy)
  // The step with a log says more than the line after it that only says the delivery went back.
  const line = failed.findLast((candidate) => candidate.output) ?? failed.at(-1)
  if (!line) return null
  const log = (line.output ?? '').split('\n').filter((text) => text.trim() && !text.startsWith('$ '))
  const files = new Set<string>()
  if (line.detail && !line.output)
    for (const text of line.detail.split('\n')) if (/[/.]/.test(text) && !/\s/.test(text)) files.add(text)
  for (const text of log)
    for (const match of text.matchAll(FILE_PATTERN)) if (!match[1]!.startsWith('.')) files.add(match[1]!)
  return {
    line,
    ...(log.length ? { excerpt: log.slice(-EXCERPT_LINES).join('\n') } : {}),
    files: [...files].slice(0, FILES_NAMED),
  }
}

/** Steps after which the delivery joins its line next. */
const JOINING = new Set<DeliveryEntry['step']>(['requested', 'retried', 'checks-skipped', 'checks-saved'])

/** Steps that take time, so their lines say how long. */
const TIMED = new Set<DeliveryEntry['step']>([
  'finding-checks',
  'fixing',
  'queued',
  'merging',
  'regenerating',
  'checking',
  'check',
  'ci',
  'bisecting',
  'landing',
  'reverting',
  'merge-queue',
])

/** States of a deploy stage that are under way, or wait on the person. */
const DEPLOY_LIVE = new Set<DeployState>(['approval', 'deploying', 'checking', 'rolling-back'])

/** Each deploy stage reads as one line at its first notice, saying its newest state. */
function joinDeploys(entries: readonly DeliveryEntry[]): DeliveryEntry[] {
  const joined: DeliveryEntry[] = []
  const stages = new Map<number, Extract<DeliveryEntry, { step: 'deploy' }>>()
  for (const entry of entries) {
    if (entry.step !== 'deploy') {
      joined.push(entry)
      continue
    }
    const line = stages.get(entry.stage)
    if (!line) {
      const first = { ...entry }
      stages.set(entry.stage, first)
      joined.push(first)
      continue
    }
    // A new attempt starts its clock again; a notice without an address keeps the one already known.
    const restarted = entry.state === 'deploying' && line.state !== 'deploying'
    Object.assign(line, {
      ...entry,
      at: restarted ? entry.at : line.at,
      url: entry.url ?? (entry.state === 'deploying' ? undefined : line.url),
      logs: entry.logs ?? line.logs,
      output: entry.output ?? (entry.state === 'deploying' ? undefined : line.output),
      error: entry.error,
    })
  }
  return joined
}

const deployWhere = (entry: Extract<DeliveryEntry, { step: 'deploy' }>) => ({
  0: entry.env,
  1: entry.label ?? entry.target,
})

function deployLine(entry: Extract<DeliveryEntry, { step: 'deploy' }>): Draft {
  const values = deployWhere(entry)
  const url = entry.url ? { url: entry.url, urlLabel: 'Open' } : {}
  const output = entry.output ? { output: entry.output } : {}
  switch (entry.state) {
    case 'waiting':
      return { label: 'Deploys to {0} on {1} next', values, state: 'done' }
    case 'approval':
      return { label: 'Ready to deploy to {0} on {1}', values }
    case 'deploying':
      return { label: 'Deploying to {0} on {1}', values, ...output }
    case 'checking':
      return { label: 'Checking {0} answers', values, ...url, ...output }
    case 'live':
      return { label: 'Live on {0}', values, ...url, ...output }
    case 'failed':
      return {
        label: 'Deploying to {0} on {1} failed',
        values,
        state: 'failed',
        ...(entry.error ? { detail: entry.error } : {}),
        ...url,
        ...output,
      }
    case 'rolling-back':
      return { label: 'Rolling back {0}', values, ...output }
    case 'rolled-back':
      return { label: 'Rolled back {0}', values, state: 'warning', ...output }
    case 'skipped':
      return { label: 'Skipped deploying to {0}', values, state: 'warning' }
  }
}

/**
 * Where a delivery's deploy stages stand, for the card's title: one under way or waiting on the person, the last one
 * live, one failed, or null before any stage (or without `deliver.after`).
 */
export function deployPhase(entries: readonly DeliveryEntry[]): 'deploying' | 'approval' | 'live' | 'failed' | null {
  const stages = joinDeploys(entries).filter(
    (entry): entry is Extract<DeliveryEntry, { step: 'deploy' }> => entry.step === 'deploy',
  )
  if (!stages.length) return null
  if (stages.some((stage) => stage.state === 'failed')) return 'failed'
  if (stages.some((stage) => stage.state === 'approval')) return 'approval'
  if (stages.some((stage) => DEPLOY_LIVE.has(stage.state) || stage.state === 'waiting')) return 'deploying'
  return stages.some((stage) => stage.state === 'live') ? 'live' : null
}

/** English titles for a delivery whose deploy stages are what it does now. */
export const DEPLOY_TITLES: Record<NonNullable<ReturnType<typeof deployPhase>>, string> = {
  deploying: 'Deploying',
  approval: 'Ready to deploy',
  live: 'Live',
  failed: 'Deploy failed',
}

/** A later notice of the same wait for CI, such as its run's address, joins the first one. */
function joinCi(entries: readonly DeliveryEntry[]): DeliveryEntry[] {
  const joined: DeliveryEntry[] = []
  let wait: Extract<DeliveryEntry, { step: 'ci' }> | null = null
  for (const entry of entries) {
    if (entry.step === 'ci' && wait) {
      if (entry.url) wait.url = entry.url
      if (entry.outage) wait.outage = entry.outage
      continue
    }
    if (entry.step === 'ci') {
      wait = { ...entry }
      joined.push(wait)
      continue
    }
    if (!ASIDES.has(entry.step)) wait = null
    joined.push(entry)
  }
  return joined
}

/** The review reads as one line where it started, saying how it stands now, so it never jumps as it ends. */
function joinReview(entries: readonly DeliveryEntry[]): DeliveryEntry[] {
  const joined: DeliveryEntry[] = []
  let line: Extract<DeliveryEntry, { step: 'review' }> | null = null
  for (const entry of entries) {
    if (entry.step !== 'review') {
      // A new attempt (merging again) starts a new review line.
      if (entry.step === 'merging') line = null
      joined.push(entry)
      continue
    }
    if (line) {
      Object.assign(line, { ...entry, at: line.at })
      continue
    }
    line = { ...entry }
    joined.push(line)
  }
  return joined
}

/**
 * A step followed after it began, CI on main or the merge queue, reads as one line where it started, saying how it
 * stands now.
 */
function joinLatest(entries: readonly DeliveryEntry[], step: 'main-ci' | 'merge-queue'): DeliveryEntry[] {
  const joined: DeliveryEntry[] = []
  let line: Extract<DeliveryEntry, { step: 'main-ci' | 'merge-queue' }> | null = null
  for (const entry of entries) {
    if (entry.step !== step) {
      // A new attempt joins the merge queue again, on a line of its own.
      if (step === 'merge-queue' && (entry.step === 'merging' || entry.step === 'returned')) line = null
      joined.push(entry)
      continue
    }
    if (!line) {
      line = { ...entry }
      joined.push(line)
      continue
    }
    // Each notice says the whole state; what it leaves out (a position, an outage) is over.
    Object.assign(line, { position: undefined, outage: undefined, ...entry, at: line.at, url: entry.url ?? line.url })
  }
  // CI on main moves to the end, so it is what the card shows under way while CI runs.
  if (step === 'main-ci' && line && joined.at(-1) !== line) joined.push(...joined.splice(joined.indexOf(line), 1))
  return joined
}

/** Whether the person skipped the step at `index` before the next step began. */
function skippedAfter(entries: readonly DeliveryEntry[], index: number, skip: DeliverySkip): boolean {
  for (const entry of entries.slice(index + 1)) {
    if (!ASIDES.has(entry.step)) return false
    if (entry.step === 'skipped' && entry.skip === skip) return true
  }
  return false
}

/** When the check that ended at `index` started: its `checking`, or the wait for CI it ends. */
function startOf(entries: readonly DeliveryEntry[], index: number): number | undefined {
  const entry = entries[index]!
  for (let at = index - 1; at >= 0; at--) {
    const before = entries[at]!
    if (ASIDES.has(before.step)) continue
    if (before.step === 'checking' || before.step === 'ci') return before.at
    break
  }
  return entry.step === 'check' ? undefined : entry.at
}

const CI_AFTER = 'Only the quick check and the tests for what changed ran first; CI runs the full suite on main now.'
const OUTAGE_DETAIL = 'The Git host ran none of its jobs, so Ramu retries the run. This is not a failure of the change.'

/** A command as a line names it: short enough for one line, the full one in its output. */
const clipCommand = (command: string) => (command.length > 60 ? `${command.slice(0, 59)}…` : command)

/** A check that failed only in its tests and passed when they ran again: it landed, and the tests count as flaky. */
function flakyLine(flaky: readonly string[]): Draft {
  if (!flaky.length) return { label: 'Passed on retry: a flaky check', state: 'warning' }
  return {
    label: flaky.length === 1 ? 'Passed on retry: 1 flaky test' : 'Passed on retry: {0} flaky tests',
    ...(flaky.length > 1 ? { values: { 0: flaky.length } } : {}),
    state: 'warning',
    detail: files(flaky),
  }
}

const REVIEW_TRUNCATED = 'The change was large, so the review read only its first part.'

function reviewLine(entry: Extract<DeliveryEntry, { step: 'review' }>, live: boolean): Draft {
  const review = entry.review
  const blocking = review?.findings.filter((finding) => finding.severity === 'blocking') ?? []
  const notes = review?.findings.filter((finding) => finding.severity === 'note') ?? []
  const cost = reviewCost(review?.costUsd)
  const more = {
    ...(cost ? { cost } : {}),
    ...(review?.findings.length || review?.truncated
      ? {
          detail: [
            ...[...blocking, ...notes].slice(0, FILES_SHOWN).map(findingLine),
            ...(review.truncated ? [REVIEW_TRUNCATED] : []),
          ].join('\n'),
        }
      : {}),
    ...(review?.findings.length
      ? {
          output: review.findings
            .map((finding) => `[${finding.severity} · ${finding.kind}] ${findingLine(finding)}`)
            .join('\n'),
        }
      : {}),
  }
  switch (entry.state) {
    case 'running':
      return { label: live ? 'Reviewing the change about to land' : 'Review did not finish' }
    case 'failed':
      return { label: 'The review could not run, so the landing went on without it', state: 'warning', ...more }
    case 'blocked':
      return {
        label: blocking.length === 1 ? 'Review found 1 blocking problem' : 'Review found {0} blocking problems',
        ...(blocking.length === 1 ? {} : { values: { 0: blocking.length } }),
        state: 'failed',
        ...more,
      }
    case 'passed':
      return notes.length
        ? {
            label: notes.length === 1 ? 'Review passed with 1 note' : 'Review passed with {0} notes',
            ...(notes.length === 1 ? {} : { values: { 0: notes.length } }),
            ...more,
          }
        : { label: 'Review found nothing to fix', ...more }
  }
}

function mainCiLine(entry: Extract<DeliveryEntry, { step: 'main-ci' }>, live: boolean): Draft {
  const url = entry.url ? { url: entry.url } : {}
  switch (entry.state) {
    case 'running':
      return { label: live ? 'CI is running the full suite on main' : 'CI ran the full suite on main', ...url }
    case 'outage':
      return {
        label: 'Waiting for {0} runners on main',
        values: { 0: entry.host ?? 'CI' },
        detail: OUTAGE_DETAIL,
        ...url,
      }
    case 'stalled':
      return {
        label: entry.host
          ? '{0} ran none of CI’s jobs on main, so Ramu stopped following it'
          : 'CI did not finish on main, so Ramu stopped following it',
        ...(entry.host ? { values: { 0: entry.host } } : {}),
        state: 'warning',
        ...url,
      }
    case 'passed':
      return { label: 'CI passed on main', ...url }
    case 'failed':
      return {
        label: entry.command ? 'CI failed on main: {0}' : 'CI failed on main',
        ...(entry.command ? { values: { 0: entry.command } } : {}),
        state: 'failed',
        detail: 'Handed to the thread to fix; Revert takes the landing back.',
        ...url,
      }
  }
}

const PULL_REQUEST = 'Pull request'

function mergeQueueLine(entry: Extract<DeliveryEntry, { step: 'merge-queue' }>, live: boolean): Draft {
  const url = { url: entry.url, urlLabel: PULL_REQUEST }
  if (entry.state === 'dropped')
    return {
      label: 'Removed from the merge queue',
      state: 'failed',
      ...(entry.reason ? { detail: entry.reason } : {}),
      ...url,
    }
  if (!live) return { label: 'Went through the merge queue as #{0}', values: { 0: entry.number }, ...url }
  if (entry.outage)
    return {
      label: 'In merge queue · waiting for {0} runners',
      values: { 0: entry.outage.host },
      detail: OUTAGE_DETAIL,
      ...url,
    }
  if (entry.state === 'waiting')
    return { label: 'Waiting for its checks to join the merge queue', detail: MERGE_QUEUE_DETAIL, ...url }
  if (entry.state === 'mergeable') return { label: 'In merge queue · checks passed, merging', ...url }
  return {
    ...(entry.position
      ? { label: 'In merge queue · position {0}', values: { 0: entry.position } }
      : { label: 'In merge queue' }),
    ...(entry.state === 'checking' ? { detail: 'The queue is running its checks.' } : { detail: MERGE_QUEUE_DETAIL }),
    ...url,
  }
}

const MERGE_QUEUE_DETAIL = 'Main takes changes only through the merge queue, so its checks there decide the landing.'

function lineOf(entry: DeliveryEntry, live: boolean): Draft | null {
  switch (entry.step) {
    case 'requested':
      return { label: REQUESTED[entry.by] }
    case 'retried':
      return { label: 'You asked to try again' }
    case 'queued':
      return entry.position > 1
        ? { label: entry.again ? 'Back in line · {0} ahead' : 'In line · {0} ahead', values: { 0: entry.position - 1 } }
        : { label: entry.again ? 'Back in line · next' : 'In line · next' }
    case 'merging': {
      const count = entry.others?.length ?? entry.with?.length ?? 0
      if (!count) return { label: live ? 'Merging main into the branch' : 'Merged main into the branch' }
      return {
        label: count === 1 ? 'Landing with 1 other thread' : 'Landing with {0} other threads',
        values: { 0: count },
        ...(entry.others?.length ? { links: entry.others } : { detail: entry.with!.join('\n') }),
      }
    }
    case 'regenerating':
    case 'bisecting':
    case 'landing':
    case 'reverting':
      return { label: live ? STEP[entry.step].live : STEP[entry.step].done }
    case 'ci':
      if (entry.outage)
        return {
          label: live ? 'Waiting for {0} runners' : 'Waited for {0} runners',
          values: { 0: entry.outage.host },
          detail: OUTAGE_DETAIL,
          ...(live ? { skip: 'ci' as const } : {}),
          ...(entry.url ? { url: entry.url } : {}),
        }
      return {
        label: live ? 'Waiting for CI' : 'Waited for CI',
        ...(live ? { skip: 'ci' as const } : {}),
        ...(entry.url ? { url: entry.url } : {}),
      }
    case 'checking':
      return {
        ...checkLine(entry.command, entry.name, live ? 'live' : 'done'),
        ...(entry.command ? { output: `$ ${entry.command}` } : {}),
        ...(live ? { skip: 'checks' as const } : {}),
      }
    case 'check': {
      if (isCi(entry.command))
        return entry.ok
          ? { label: 'CI passed' }
          : {
              label: entry.command?.startsWith('CI:') ? 'CI failed: {0}' : 'CI failed',
              ...(entry.command?.startsWith('CI:') ? { values: { 0: entry.command.slice(3).trim() } } : {}),
              state: 'failed',
              ...(entry.output ? { output: entry.output } : {}),
            }
      const output = [`$ ${entry.command}`, entry.output].filter(Boolean).join('\n')
      if (entry.ok && entry.flaky) return { ...flakyLine(entry.flaky), output }
      return entry.ok
        ? { ...checkLine(entry.command, entry.name, 'done'), output }
        : { ...checkLine(entry.command, entry.name, 'failed'), state: 'failed', output }
    }
    case 'landed':
      if (entry.queue)
        return {
          label: 'Merged by the queue into {0} as {1}',
          values: { 0: entry.branch, 1: entry.commit.slice(0, 7) },
          url: entry.queue.url,
          urlLabel: PULL_REQUEST,
        }
      return {
        label: entry.pushed ? 'Landed on {0} as {1}, pushed' : 'Landed on {0} as {1}',
        values: { 0: entry.branch, 1: entry.commit.slice(0, 7) },
        ...(entry.skipped?.length || entry.settled?.length
          ? {
              detail: [
                ...(entry.skipped ?? []).map((skip) => LANDED_WITHOUT[skip]),
                ...(entry.settled?.length ? [files(entry.settled)!] : []),
              ].join('\n'),
            }
          : {}),
        ...(entry.ciAfter ? { note: CI_AFTER } : {}),
        ...(entry.skipped?.length ? { state: 'warning' as const } : {}),
      }
    case 'blamed':
      return entry.self
        ? {
            label: 'Bisecting found this thread makes {0} fail; the others land without it',
            values: { 0: clipCommand(entry.command) },
            state: 'failed',
          }
        : {
            label: 'Bisecting blamed {0}: {1} fails with it, so it stays out',
            values: { 0: entry.thread.title, 1: clipCommand(entry.command) },
            links: [entry.thread],
          }
    case 'main-ci':
      return mainCiLine(entry, live)
    case 'merge-queue':
      return mergeQueueLine(entry, live)
    case 'review':
      return reviewLine(entry, live)
    case 'skipped':
      return { label: SKIPPED[entry.skip], state: 'warning' }
    case 'unskipped':
      return { label: 'New commits since you skipped, so its checks run again' }
    case 'moved':
      return entry.position > 1
        ? { label: 'You moved it to place {0} in line', values: { 0: entry.position } }
        : { label: 'You moved it to the front of the line' }
    case 'stopped':
      return { label: 'You stopped it; the branch and its commits are as they were' }
    case 'reverted':
      return {
        label: entry.pushed ? 'Reverted on {0} as {1}, pushed' : 'Reverted on {0} as {1}',
        values: { 0: entry.branch, 1: entry.commit.slice(0, 7) },
      }
    case 'returned':
      if (entry.command === PRE_LAND_REVIEW)
        return entry.waiting
          ? { label: 'The review blocked it', state: 'failed' }
          : { label: 'The review blocked it, handed back to the thread', state: 'failed' }
      if (entry.waiting)
        return entry.reason === 'conflict'
          ? { label: 'Conflicts with main', state: 'failed', detail: files(entry.files) }
          : { label: 'Checks failed', state: 'failed' }
      return entry.reason === 'conflict'
        ? { label: 'Conflicts with main, handed back to the thread', state: 'failed', detail: files(entry.files) }
        : { label: 'Checks failed, handed back to the thread', state: 'failed' }
    case 'fixing':
      return { label: live ? 'The agent is fixing it, then it rejoins the line' : 'The agent fixed it' }
    case 'blocked':
      return { label: 'Could not land', state: 'failed', detail: entry.reason }
    case 'done':
      return { label: 'Moved to Done' }
    case 'deploy':
      return deployLine(entry)
    case 'checks-missing':
      return {
        label: 'This project has no checks to run before landing',
        state: 'warning',
        ...(entry.repos.length > 1 ? { detail: entry.repos.join('\n') } : {}),
      }
    case 'finding-checks':
      return { label: live ? 'Finding the project’s checks and trying them' : 'Found and tried the project’s checks' }
    case 'checks-proposed': {
      const tried = entry.proposals.flatMap((proposal) => proposal.tried)
      const passed = entry.proposals.reduce((count, proposal) => count + proposal.checks.length, 0)
      const failed = tried.filter((check) => !check.ok)
      const errors = entry.proposals.flatMap((proposal) => (proposal.error ? [proposal.error] : []))
      return {
        label: passed ? (passed === 1 ? 'Found 1 check that passes' : 'Found {0} checks that pass') : 'No check passed',
        ...(passed > 1 ? { values: { 0: passed } } : {}),
        ...(passed ? {} : { state: 'failed' as const }),
        ...(failed.length || errors.length
          ? { detail: [...errors, ...failed.map((check) => check.command)].join('\n') }
          : {}),
        ...(tried.length
          ? {
              output: tried
                .map((check) => [`$ ${check.command}`, check.ok ? 'passed' : check.output || 'failed'].join('\n'))
                .join('\n\n'),
            }
          : {}),
      }
    }
    case 'checks-cancelled':
      return { label: 'You cancelled setting up checks' }
    case 'checks-skipped':
      return {
        label: entry.always
          ? 'You chose to deliver without checks, and not to be asked again in this project'
          : 'You chose to deliver without checks',
        state: 'warning',
      }
    case 'checks-saved':
      return {
        label: 'Saved the checks to {0} on the thread’s branch',
        values: { 0: entry.files.join(', ') },
        detail: entry.checks.join('\n'),
      }
  }
}

/** The card's title, by how the delivery stands. */
export const DELIVERY_TITLES: Record<DeliveryOutcome, string> = {
  running: 'Delivering',
  landed: 'Delivered',
  returned: 'Delivery handed back',
  failed: 'Delivery failed',
  blocked: 'Delivery stopped',
  stopped: 'You stopped this delivery',
  reverted: 'Delivered, then reverted',
  checks: 'No checks set up',
  proposed: 'Checks to run before landing',
}

/** How long a step took or has run, short: "42s", "3m", "1h 5m". */
export function stepDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}
