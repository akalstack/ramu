// Opens this computer's installed desktop app from the background service, which has no window or login shell of its own.
import { spawn, spawnSync } from 'node:child_process'
import { dirname } from 'node:path'
import { appBundleOf } from './background/pinnedRuntime'
import { appServiceSocket } from './background/runningService'
import { defaultUserData } from './config'
import { userEnvironment } from './userEnvironment'

/**
 * The environment `open` runs with. It hands its own to the app it opens, so it gets what the Dock would give the app
 * and nothing of this shell's: an SSH session's variables, or the ones that make the app run this command instead.
 */
export function dockEnvironment(env: NodeJS.ProcessEnv, userTemp: string): NodeJS.ProcessEnv {
  const kept = ['HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', '__CF_USER_TEXT_ENCODING'] as const
  return {
    ...Object.fromEntries(kept.flatMap((name) => (env[name] ? [[name, env[name]]] : []))),
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    TMPDIR: userTemp,
  }
}

/** Runs macOS's `open`; false when it could not, as when no one is logged in at the screen. */
export function openInLoginSession(args: string[], userData: string): boolean {
  const env = dockEnvironment(process.env, dirname(appServiceSocket(userData)))
  return spawnSync('/usr/bin/open', args, { stdio: 'ignore', env }).status === 0
}

/**
 * What the installed app is started with from the service: none of what the service was given for itself. An app told
 * its own usual data folder takes it for a separate profile, which never updates itself.
 */
export function desktopEnvironment(env: NodeJS.ProcessEnv, platform = process.platform): NodeJS.ProcessEnv {
  const next = { ...env }
  for (const name of ['RAMU_SUPERVISOR', 'RAMU_SOCKET', 'RAMU_APP_VERSION', 'RAMU_DESKTOP_APP', 'XPC_SERVICE_NAME'])
    delete next[name]
  if (next.RAMU_USER_DATA === defaultUserData(platform, env)) delete next.RAMU_USER_DATA
  return next
}

/** Opens this host's installed desktop app with `args`, apart from the service, which does not wait for it. */
export function openDesktopApp(executable: string, args: string[]) {
  const env = desktopEnvironment(userEnvironment())
  const child = spawn(executable, args, { detached: true, stdio: 'ignore', env })
  child.on('error', () => {})
  child.unref()
  return child
}

/**
 * Opens the installed app to install a downloaded release, without a window. Resolves once it plainly did not start:
 * nobody is signed in at the screen, or it ended with an error. An app that starts reports by itself.
 */
export function openDesktopToInstall(executable: string, args: string[], userData: string): Promise<void> {
  const bundle = process.platform === 'darwin' ? appBundleOf(executable) : null
  if (bundle)
    return openInLoginSession(['-n', '-g', '-j', '-a', bundle, '--args', ...args], userData)
      ? new Promise(() => {})
      : Promise.resolve()
  return new Promise((resolve) => {
    const child = openDesktopApp(executable, args)
    child.once('error', () => resolve())
    child.once('exit', (code) => {
      if (code !== 0) resolve()
    })
  })
}
