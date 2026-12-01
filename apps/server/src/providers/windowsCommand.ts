import { existsSync, readFileSync } from 'node:fs'
import { win32 } from 'node:path'

/**
 * What an npm or pnpm `.cmd` launcher starts: the script or program on its last line, written relative to the
 * launcher's own folder (`"%dp0%\node_modules\@openai\codex\bin\codex.js" %*`). Null for anything else.
 */
export function launcherTarget(
  file: string,
  read: (path: string) => string = (path) => readFileSync(path, 'utf8'),
): string | null {
  if (!/\.(cmd|bat)$/i.test(file)) return null
  let text: string
  try {
    text = read(file)
  } catch {
    return null
  }
  const match = /"%(?:~dp0|dp0%)\\([^"]+)"\s+%\*/.exec(text)
  return match ? win32.resolve(win32.dirname(file), match[1]!) : null
}

const nodeOnPath = (env: NodeJS.ProcessEnv) =>
  (env.PATH ?? env.Path ?? '')
    .split(win32.delimiter)
    .filter(Boolean)
    .map((dir) => win32.join(dir, 'node.exe'))
    .find((path) => existsSync(path))

/**
 * The program to start for a CLI. npm installs a CLI on Windows as a `.cmd` launcher, and Node starts one only through
 * a shell, which would mean quoting every argument into a command line. The launcher only names a script for Node (or a
 * program) to run, so that is started directly, with the arguments passed as they are.
 */
export function runnable(
  file: string,
  args: string[],
  platform: NodeJS.Platform = process.platform,
  sources: { read?: (path: string) => string; exists?: (path: string) => boolean; env?: NodeJS.ProcessEnv } = {},
): { file: string; args: string[] } {
  if (platform !== 'win32') return { file, args }
  const target = launcherTarget(file, sources.read)
  if (!target) return { file, args }
  if (/\.exe$/i.test(target)) return { file: target, args }
  // The launcher itself prefers a Node installed beside it, as nvm-windows and a portable Node do.
  const beside = win32.join(win32.dirname(file), 'node.exe')
  const node = (sources.exists ?? existsSync)(beside) ? beside : nodeOnPath(sources.env ?? process.env)
  return node ? { file: node, args: [target, ...args] } : { file, args }
}
