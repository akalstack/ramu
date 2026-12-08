// Restarting this host's service when a person asks from another device. Nothing on that device can start it again,
// so the service brings itself back: on the newest Ramu app installed here when that differs from what it runs (a
// service started before an update keeps its pinned copy of the old one), otherwise through the service manager that
// started it, otherwise by starting a copy of itself as it exits.
import { spawn } from 'node:child_process'
import { existsSync, openSync, closeSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { desktopAppOf } from './appUpdates'
import { appBundleOf, pinRuntime, type RuntimeEntry } from './pinnedRuntime'

/** The service in the Ramu app installed on this host, when this service runs a copy of an installed app. */
export function installedRuntime(
  env: NodeJS.ProcessEnv,
  executable: string,
  daemonPath: string,
  platform: NodeJS.Platform,
  exists: (path: string) => boolean = existsSync,
): RuntimeEntry | null {
  const app = desktopAppOf(env, executable, platform)
  // An AppImage holds its service inside an image that is mounted only while it runs; Windows' launcher has none.
  if (!app || app.endsWith('.AppImage') || (platform !== 'darwin' && platform !== 'linux')) return null
  const running = appBundleOf(executable, platform),
    installed = appBundleOf(app, platform)
  if (!running || !installed || !daemonPath.startsWith(`${running}/`)) return null
  const entry = { executable: app, daemonPath: join(installed, relative(running, daemonPath)) }
  return exists(entry.executable) && exists(entry.daemonPath) ? entry : null
}

export type RestartPlan =
  /** Exit with the code a service manager restarts on. */
  | { kind: 'manager' }
  /** Start `entry` once this service has let go of its socket, then exit as finished. */
  | { kind: 'respawn'; entry: RuntimeEntry; nodeArgs: string[]; args: string[]; version?: string }

export interface RestartFacts {
  /** launchd or systemd started this service and starts it again after a failure exit. */
  managed: boolean
  /** The installed app's service, with its build and version. */
  installed: (RuntimeEntry & { build: string; version: string }) | null
  /** The build this service runs. */
  build: string
  /** How this process was started: its executable, Node's own flags, and the script followed by its arguments. */
  self: { executable: string; execArgv: string[]; argv: string[] }
}

/** How a restart brings the service back, or null when nothing would. */
export function restartPlan(facts: RestartFacts): RestartPlan | null {
  const { installed } = facts
  // A newer (or any other) installed build wins over the service manager, whose definition still names the old copy.
  if (installed && installed.build !== facts.build && installed.build !== 'unknown')
    return {
      kind: 'respawn',
      entry: { executable: installed.executable, daemonPath: installed.daemonPath },
      nodeArgs: [],
      args: [],
      version: installed.version,
    }
  if (facts.managed) return { kind: 'manager' }
  const [script, ...rest] = facts.self.argv
  if (!script) return null
  return {
    kind: 'respawn',
    entry: { executable: facts.self.executable, daemonPath: script },
    nodeArgs: facts.self.execArgv,
    args: rest,
  }
}

/**
 * The environment a replacement starts with: this one, without what marks it as started by launchd or systemd (it is
 * not), and naming the release it runs.
 */
export function replacementEnv(env: NodeJS.ProcessEnv, version?: string): NodeJS.ProcessEnv {
  const next: NodeJS.ProcessEnv = { ...env }
  for (const key of ['XPC_SERVICE_NAME', 'INVOCATION_ID', 'JOURNAL_STREAM', 'RAMU_SUPERVISOR', 'RAMU_SUPERVISED'])
    delete next[key]
  if (version) next.RAMU_APP_VERSION = version
  return next
}

const xml = (text: string) =>
  text.replace(/[<>&"']/g, (s) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[s]!)

/**
 * A LaunchAgent that starts this service at login names the copy it runs; pointing it at the new copy keeps the next
 * login from starting the old release again. Returns the definition unchanged when it names neither path.
 */
export function retargetLaunchAgent(plist: string, from: RuntimeEntry, to: RuntimeEntry, version?: string): string {
  let next = plist
    .split(`<string>${xml(from.executable)}</string>`)
    .join(`<string>${xml(to.executable)}</string>`)
    .split(`<string>${xml(from.daemonPath)}</string>`)
    .join(`<string>${xml(to.daemonPath)}</string>`)
  if (version && next !== plist)
    next = next.replace(
      /(<key>RAMU_APP_VERSION<\/key><string>)[^<]*(<\/string>)/,
      (_match, open: string, close: string) => `${open}${xml(version)}${close}`,
    )
  return next
}

export interface ServiceRestartDeps {
  userData: string
  env: NodeJS.ProcessEnv
  facts: () => RestartFacts
  /** This service's own entry, as its service manager's definition names it. */
  current: RuntimeEntry
  home: string
  platform: NodeJS.Platform
}

/** What the restart does as the service exits, prepared (the new copy made) before the person is answered. */
export interface PreparedRestart {
  exitCode: number
  /** Runs once the socket is released, just before exit. */
  beforeExit?: () => void
}

export async function prepareRestart(deps: ServiceRestartDeps, restartExitCode: number): Promise<PreparedRestart> {
  const plan = restartPlan(deps.facts())
  if (!plan)
    throw new Error(
      'This host’s service would not start again on its own. Restart it on that computer, or run `ramu up` there.',
    )
  if (plan.kind === 'manager') return { exitCode: restartExitCode }
  const entry = plan.version ? await pinRuntime(deps.userData, plan.entry, deps.platform) : plan.entry
  if (plan.version && deps.platform === 'darwin' && deps.env.XPC_SERVICE_NAME)
    pointLaunchAgent(
      join(deps.home, 'Library', 'LaunchAgents', `${deps.env.XPC_SERVICE_NAME}.plist`),
      deps,
      entry,
      plan,
    )
  const env = replacementEnv(deps.env, plan.version)
  // Exiting as finished keeps launchd and systemd from also starting the old copy beside the new one.
  return {
    exitCode: 0,
    beforeExit: () => {
      const log = openSync(join(deps.userData, 'background.log'), 'a', 0o600)
      try {
        spawn(entry.executable, [...plan.nodeArgs, entry.daemonPath, ...plan.args], {
          detached: true,
          windowsHide: true,
          stdio: ['ignore', log, log],
          env,
        }).unref()
      } finally {
        closeSync(log)
      }
    },
  }
}

function pointLaunchAgent(path: string, deps: ServiceRestartDeps, entry: RuntimeEntry, plan: { version?: string }) {
  try {
    const plist = readFileSync(path, 'utf8')
    const next = retargetLaunchAgent(plist, deps.current, entry, plan.version)
    if (next !== plist) writeFileSync(path, next, { mode: 0o600 })
  } catch {
    // A job someone wrote by hand stays as they wrote it; this restart still comes back.
  }
}
