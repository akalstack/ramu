// Where a packaged service runs from: a copy of the app bundle kept per build, so an update replacing the installed
// bundle never pulls code from under a running service. The desktop app and a service restarting itself share it.
import { existsSync, mkdirSync, cpSync, renameSync, rmSync } from 'node:fs'
import { cp, mkdir, rename, rm } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { runtimeBuild } from '../build'

export interface RuntimeEntry {
  executable: string
  daemonPath: string
}

/** The folder an executable's app lives in: the `.app` on macOS, the package folder on Linux; none elsewhere. */
export function appBundleOf(executable: string, platform: NodeJS.Platform = process.platform): string | null {
  if (platform === 'darwin')
    return executable.includes('.app/Contents/MacOS/')
      ? executable.slice(0, executable.indexOf('.app/Contents/MacOS/') + 4)
      : null
  // A Linux package is the folder holding its executable: /usr/lib/ramu for the .deb, a temporary mount for an AppImage.
  return platform === 'linux' ? dirname(executable) : null
}

/** Where the copy of `bundle` holding `daemonPath` goes, or null when the daemon is not inside it (a development run). */
function destinationOf(userData: string, daemonPath: string, bundle: string | null, platform: NodeJS.Platform) {
  if (!bundle || !daemonPath.startsWith(`${bundle}/`)) return null
  return join(userData, 'background-runtimes', runtimeBuild(daemonPath), platform === 'darwin' ? 'Ramu.app' : 'Ramu')
}

const within = (bundle: string, destination: string, entry: RuntimeEntry): RuntimeEntry => ({
  daemonPath: join(destination, relative(bundle, entry.daemonPath)),
  executable: join(destination, relative(bundle, entry.executable)),
})

/** A packaged daemon must not lazy-load code from an app bundle being updated. */
export function pinnedRuntime(
  userData: string,
  daemonPath: string,
  executable = process.execPath,
  platform: NodeJS.Platform = process.platform,
): RuntimeEntry {
  const bundle = appBundleOf(executable, platform)
  const destination = destinationOf(userData, daemonPath, bundle, platform)
  // Development runs a bare Electron too, but its daemon lives in the repository.
  if (!bundle || !destination) return { daemonPath, executable }
  if (!existsSync(destination)) {
    const temporary = `${destination}.partial`
    mkdirSync(dirname(destination), { recursive: true, mode: 0o700 })
    rmSync(temporary, { recursive: true, force: true })
    // Without verbatimSymlinks Node rewrites a framework's relative links to absolute ones into the original bundle,
    // which breaks the macOS code signature ("Ramu is damaged") and dangles once an AppImage or DMG unmounts.
    cpSync(bundle, temporary, { recursive: true, dereference: false, verbatimSymlinks: true })
    renameSync(temporary, destination)
  }
  return within(bundle, destination, { daemonPath, executable })
}

/** The same copy made without blocking a running service, which keeps answering while a bundle is copied. */
export async function pinRuntime(
  userData: string,
  entry: RuntimeEntry,
  platform: NodeJS.Platform = process.platform,
): Promise<RuntimeEntry> {
  const bundle = appBundleOf(entry.executable, platform)
  const destination = destinationOf(userData, entry.daemonPath, bundle, platform)
  if (!bundle || !destination) return entry
  if (!existsSync(destination)) {
    const temporary = `${destination}.partial`
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 })
    await rm(temporary, { recursive: true, force: true })
    await cp(bundle, temporary, { recursive: true, dereference: false, verbatimSymlinks: true })
    await rename(temporary, destination)
  }
  return within(bundle, destination, entry)
}
