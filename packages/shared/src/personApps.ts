// Tells an app the person has installed from a process a thread's work started. Both can carry `RAMU_OWNER`: a system
// hands an app the environment of the command that opened it. Pure, so tests need no real processes.

/** A process as the host reads it; what a system does not give is left empty. */
export interface AppProcess {
  /** The executable's own path, where the system gives it apart from the command line (Linux). */
  executable?: string
  /** Its command line, without its environment. */
  command: string
  /** Its environment, entries separated by spaces or NULs. */
  environment: string
}

/** `ps -Eww` prints a command and its environment as one line; the first `NAME=` after a space begins the environment. */
export function splitEnvironment(line: string): Pick<AppProcess, 'command' | 'environment'> {
  const at = /\s[A-Za-z_][A-Za-z0-9_]*=/.exec(line)?.index ?? line.length
  return { command: line.slice(0, at), environment: line.slice(at) }
}

const read = (environment: string, name: string) =>
  new RegExp(`(?:^|[\\s\\0])${name}=([^\\s\\0]*)`).exec(environment)?.[1] ?? ''

/** A test tool drives the browser or app: it is that tool's, wherever the program is installed. */
const DRIVEN =
  /(?:^|\s)(?:--?(?:headless|remote-debugging-(?:port|pipe)|enable-automation|marionette|juggler(?:-pipe)?)(?=[=\s]|$)|--?(?:user-data-dir|profile)[=\s]"?(?:\/private)?\/(?:tmp|var\/(?:tmp|folders))\/)/i

/** A language's own program runs somebody's script, also where an app brings it along (Xcode's Python, a studio's Java). */
const RUNTIME = /^(?:python|node|java|ruby|perl|php|bun|deno)[\d.]*$/i

/** An app bundle in an Applications folder, at most one folder deep, and what in it runs. */
const MAC_APP =
  /^(?:(?:\/System\/Volumes\/Data|\/System\/Cryptexes\/App)?(?:\/Users\/[^/]+|\/Volumes\/[^/]+|\/System)?\/Applications\/(?:[^/]+\/)?|\/System\/Library\/CoreServices\/(?:[^/]+\/)?)[^/]+\.app\/Contents\/(.*)$/

function macApp({ command, environment }: AppProcess, own: Record<string, string | undefined>): boolean {
  const inside = MAC_APP.exec(command)?.[1]
  // An app's own copy of the developer tools (Xcode's) runs what a build or a script asks of it.
  if (!inside || inside.startsWith('Developer/')) return false
  // The app itself, or an app within it such as its helper.
  const program = /^(?:.*\.app\/Contents\/)?MacOS\/(.*)$/.exec(inside)?.[1]
  if (program && !RUNTIME.test(program.split(/\s/)[0]!)) return true
  // Another program an app brings along (Postgres.app's `postgres`) is the app's when macOS opened that app, which this
  // name says; an agent that runs the same program itself passes on Ramu's own.
  const opened = read(environment, 'XPC_SERVICE_NAME')
  return opened.startsWith('application.') && opened !== own.XPC_SERVICE_NAME
}

/** Folders of many programs, where only the very file a menu entry names is that app. */
const SHARED_FOLDER = /^(?:\/usr)?(?:\/local)?\/(?:s?bin|games|lib|lib64|share)$|^\/opt$|\/\.local\/bin$/

/**
 * Where the desktop apps installed on a Linux host run from: the programs its menu entries (`*.desktop` files) start,
 * and the folders they stand in. An entry for a terminal program is no desktop app. `real` follows links.
 */
export function linuxAppPaths(entries: readonly string[], real: (path: string) => string): string[] {
  const paths = new Set<string>()
  for (const entry of entries) {
    if (/^Terminal\s*=\s*true/im.test(entry)) continue
    for (const [, line] of entry.matchAll(/^Exec\s*=\s*(.+)$/gm)) {
      const words = [...line!.matchAll(/"([^"]+)"|(\S+)/g)].map((match) => match[1] ?? match[2]!)
      if (words[0]?.split('/').at(-1) === 'env') words.shift()
      while (/^[A-Za-z_]\w*=/.test(words[0] ?? '')) words.shift()
      const program = words[0] ?? ''
      const snap = /^\/snap\/bin\/([\w-]+)/.exec(program)?.[1]
      if (snap) paths.add(`/snap/${snap}/`)
      const path = snap ? '' : real(program)
      if (!path.startsWith('/') || path.includes('/node_modules/') || RUNTIME.test(path.split('/').at(-1)!)) continue
      const folder = path.slice(0, path.lastIndexOf('/'))
      paths.add(SHARED_FOLDER.test(folder) ? path : `${folder}/`)
    }
  }
  return [...paths]
}

function linuxApp(
  { executable = '', environment }: AppProcess,
  own: Record<string, string | undefined>,
  installed: readonly string[],
): boolean {
  if (RUNTIME.test(executable.split('/').at(-1)!)) return false
  // A Flatpak's programs run from /app in a sandbox of their own.
  const flatpak = read(environment, 'FLATPAK_ID')
  if (executable.startsWith('/app/') && flatpak && flatpak !== own.FLATPAK_ID) return true
  return installed.some((path) => (path.endsWith('/') ? executable.startsWith(path) : executable === path))
}

/**
 * Whether a process is an app the person has installed, running as itself. It is theirs even when an agent's command
 * opened it: never a thread's server or leftover, and never stopped with the thread. What tells it apart is where it
 * runs from, not its name: an Electron app or a browser from a worktree or a test tool's cache is not installed, and
 * an installed browser that a test tool drives says so in its arguments. `own` is Ramu's own environment.
 */
export function isPersonApp(
  process: AppProcess,
  platform: string,
  own: Record<string, string | undefined> = {},
  installed: readonly string[] = [],
): boolean {
  // Electron's program acting as Node runs a script, such as an editor's `code` command or a test's service.
  if (read(process.environment, 'ELECTRON_RUN_AS_NODE') || DRIVEN.test(process.command)) return false
  if (platform === 'darwin') return macApp(process, own)
  return platform === 'linux' && linuxApp(process, own, installed)
}
