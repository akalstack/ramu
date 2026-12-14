import type { ChecksProposal } from './checkSetup'
import type { PullRequestInfo } from './types'
import type { ShipActivity, ShipProjectStatus } from './types/ship'

// Ship carries a thread's change toward a finish line: fixing checks and handling review rounds without the person
// pressing each step, and stopping where the project says. Decisions (approving, merging, production) stay theirs.

/**
 * In the order a change reaches them; a later one includes every earlier one. `main` lands on the default branch with
 * no pull request: it sits after `merged`, so a repository that stops shipping at review or earlier rules it out.
 */
export const FINISH_LINES = ['pull-request', 'review', 'merged', 'main', 'preview', 'live'] as const
export type FinishLine = (typeof FINISH_LINES)[number]

/** Finish lines carried by a pull request; `main` is the one Ramu lands itself. */
export const viaPullRequest = (line: FinishLine): boolean => line !== 'main'

/**
 * English copy keys for each finish line, translated where they are shown. Each names what happens, so two lines that
 * both end on main read apart; the stored values stay as they were.
 */
export const FINISH_LINE_LABEL: Record<FinishLine, string> = {
  'pull-request': 'Pull request (you merge)',
  review: 'Approved pull request (you merge)',
  merged: 'Merge pull request after checks',
  main: 'Land on main (no PR)',
  preview: 'Merge and deploy a preview',
  live: 'Live in production',
}

/**
 * What Ramu does once a thread finishes with this finish line, and what is left for the person, in one or two plain
 * sentences. The options it depends on (merging by itself, pushing main) change the second sentence.
 */
export function finishLineHelp(
  finishLine: FinishLine,
  options: Pick<ShipOptions, 'autoMerge' | 'push'>,
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  switch (finishLine) {
    case 'pull-request':
      return t('Ramu opens a pull request and fixes failing checks until they pass. You review and merge it.')
    case 'review':
      return t(
        'Ramu opens a pull request, fixes failing checks and answers review comments until it is approved. You merge it.',
      )
    case 'merged':
      return options.autoMerge
        ? t(
            'Ramu opens a pull request, fixes failing checks and answers reviews, then merges it once it is approved and its checks pass. You only approve it.',
          )
        : t(
            'Ramu opens a pull request, fixes failing checks and answers reviews. Once it is approved and its checks pass, Ramu asks you to merge it.',
          )
    case 'main':
      return options.push
        ? t(
            'Ramu merges the work into main itself, with no pull request, after the project’s checks pass, then pushes main. A conflict or a failing check goes back to the thread.',
          )
        : t(
            'Ramu merges the work into main itself, with no pull request, after the project’s checks pass. You push main when you want to.',
          )
    case 'preview':
      return t(
        'Ramu takes the pull request through checks and review to a merge, then deploys a preview or staging build and checks it. Production stays yours.',
      )
    case 'live':
      return t(
        'Ramu takes the pull request through checks and review to a merge, then deploys to production and checks the live address. The first production deploy asks you.',
      )
  }
}

/** The earlier of two finish lines; a missing one sets no limit. */
export function earlierFinishLine(a: FinishLine, b: FinishLine | null | undefined): FinishLine {
  if (!b) return a
  return FINISH_LINES.indexOf(b) < FINISH_LINES.indexOf(a) ? b : a
}

export interface ShipLimits {
  /** Rounds of fixing failing checks the loop runs before asking the person. */
  maxCiFixes: number
  /** Rounds of review comments the loop answers before asking the person. */
  maxReviewRounds: number
}

export const DEFAULT_SHIP_LIMITS: ShipLimits = { maxCiFixes: 3, maxReviewRounds: 5 }

/**
 * What Ship may do for a project without stopping for the person. Each is one step a person would otherwise press,
 * and each is listed afterwards in Needs you's Done.
 */
export interface ShipOptions {
  /** Deliver a thread's work by itself once its goal is verified, instead of waiting for the person to ask. */
  autoShip: boolean
  /** After a review round, post the replies that only report a fix; ones that disagree or ask still wait. */
  sendReplies: boolean
  /** Turn on the Git host's own auto-merge once approved, so its branch protection still decides. */
  autoMerge: boolean
  /** After the project's first production deploy was allowed, later ones in a shipping thread run without asking. */
  autoDeploy: boolean
  /** After landing on main without a pull request, push main to the Git host. */
  push: boolean
  /** Once delivered, archive the thread and remove its worktree and branch. */
  archive: boolean
}
/** In the order their steps happen. */
export const SHIP_OPTIONS = [
  'autoShip',
  'sendReplies',
  'autoMerge',
  'push',
  'autoDeploy',
  'archive',
] as const satisfies readonly (keyof ShipOptions)[]

/**
 * A reviewer hears about a fix at once, and a personal project keeps deploying; merging is the one a person opts into.
 * Shipping by itself, pushing main and archiving start off, so a project nobody chose for works as it always did.
 */
export const DEFAULT_SHIP_OPTIONS: ShipOptions = {
  autoShip: false,
  sendReplies: true,
  autoMerge: false,
  autoDeploy: true,
  push: false,
  archive: false,
}

/** English copy keys for each option, translated where they are shown. */
export const SHIP_OPTION_LABEL: Record<keyof ShipOptions, { title: string; help: string }> = {
  autoShip: {
    title: 'Ship when a thread finishes',
    help: 'When a thread’s goal is verified, Ramu delivers its work without you asking.',
  },
  push: {
    title: 'Push after merging',
    help: 'Pushes main to the Git host after the work lands.',
  },
  archive: {
    title: 'Archive when delivered',
    help: 'Archives the thread and removes its worktree and branch once the work is delivered.',
  },
  sendReplies: {
    title: 'Send replies that report a fix',
    help: 'After a review round, replies saying what was fixed go out at once. Replies that disagree or ask a question wait for you.',
  },
  autoMerge: {
    title: 'Merge when approved',
    help: 'Turns on the Git host’s auto-merge once the pull request is approved, so it merges when its checks pass and branch protection allows.',
  },
  autoDeploy: {
    title: 'Deploy to production without asking again',
    help: 'The first production deploy of this project asks. Later ones from a shipping thread run on their own and check the live address.',
  },
}

/** Finish lines whose end Ramu can tell, so a thread can be archived once it gets there. */
const ARCHIVABLE: readonly FinishLine[] = ['merged', 'main', 'live']

/**
 * The options a finish line gives a say in, in the order their steps happen: shipping by itself always, replies once
 * people review, merging once the line reaches it, pushing only when Ramu lands on main, production only when it ends
 * there, and archiving where Ramu sees the end.
 */
export function shipOptionsFor(finishLine: FinishLine): (keyof ShipOptions)[] {
  const at = FINISH_LINES.indexOf(finishLine)
  const reaches = (line: FinishLine) => viaPullRequest(finishLine) && at >= FINISH_LINES.indexOf(line)
  const applies: Record<keyof ShipOptions, boolean> = {
    autoShip: true,
    sendReplies: reaches('review'),
    autoMerge: reaches('merged'),
    push: finishLine === 'main',
    autoDeploy: finishLine === 'live',
    archive: ARCHIVABLE.includes(finishLine),
  }
  return SHIP_OPTIONS.filter((option) => applies[option])
}

/**
 * One option as a project's Ship settings show it: whether it is on, whether the repository keeps it with a person,
 * and the line under its title. The same on every device.
 */
export function shipOptionRow(
  status: Pick<ShipProjectStatus, 'options' | 'forbidden' | 'deployedOnce'> &
    Partial<Pick<ShipProjectStatus, 'sources'>>,
  option: keyof ShipOptions,
  t: (key: string, values?: Record<string, string | number>) => string,
): { title: string; help: string; on: boolean; locked: boolean; source: string | null } {
  const locked = status.forbidden.includes(option)
  const source = status.sources?.options[option]
  return {
    source: source ? t(SETTING_SOURCE_LABEL[source]) : null,
    title: t(SHIP_OPTION_LABEL[option].title),
    help: locked
      ? t('This repository’s ramu.json keeps this with a person.')
      : option === 'autoDeploy' && status.options.autoDeploy && !status.deployedOnce
        ? `${t(SHIP_OPTION_LABEL[option].help)} ${t('Applies after the first production deploy is allowed.')}`
        : t(SHIP_OPTION_LABEL[option].help),
    on: status.options[option],
    locked,
  }
}

/**
 * The options in force: the person's choices over the defaults, with anything the repository's committed `ramu.json`
 * forbids turned off. A repository can only take a step back to the person, never give one away.
 */
export function shipOptions(
  chosen: Partial<ShipOptions> | undefined,
  forbidden: Partial<Record<keyof ShipOptions, boolean>> = {},
): ShipOptions {
  const merged = { ...DEFAULT_SHIP_OPTIONS, ...chosen }
  return Object.fromEntries(SHIP_OPTIONS.map((key) => [key, merged[key] && !forbidden[key]])) as unknown as ShipOptions
}
export const MAX_SHIP_ROUNDS = 20

/** What Ramu can tell about a repository without asking the person. */
interface ShipRepository {
  /** The repository is on a Git host that has pull requests. */
  onGitHost: boolean
  /** It belongs to the signed-in account rather than an organization or someone else. */
  personal: boolean
  /** The project has a live address to check after a production deploy. */
  liveAddress: boolean
}

/**
 * The finish line a project starts with: a team's repository stops where people review, a personal one goes as far as
 * Ramu can check it. Without a Git host there is no pull request to stop at, so the loop ends with its commits.
 */
export function defaultFinishLine(repository: ShipRepository): FinishLine {
  if (!repository.onGitHost) return 'pull-request'
  if (!repository.personal) return 'review'
  return repository.liveAddress ? 'live' : 'merged'
}

/** What Ramu reads from a repository to recommend how a project's threads end. */
export interface DeliveryFacts {
  /** The repository has a Git remote at all. */
  hasRemote: boolean
  /** It belongs to the signed-in account and nobody else has committed to its default branch lately. */
  solo: boolean
  /** The Git host protects its default branch. */
  protectedBranch: boolean
  /** The project has a live address to check after a production deploy. */
  liveAddress: boolean
}

/** A finish line and the options that go with it, as Ramu recommends them, with the one line saying why. */
export interface DeliveryRecommendation {
  finishLine: FinishLine
  options: ShipOptions
  /** English copy key, translated where it is shown. */
  reason: string
}

/**
 * How a new project's threads should end. A project only its owner works on lands straight on main; a team's, or one
 * whose main is protected, goes through a merged pull request; one with a live address goes all the way to production.
 * Each ships by itself and archives the thread once delivered.
 */
export function recommendDelivery(facts: DeliveryFacts): DeliveryRecommendation {
  const options = (finishLine: FinishLine, push = false): ShipOptions => ({
    ...DEFAULT_SHIP_OPTIONS,
    autoShip: true,
    archive: ARCHIVABLE.includes(finishLine),
    push,
  })
  if (facts.liveAddress && facts.hasRemote)
    return {
      finishLine: 'live',
      options: options('live'),
      reason: 'It has a live address, so finished work goes all the way to production.',
    }
  if (!facts.hasRemote)
    return {
      finishLine: 'main',
      options: options('main', true),
      reason: 'It has no Git remote, so finished work lands straight on main.',
    }
  if (facts.protectedBranch || !facts.solo)
    return {
      finishLine: 'merged',
      options: options('merged'),
      reason: facts.protectedBranch
        ? 'Its main branch is protected, so work goes through a pull request that gets merged.'
        : 'Other people work on it, so work goes through a pull request that gets merged.',
    }
  return {
    finishLine: 'main',
    options: options('main', true),
    reason: 'Only you work on it and main is not protected, so finished work lands on main and is pushed.',
  }
}

/**
 * What a delivery does now: merging the default branch in, rebuilding generated files, running checks, landing, or
 * waiting in the Git host's merge queue, which lands it.
 */
export type DeliveryStep = 'merging' | 'regenerating' | 'checking' | 'ci' | 'bisecting' | 'landing' | 'merge-queue'

/** A step the person may tell a delivery to go without: waiting for CI, or the project's checks before landing. */
export type DeliverySkip = 'ci' | 'checks'

/** How Deliver takes a thread's work: a pull request, landing on main here, or landing and pushing. */
export type DeliveryMode = 'pr' | 'merge' | 'push'

/** Delivery modes from the most careful to the least. */
const DELIVERY_MODES = ['pr', 'merge', 'push'] as const satisfies readonly DeliveryMode[]

/** The more careful of two delivery modes; a missing one sets no limit. */
export function carefulMode(a: DeliveryMode, b: DeliveryMode | null | undefined): DeliveryMode {
  if (!b) return a
  return DELIVERY_MODES.indexOf(b) < DELIVERY_MODES.indexOf(a) ? b : a
}

/** The mode a finish line delivers with: a pull request, or landing on main here, pushed when the person allows it. */
const lineMode = (line: FinishLine, push: boolean): DeliveryMode =>
  viaPullRequest(line) ? 'pr' : push ? 'push' : 'merge'

/**
 * Where a delivery setting's value comes from, the same on every device: the person's choice on this host, a
 * repository's committed `ramu.json`, or Ramu's default (or suggestion) when neither says.
 */
export type SettingSource = 'you' | 'ramu.json' | 'default'

/** English copy keys for each source, translated where they are shown. */
export const SETTING_SOURCE_LABEL: Record<SettingSource, string> = {
  you: 'Set by you',
  'ramu.json': 'From ramu.json',
  default: 'Default',
}

/** What one repository's committed `ramu.json` says about how its work is delivered. */
export interface RepositoryDelivery {
  /** `deliver.mode`. */
  mode?: DeliveryMode
  /** `ship.finishLine`, the furthest a change may go. */
  finishLine?: FinishLine
  /** `ship.push`: `false` keeps pushing main with a person. */
  push?: boolean
}

/**
 * The most a project's repositories let a delivery do: the most careful `deliver.mode`, the earliest `ship.finishLine`,
 * a finish line before main holding delivery to pull requests, and `ship.push: false` holding it to landing without
 * pushing. Null where no repository says anything, which sets no limit.
 */
export function repositoryDeliveryLimit(repositories: readonly RepositoryDelivery[]): {
  mode: DeliveryMode | null
  finishLine: FinishLine | null
} {
  const finishLine = repositories.reduce<FinishLine | null>(
    (line, repository) => (repository.finishLine ? earlierFinishLine(repository.finishLine, line) : line),
    null,
  )
  let mode = repositories.reduce<DeliveryMode | null>(
    (limit, repository) => (repository.mode ? carefulMode(repository.mode, limit) : limit),
    null,
  )
  if (finishLine && earlierFinishLine('main', finishLine) !== 'main') mode = 'pr'
  if (repositories.some((repository) => repository.push === false)) mode = carefulMode('merge', mode)
  return { mode, finishLine }
}

/**
 * What Deliver, `thread_deliver`, the lander and Ship do for a project, worked out once so every one of them and every
 * screen agrees.
 */
export interface EffectiveDelivery {
  mode: DeliveryMode
  /** Where the delivery stops: a pull request line for `pr`, `main` when Ramu lands it. */
  finishLine: FinishLine
  /** Who decided the result: the person, a repository's `ramu.json` (also when it held the person's choice back), or the default. */
  source: SettingSource
  /** The person's choice as a mode and finish line; null when they have not chosen. */
  chosen: { mode: DeliveryMode; finishLine: FinishLine } | null
  /** The most the repositories' committed `ramu.json` allow; null parts set no limit. */
  repository: { mode: DeliveryMode | null; finishLine: FinishLine | null }
  /** The person chose something `ramu.json` does not allow, so the more careful `ramu.json` applies. */
  held: boolean
}

/**
 * The one delivery that applies: the most careful of the person's choice and the repositories' `ramu.json`. With no
 * choice, a committed `deliver.mode` decides (the most careful one across repositories), else a pull request. A
 * repository can make delivery more careful, never less; Ramu never changes its `ramu.json`.
 */
export function effectiveDelivery(input: {
  /** The person's finish line for the project on this host; null when they have not chosen. */
  chosen: FinishLine | null
  /** The person lets Ramu push main after landing. */
  push: boolean
  repositories: readonly RepositoryDelivery[]
}): EffectiveDelivery {
  const repository = repositoryDeliveryLimit(input.repositories)
  if (!input.chosen) {
    const committed = input.repositories.reduce<DeliveryMode | null>(
      (mode, entry) => (entry.mode ? carefulMode(entry.mode, mode) : mode),
      null,
    )
    const mode = committed ? carefulMode(committed, repository.mode) : 'pr'
    return {
      mode,
      finishLine: mode === 'pr' ? 'pull-request' : 'main',
      source: committed ? 'ramu.json' : 'default',
      chosen: null,
      repository,
      held: false,
    }
  }
  const chosen = { mode: lineMode(input.chosen, input.push), finishLine: input.chosen }
  const line = earlierFinishLine(input.chosen, repository.finishLine)
  const mode = carefulMode(lineMode(line, input.push), repository.mode)
  const finishLine = mode === 'pr' ? (viaPullRequest(line) ? line : 'pull-request') : 'main'
  const held = mode !== chosen.mode || finishLine !== chosen.finishLine
  return { mode, finishLine, source: held ? 'ramu.json' : 'you', chosen, repository, held }
}

/**
 * A delivery asked with an explicit mode. The person's own Deliver may go another way than their choice, within the
 * repositories' limit; anyone else (an agent's `thread_deliver`) may only go more carefully than what applies.
 */
export function askedDelivery(
  effective: Pick<EffectiveDelivery, 'mode' | 'finishLine' | 'source' | 'repository'>,
  asked: DeliveryMode,
  byPerson: boolean,
): { mode: DeliveryMode; finishLine: FinishLine; heldBy: SettingSource | null } {
  const mode = carefulMode(asked, byPerson ? effective.repository.mode : effective.mode)
  const heldBy =
    mode === asked ? null : carefulMode(asked, effective.repository.mode) !== asked ? 'ramu.json' : effective.source
  return {
    mode,
    finishLine: mode !== 'pr' ? 'main' : mode === effective.mode ? effective.finishLine : 'pull-request',
    heldBy,
  }
}

/** How a delivery that applies is named, the same on every device: its finish line, or landing (and pushing). */
export function deliveryLabel(delivery: Pick<EffectiveDelivery, 'mode' | 'finishLine'>): string {
  if (delivery.mode === 'push') return 'Land on main and push'
  return FINISH_LINE_LABEL[delivery.mode === 'merge' ? 'main' : delivery.finishLine]
}

/**
 * What Deliver does in a project and why, in the person's language: "Approved pull request (you merge) · Set by you",
 * and a second line when the person chose something the repository's `ramu.json` does not allow.
 */
export function deliverySummary(
  delivery: EffectiveDelivery,
  t: (key: string, values?: Record<string, string | number>) => string,
): { label: string; source: string; text: string; held: string | null } {
  const label = t(deliveryLabel(delivery))
  const source = t(SETTING_SOURCE_LABEL[delivery.source])
  return {
    label,
    source,
    text: `${label} · ${source}`,
    held:
      delivery.held && delivery.chosen
        ? t('You chose {0}. This repository’s ramu.json allows only {1}, so that is what happens.', {
            0: t(deliveryLabel(delivery.chosen)),
            1: label,
          })
        : null,
  }
}

/**
 * What an agent's `thread_deliver` is told when the mode it asked for was held back: what applied and why. English, as
 * agents are told.
 */
export function askedDeliveryNote(asked: DeliveryMode, applied: DeliveryMode, heldBy: SettingSource): string {
  const why =
    heldBy === 'ramu.json'
      ? 'the repository’s committed ramu.json does not allow it'
      : heldBy === 'you'
        ? 'the person chose a more careful delivery for this project'
        : 'the project delivers through pull requests unless the person or its ramu.json says otherwise'
  return `Asked for mode ${asked}, delivered as ${applied}: ${why}. Only the person can deliver another way; tell them if it matters.`
}

/**
 * What the person can do with a delivery from its card or the line's view: stop it before it lands, try it again
 * (optionally without its checks), let it land without CI or its checks, move it in its line, or revert it once landed.
 */
export type DeliveryAction =
  | { action: 'stop' }
  | { action: 'retry'; skip?: 'checks' }
  | { action: 'skip'; skip: DeliverySkip }
  | { action: 'move'; position: number }
  | { action: 'revert' }
  /** **Fix with agent**: the thread's agent gets the failed step's output, fixes it, commits, and the delivery goes on. */
  | { action: 'fix' }
  /**
   * A deploy stage after landing, by its place in `deliver.after`: approve one waiting for the person, try a failed one
   * again, roll back one that is live, go on without it, or hand its failure to the thread's agent.
   */
  | { action: 'deploy'; stage: number; do: DeployControl }
  /**
   * The card a first Deliver shows when the project has no checks: deliver without them (and, with `always`, stop
   * asking in this project), set them up, use what Set up checks found (or the person's edit of it), or cancel that.
   */
  | { action: 'checks'; choice: 'skip'; always?: boolean }
  | { action: 'checks'; choice: 'setup' | 'cancel' }
  | { action: 'checks'; choice: 'use'; edited?: { repoId: string; checks: string[] }[] }

export type DeployControl = 'approve' | 'retry' | 'rollback' | 'skip' | 'fix'

/**
 * Where a deploy stage stands: `waiting` for an earlier stage, `approval` from the person, `deploying`, `checking` that
 * the deployed address answers, `live`, `failed`, or rolled back or skipped by the person.
 */
export type DeployState =
  'waiting' | 'approval' | 'deploying' | 'checking' | 'live' | 'failed' | 'rolling-back' | 'rolled-back' | 'skipped'

/** A stage of `deliver.after` in ramu.json: deploy the landed commit with a plugin's target to one environment. */
export interface DeployStageConfig {
  target: string
  env: string
  /** Wait for the person's approval first. Unset waits for production and not for any other environment. */
  approve?: boolean
  /** A command to run in the landed checkout before the target starts, such as building the site. */
  build?: string
  /** The folder in the repository the target runs in, such as `apps/site`. */
  dir?: string
}

/** Whether a stage waits for the person: production does unless the project set `approve: false`; others only if set. */
export const stageNeedsApproval = (stage: Pick<DeployStageConfig, 'env' | 'approve'>) =>
  stage.approve ?? stage.env === 'production'

/** A deploy under way or finished recently, for the line's view. */
export interface DeployPipelineView {
  id: string
  projectId: string
  repo: string
  commit: string
  threads: DeliveryThread[]
  stages: { target: string; label: string; env: string; state: DeployState; url?: string; logs?: string; at: number }[]
}

/** Who asked to deliver; `ramu-chat` stays for deliveries an earlier host's main chat asked for. */
export type DeliveryRequester = 'person' | 'thread' | 'ramu-chat' | 'other' | 'parent' | 'auto'

/**
 * One step of a delivery as the thread's transcript keeps it, in order. A delivery's entries share an id; the newest
 * entry is what it does now, and the ones before it are finished. `newTry` marks the first entry of a new try at
 * landing it; entries noted before tries were marked have none.
 */
export type DeliveryEntry = DeliveryNote & { at: number; newTry?: DeliveryAttempt }

/**
 * A try at landing a delivery: the threads merged onto main together in it (this one among them unless bisecting left
 * it out), and whether bisecting ran it to find the branch at fault.
 */
export interface DeliveryAttempt {
  threads: DeliveryThread[]
  bisecting?: boolean
}

/**
 * What a check a delivery runs is for, so its card names it: dependencies installed, generated files rebuilt, the quick
 * check, the tests related to what changed (`files` changed in `dir`), or a command of the full suite, with the label
 * the project gave it in `deliver.checks`.
 */
export type CheckName =
  | { role: 'install' | 'generated' | 'quick' }
  | { role: 'related'; files: number; dir?: string }
  | { role: 'suite'; label?: string }

/** A delivery step as it is noted, before the time it happened is added. */
export type DeliveryNote =
  | { step: 'requested'; by: DeliveryRequester }
  /** Joined its repository's line; `again` after it was handed a fix. */
  | { step: 'queued'; position: number; again?: boolean }
  /**
   * Landing with other threads in one batch, by their titles; `others` names them with their threads so the card links
   * them (an older host sends only `with`).
   */
  | { step: 'merging'; with?: string[]; others?: DeliveryThread[] }
  | { step: 'regenerating' | 'bisecting' | 'landing' }
  /**
   * Waiting for the repository's CI on the batch, with the run's address once CI reports it. `outage` while the Git
   * host has not run its jobs (no runner, stuck in its queue, cancelled by the host): Ramu retried the run `attempt`
   * times and it is waiting on `host`, not failing.
   */
  | { step: 'ci'; url?: string; outage?: { host: string; attempt: number } }
  /** A check under way, named by its command when known, and by what it is for when the host knows (`name`). */
  | { step: 'checking'; command?: string; name?: CheckName }
  /**
   * How a check ended, with the end of its log when it failed. `flaky` when it failed only in its tests and passed when
   * those test files ran again: the files, or an empty list when the whole command ran again.
   */
  | { step: 'check'; command: string; ok: boolean; output?: string; flaky?: string[]; name?: CheckName }
  /**
   * `ciAfter` when only the quick check and related tests ran first, so CI runs the full suite on main now. `keptMain`
   * counts keys in keyed files (translation catalogs) both sides gave different values, where main's was kept.
   */
  | {
      step: 'landed'
      branch: string
      commit: string
      pushed: boolean
      settled?: string[]
      keptMain?: number
      skipped?: DeliverySkip[]
      ciAfter?: boolean
      /** The Git host's merge queue merged it, through this pull request. */
      queue?: { url: string; number: number }
    }
  /**
   * The repository's main takes changes only through the Git host's merge queue, so Ramu opened (or reused) a pull
   * request and added it there. Noted as it moves: `position` in the queue, its checks running there, `waiting` for the
   * pull request's own checks before it can join, or `dropped` with the host's reason. `outage` while the host runs
   * none of the queue's jobs and Ramu retried them `attempt` times.
   */
  | {
      step: 'merge-queue'
      state: MergeQueueState
      url: string
      number: number
      position?: number
      reason?: string
      outage?: { host: string; attempt: number }
    }
  /**
   * A batch failed and bisecting it found the thread at fault: `thread` itself when `self`, else the other thread named,
   * with the check that fails with it. The others land without it.
   */
  | { step: 'blamed'; thread: DeliveryThread; self: boolean; command: string }
  /**
   * The repository's CI on main after a CI-first landing: running, passed, failed with the checks named in `command`,
   * waiting on the Git host's runners after `attempt` retries, or `stalled`: Ramu stopped following it, because the
   * host (`host`) kept running none of its jobs or it did not finish.
   */
  | {
      step: 'main-ci'
      state: 'running' | 'passed' | 'failed' | 'outage' | 'stalled'
      url?: string
      command?: string
      host?: string
      attempt?: number
    }
  /**
   * The pre-land review of the change about to land, beside the checks: under way, passed (with any notes), blocked by
   * a finding, or `failed` when it could not run, which does not stop the landing.
   */
  | {
      step: 'review'
      state: 'running' | 'passed' | 'blocked' | 'failed'
      review?: import('./landingReview').LandingReview
    }
  /** The person let it go without CI or its checks; the risk is theirs, so the card and the landing say so. */
  | { step: 'skipped'; skip: DeliverySkip }
  /** New commits came after a skip, so the checks run again for them. */
  | { step: 'unskipped'; skip: DeliverySkip }
  /** The person stopped it before it landed; the thread's branch and commits are as they were. */
  | { step: 'stopped' }
  /** The person asked to try it again. */
  | { step: 'retried' }
  /** The person moved it in its line. */
  | { step: 'moved'; position: number }
  /** The person reverted what landed: a revert commit on the default branch, pushed when the landing was. */
  | { step: 'reverting' }
  | { step: 'reverted'; branch: string; commit: string; pushed: boolean }
  /**
   * Went back to the thread: a conflict in `files`, or the failing `command`. `waiting` when it waits for the person
   * to choose Fix with agent instead of being handed to the agent by itself.
   */
  | { step: 'returned'; reason: 'conflict' | 'checks'; files?: string[]; command?: string; waiting?: boolean }
  /** The thread's agent is fixing what failed; the delivery joins the line again once its turn ends. */
  | { step: 'fixing' }
  | { step: 'blocked'; reason: string }
  /** Landed, so Ramu moved the thread to Done. */
  | { step: 'done' }
  /**
   * A deploy stage after landing, by its place in `deliver.after`: each notice says its whole state, with the deployed
   * address, the provider's log page, the end of the target's output and why it failed.
   */
  | {
      step: 'deploy'
      stage: number
      target: string
      /** The target's own name, such as Vercel. */
      label?: string
      env: string
      state: DeployState
      url?: string
      logs?: string
      output?: string
      error?: string
    }
  /** The project has no checks in these repositories, so the person is asked before it lands. */
  | { step: 'checks-missing'; repos: string[] }
  /** Set up checks is reading the build files and CI and trying the commands it found. */
  | { step: 'finding-checks' }
  /** What Set up checks found, for the person to use, edit or cancel. */
  | { step: 'checks-proposed'; proposals: ChecksProposal[] }
  | { step: 'checks-cancelled' }
  /** The person delivers without checks; `always` when they asked not to be asked again in this project. */
  | { step: 'checks-skipped'; always?: boolean }
  /** The checks the person approved, committed to `file` on the thread's branch so they land with it. */
  | { step: 'checks-saved'; checks: string[]; files: string[] }

/** Where a pull request stands in its merge queue, as a delivery card says it. */
export type MergeQueueState = 'waiting' | 'queued' | 'checking' | 'mergeable' | 'dropped'

/** Another thread a delivery card names, so the person can open it. */
export interface DeliveryThread {
  taskId: string
  title: string
}

/** Where a thread waits in its repository's line to deliver, as the thread shows it. */
export interface DeliveryPlace {
  /** 1 is delivering now. */
  position: number
  state: 'queued' | 'landing'
  /** The step of the delivery under way, while `state` is `landing`; an older host leaves it out. */
  step?: DeliveryStep
  /** Threads in the same line, itself included; an older host leaves it out. */
  length?: number
  /** In the Git host's merge queue (`step` is `merge-queue`): its pull request, and its place there once known. */
  mergeQueue?: { url: string; position?: number }
}

/** Where Ramu landed a thread's work, and whether the person reverted it since. */
export interface LandedWork {
  branch: string
  commit: string
  at: number
  /** The landing's own change on the default branch, from one commit to another, which Revert takes back. */
  from?: string
  to?: string
  repoId?: string
  pushed?: boolean
  deliveryId?: string
  reverted?: { commit: string; at: number }
}

/** One repository's line to land on main, in order, for the Deliver queue view. */
export interface DeliveryQueue {
  repoId: string
  repo: string
  projectId: string
  items: { taskId: string; title: string; place: DeliveryPlace }[]
}

/**
 * A delivery that stopped on a conflict or a failing check and went back to its thread: the files, and the thread
 * whose landed work is on the other side when Ramu knows it.
 */
export interface DeliveryReturn {
  reason: 'conflict' | 'checks'
  repo: string
  files: string[]
  /** The failing check, for `checks`. */
  command?: string
  owner?: { taskId: string; title: string }
  at: number
}

/**
 * Where a shipping pull request is: still being worked on by the agent or its checks, waiting on reviewers with
 * nothing left for the agent to do, at its finish line, or waiting for the next step only the person decides (merging)
 * or the agent starts (deploying after the merge).
 */
export type ShipStep = 'working' | 'waiting' | 'reached' | 'merge' | 'deploy' | 'closed'

export function shipStep(
  pr: Pick<PullRequestInfo, 'state' | 'draft' | 'reviewDecision' | 'checks'>,
  finishLine: FinishLine,
): ShipStep {
  if (pr.state === 'closed') return 'closed'
  const at = FINISH_LINES.indexOf(finishLine)
  if (pr.state === 'merged') return at <= FINISH_LINES.indexOf('merged') ? 'reached' : 'deploy'
  const green = pr.checks.every((check) => check.state !== 'failure' && check.state !== 'pending')
  if (pr.draft || !green) return 'working'
  if (finishLine === 'pull-request') return 'reached'
  // Requested changes are the agent's to answer; anything else short of approval is a reviewer's turn.
  if (pr.reviewDecision === 'changes-requested') return 'working'
  if (pr.reviewDecision !== 'approved') return 'waiting'
  return finishLine === 'review' ? 'reached' : 'merge'
}

/**
 * The finish lines a project may choose: those up to the repository's committed limit, without landing on main where a
 * committed `deliver.mode` keeps delivery to pull requests.
 */
export const reachableFinishLines = (
  status: Pick<ShipProjectStatus, 'repositoryLimit'> & Partial<Pick<ShipProjectStatus, 'delivery'>>,
): FinishLine[] =>
  FINISH_LINES.filter(
    (line) =>
      (!status.repositoryLimit || FINISH_LINES.indexOf(line) <= FINISH_LINES.indexOf(status.repositoryLimit)) &&
      !(line === 'main' && status.delivery?.repository.mode === 'pr'),
  )

/**
 * What shipping does for this project with its finish line as it stands, in the person's language, worded the same on
 * every device.
 */
export function shipExplanation(
  status: Pick<ShipProjectStatus, 'finishLine' | 'options' | 'repositoryLimit'>,
  t: (key: string, values?: Record<string, string | number>) => string,
  /** The finish line being picked, so the text follows it before the host answers. */
  shown: FinishLine = status.finishLine,
): string[] {
  return [
    finishLineHelp(shown, status.options, t),
    ...(status.repositoryLimit
      ? [t('This repository’s ramu.json stops shipping at {0}.', { 0: t(FINISH_LINE_LABEL[status.repositoryLimit]) })]
      : []),
  ]
}

/** What each delivery mode does, as a sentence's end; English copy keys. */
const DELIVERY_MODE_TARGET: Record<DeliveryMode, string> = {
  pr: 'Opens a pull request',
  merge: 'Lands on main',
  push: 'Lands on main and pushes',
}

/**
 * The delivery settings a project's settings list read-only because only the repositories' `ramu.json` (or Ramu's
 * default) sets them, each with its value and where it comes from. Only the ones that matter for the delivery that
 * applies are listed. The same on every device.
 */
export function repositoryRuleRows(
  status: Pick<ShipProjectStatus, 'limits' | 'repositoryLimit'> &
    Partial<Pick<ShipProjectStatus, 'sources' | 'repository' | 'delivery'>>,
  t: (key: string, values?: Record<string, string | number>) => string,
): { key: string; title: string; value: string; source: string }[] {
  const { repository, sources, delivery } = status
  if (!repository || !sources || !delivery) return []
  const from = (source: SettingSource) => t(SETTING_SOURCE_LABEL[source])
  const landing = delivery.mode !== 'pr'
  return [
    ...(repository.mode
      ? [
          {
            key: 'mode',
            title: t('Deliver'),
            value: t(DELIVERY_MODE_TARGET[repository.mode]),
            source: from('ramu.json'),
          },
        ]
      : []),
    ...(status.repositoryLimit
      ? [
          {
            key: 'finishLine',
            title: t('Furthest finish line'),
            value: t(FINISH_LINE_LABEL[status.repositoryLimit]),
            source: from('ramu.json'),
          },
        ]
      : []),
    ...(landing
      ? [
          {
            key: 'checks',
            title: t('Checks before landing'),
            value:
              repository.checksFrom === 'deliver'
                ? repository.checks.join(', ')
                : repository.checksFrom === 'stack'
                  ? t('The stack’s test and build')
                  : repository.checksSkipped
                    ? t('None: you chose to deliver without checks')
                    : t('None yet: the first Deliver asks'),
            source: from(repository.checksFrom !== 'none' ? 'ramu.json' : repository.checksSkipped ? 'you' : 'default'),
          },
          {
            key: 'autoFix',
            title: t('Hand failed deliveries to the agent'),
            value: repository.autoFix ? t('On') : t('Off'),
            source: from(repository.autoFix ? 'ramu.json' : 'default'),
          },
        ]
      : [
          {
            key: 'maxCiFixes',
            title: t('Rounds of fixing failing checks'),
            value: String(status.limits.maxCiFixes),
            source: from(sources.limits.maxCiFixes),
          },
          {
            key: 'maxReviewRounds',
            title: t('Review rounds answered'),
            value: String(status.limits.maxReviewRounds),
            source: from(sources.limits.maxReviewRounds),
          },
        ]),
    ...(repository.stages.length
      ? [
          {
            key: 'stages',
            title: t('Deploy after landing'),
            value: repository.stages
              .map((stage) =>
                stage.approve
                  ? t('{0} · {1} (asks first)', { 0: stage.target, 1: stage.env })
                  : `${stage.target} · ${stage.env}`,
              )
              .join(', '),
            source: from('ramu.json'),
          },
        ]
      : []),
  ]
}

/** What undoing one thing Ship did asks first, the same on every device. */
export function shipUndoText(
  entry: Pick<ShipActivity, 'number' | 'url' | 'from' | 'to'> & Partial<Pick<ShipActivity, 'kind' | 'replies'>>,
  t: (key: string, values?: Record<string, string | number>) => string,
): { title: string; body: string; confirm: string } {
  const where = entry.number === null ? entry.url : `#${entry.number}`
  if (entry.kind === 'replies-sent')
    return {
      title: t('Delete these replies?'),
      body: t('Ramu deletes the replies it posted on {0}. The fixes stay pushed.', { 0: where }),
      confirm: t('Delete replies'),
    }
  return {
    title: t('Undo this fix?'),
    body: t('Ramu adds a commit that reverts {0} on {1} and pushes it, then tells the thread not to push it again.', {
      0: `${(entry.from ?? '').slice(0, 7)}..${(entry.to ?? '').slice(0, 7)}`,
      1: where,
    }),
    confirm: t('Undo fix'),
  }
}

/** How one thing Ship did unasked reads in Needs you's Done, the same on every device. */
export function shipActivityText(
  entry: Pick<ShipActivity, 'number' | 'from' | 'to' | 'undoneAt'> & Partial<Pick<ShipActivity, 'kind' | 'replies'>>,
  t: (key: string, values?: Record<string, string | number>) => string,
): { title: string; detail: string } {
  if (entry.kind === 'replies-sent')
    return {
      title: entry.number === null ? t('Replied to reviewers') : t('Replied to reviewers on #{0}', { 0: entry.number }),
      detail: entry.undoneAt
        ? t('Replies deleted')
        : entry.replies === 1
          ? t('1 reply reporting a fix')
          : t('{0} replies reporting fixes', { 0: entry.replies ?? 0 }),
    }
  return {
    title: entry.number === null ? t('Fixed failing checks') : t('Fixed failing checks on #{0}', { 0: entry.number }),
    detail: entry.undoneAt
      ? t('Undone with a revert')
      : t('Pushed {0}..{1}', { 0: (entry.from ?? '').slice(0, 7), 1: (entry.to ?? '').slice(0, 7) }),
  }
}

/** One whole delivery setup the person can pick in one go, such as on the card an agent's new project shows. */
export interface DeliveryChoice {
  finishLine: FinishLine
  options: ShipOptions
  label: string
  description: string
  /** Ramu's recommendation, which comes first. */
  recommended?: boolean
  /** The heading of the kind of finish line it is, in the person's language. */
  group?: string
  /** A less likely choice, kept under "More options" until the person opens them. */
  more?: boolean
}

/** Finish lines by what they lead to, as a choice of them groups them; English copy keys. */
export const FINISH_LINE_GROUPS: readonly { title: string; lines: readonly FinishLine[] }[] = [
  { title: 'Review first', lines: ['pull-request', 'review', 'merged'] },
  { title: 'Straight to main', lines: ['main'] },
  { title: 'Deploy', lines: ['preview', 'live'] },
]

/** Ramu's recommended finish line, or the latest one the repository allows when it rules the recommendation out. */
export function recommendedFinishLine(
  status: Pick<ShipProjectStatus, 'recommended' | 'repositoryLimit'> & Partial<Pick<ShipProjectStatus, 'delivery'>>,
): FinishLine {
  const allowed = reachableFinishLines(status)
  return allowed.includes(status.recommended.finishLine) ? status.recommended.finishLine : allowed.at(-1)!
}

/**
 * The options a project just added starts with for a finish line, set up the way Ramu's recommendation would set it up:
 * pushing main only when landing there, archiving where Ramu sees the end, and nothing the repository keeps with a
 * person.
 */
export function deliverySetup(
  status: Pick<ShipProjectStatus, 'recommended' | 'forbidden'>,
  finishLine: FinishLine,
  autoShip: boolean,
): ShipOptions {
  return shipOptions(
    {
      ...status.recommended.options,
      autoShip,
      push: finishLine === 'main',
      archive: ARCHIVABLE.includes(finishLine),
    },
    Object.fromEntries(status.forbidden.map((key) => [key, true])),
  )
}

/**
 * The setups offered when a project is added, named and described as the Delivery settings name them: Ramu's
 * recommendation first with why, the same shipped only when asked, then the other finish lines the repository allows
 * by group. The recommendation's own group stays in view; the rest are less likely and wait under "More options".
 */
export function deliveryChoices(
  status: Pick<ShipProjectStatus, 'recommended' | 'repositoryLimit' | 'forbidden'> &
    Partial<Pick<ShipProjectStatus, 'delivery'>>,
  t: (key: string, values?: Record<string, string | number>) => string,
): DeliveryChoice[] {
  const allowed = reachableFinishLines(status)
  const recommended = recommendedFinishLine(status)
  const choice = (finishLine: FinishLine, autoShip: boolean, extra: Partial<DeliveryChoice> = {}): DeliveryChoice => {
    const options = deliverySetup(status, finishLine, autoShip)
    return {
      finishLine,
      options,
      label: t(FINISH_LINE_LABEL[finishLine]),
      description: finishLineHelp(finishLine, options, t),
      ...extra,
    }
  }
  const home = FINISH_LINE_GROUPS.find((group) => group.lines.includes(recommended))
  const groups = [...(home ? [home] : []), ...FINISH_LINE_GROUPS.filter((group) => group !== home)]
  return [
    choice(recommended, true, {
      recommended: true,
      ...(recommended === status.recommended.finishLine
        ? {
            description: `${finishLineHelp(recommended, deliverySetup(status, recommended, true), t)} ${t(status.recommended.reason)}`,
          }
        : {}),
    }),
    choice(recommended, false, {
      // Not using Deliver: nothing leaves a thread by itself. The finish line is kept for a Deliver pressed by hand.
      label: t('Don’t deliver: I’ll handle finished work'),
      description: t('Ramu never delivers on its own. A thread’s work stays on its branch until you press Deliver.'),
    }),
    ...groups.flatMap((group) =>
      group.lines
        .filter((line) => line !== recommended && allowed.includes(line))
        .map((line) => choice(line, true, { group: t(group.title), ...(group === home ? {} : { more: true }) })),
    ),
  ]
}
