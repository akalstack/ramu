// What a project's Live card shows on every surface. Agents reach platforms through connectors or CLIs, so nothing here names
// one: the latest deploy is read from the checks the Git host lists on the default branch, and the live address is
// watched from the host.
import type { ForgeCheck } from './forge'

/** The checks on one repository's newest default-branch commit, where a connected platform reports each deploy. */
export interface DeployChecks {
  repoId: string
  /** The repository's name in Ramu. */
  name: string
  branch: string
  commit: string
  checks: ForgeCheck[]
}

/** How one uptime check of the live address came out. `unknown` means the host itself could not tell. */
export type UptimeResult = 'up' | 'down' | 'unknown'

/** Why a check got no usable answer, in words the clients translate. */
export type UptimeFailure = 'timeout' | 'unreachable' | 'redirects'

export interface UptimeCheck {
  at: number
  result: UptimeResult
  /** The HTTP status the address answered with, when it answered. */
  status: number | null
  /** How long the answer took, in milliseconds. */
  ms: number | null
  failure: UptimeFailure | null
}

/** The live address watch of a project, as its Live card shows it. */
export interface UptimeStatus {
  /** On unless the person turned it off; checks start once the project has a live address. */
  enabled: boolean
  /** The live address watched: saved by the person, found by Ramu, or the app published from this computer. */
  address: string | null
  /** Where it came from: saved on the card, the Git host's production deployment, or the app on this computer. */
  source: 'saved' | 'git-host' | 'this-computer' | null
  /** The address checked: the live address and the health path from `ramu.json`. */
  url: string | null
  last: UptimeCheck | null
  /** When the current run of failed checks began. */
  downSince: number | null
  /** The latest span the host was asleep or not running, reported as unknown rather than as downtime. */
  gap: { from: number; to: number } | null
  /** The open incident's thread, while the address is down, and when the person asked it to fix the app. */
  incident: { taskId: string; openedAt: number; fixAskedAt: number | null } | null
  /** When Ramu last let a production deploy of the project go out. */
  deployedAt: number | null
}

/** How an app runs on this computer: in a Docker container, or as a program with the person's own permissions. */
export type LocalAppMode = 'container' | 'process'

/** An app published from this computer through a tunnel of its own (the Live card's Run on this computer). */
export interface LocalAppStatus {
  state: 'off' | 'building' | 'running' | 'failed'
  mode: LocalAppMode | null
  /** The lasting hostname the app runs at, when one is set; a quick tunnel's changing address otherwise. */
  lasting: string | null
  /** The app's own public address once its tunnel is up. */
  url: string | null
  error: string | null
  since: number | null
}

/**
 * A project's Live card: everything the host knows about the app people use, read from host state with no model call.
 * Work, Ramu's chat, the phone and channels all draw it from this.
 */
export interface LiveCard {
  projectId: string
  projectName: string
  uptime: UptimeStatus
  /** The incident thread's title, while one is open. */
  incidentTitle: string | null
  /** The latest deploy: the checks on each repository's newest default-branch commit. */
  deploys: DeployChecks[]
  /** The app published from this computer, or null where this host cannot run one. */
  local: LocalAppStatus | null
  /** The routine that checks the live app every day, while it exists. */
  dailyCheck: { routineId: string; nextRunAt: number | null } | null
  /** Whether a shipping thread's later production deploys run without asking again. */
  autoDeploy: boolean
}
