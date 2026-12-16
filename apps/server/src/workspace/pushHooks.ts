// A pre-push hook runs in the checkout that pushes, and usually needs its installed dependencies. A thread's worktree
// may have none: it starts without them, and Ramu's cleanup removes them from an idle one. The hook is never skipped;
// the dependencies it needs are put back and the push runs again.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pushHookMessage } from '@ramu/shared/pushHook'
import { userEnvironment } from '../userEnvironment'

const INSTALL_LIMIT_MS = 5 * 60_000

/** Each installs exactly what its lockfile names, so putting dependencies back changes no tracked file. */
const INSTALLS: [lockfile: string, command: string, args: string[]][] = [
  ['pnpm-lock.yaml', 'pnpm', ['install', '--frozen-lockfile']],
  ['bun.lock', 'bun', ['install', '--frozen-lockfile']],
  ['bun.lockb', 'bun', ['install', '--frozen-lockfile']],
  ['yarn.lock', 'yarn', ['install', '--frozen-lockfile']],
  ['package-lock.json', 'npm', ['ci']],
  ['npm-shrinkwrap.json', 'npm', ['ci']],
]

/** How shells and Node say a tool or module is missing. */
const MISSING = [
  /(?:^|\n)(?:[^\n]*?: )?(?:line \d+: |\d+: )?([\w@./-]+): command not found/,
  /(?:^|\n)[^\n]*?sh: (?:line )?\d+: ([\w@./-]+): not found/,
  /Cannot find (?:module|package) '([^'\n]+)'/,
  /'([\w@./-]+)' is not recognized as an internal or external command/,
]

function missingTool(error: unknown): string | null {
  const { stderr = '', stdout = '' } = (error ?? {}) as { stderr?: string; stdout?: string }
  // Lines from the remote are its own hooks, which installing here cannot help.
  const output = `${stderr}\n${stdout}`
    .split('\n')
    .filter((line) => !line.startsWith('remote:'))
    .join('\n')
  for (const pattern of MISSING) {
    const found = pattern.exec(output)
    if (found) return found[1]!
  }
  return null
}

function checkoutRoot(cwd: string): string {
  for (let dir = cwd; dir !== dirname(dir); dir = dirname(dir)) if (existsSync(join(dir, '.git'))) return dir
  return cwd
}

/** A linked worktree, such as the ones Ramu makes for threads: its `.git` is a file that points into `worktrees/`. */
function isLinkedWorktree(root: string): boolean {
  const git = join(root, '.git')
  return statSync(git).isFile() && /[\\/]worktrees[\\/]/.test(readFileSync(git, 'utf8'))
}

function install(cwd: string, command: string, args: string[]): Promise<void> {
  const group = process.platform !== 'win32'
  return new Promise((resolve, reject) => {
    // Windows installs its package managers as `.cmd` files, which only its shell runs; the words here are fixed.
    const child = spawn(command, args, {
      cwd,
      detached: group,
      shell: !group,
      env: userEnvironment({}, cwd),
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let tail = ''
    child.stderr!.on('data', (chunk: Buffer) => (tail = (tail + chunk.toString('utf8')).slice(-2000)))
    const timer = setTimeout(() => {
      if (group && child.pid) process.kill(-child.pid, 'SIGTERM')
      else child.kill('SIGTERM')
      reject(new Error(`${command} did not finish within ${INSTALL_LIMIT_MS / 60_000} minutes.`))
    }, INSTALL_LIMIT_MS)
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('exit', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(tail.trim() || `${command} exited with ${code}`))
    })
  })
}

/** Runs a push; when its hook lacks dependencies, installs them in a thread's worktree and pushes once more. */
export async function pushRunningHooks(cwd: string, push: () => Promise<unknown>): Promise<void> {
  try {
    await push()
    return
  } catch (error) {
    const tool = missingTool(error)
    if (!tool) throw error
    const root = checkoutRoot(cwd)
    const output = error instanceof Error ? error.message : String(error)
    const found = INSTALLS.find(([lockfile]) => existsSync(join(root, lockfile)))
    const absent =
      existsSync(join(root, 'package.json')) &&
      !existsSync(join(root, 'node_modules')) &&
      !existsSync(join(root, '.pnp.cjs'))
    const explain = (detail: string) =>
      new Error(
        `${pushHookMessage(absent ? 'dependencies' : 'tool', {
          tool,
          folder: root,
          command: found ? `${found[1]} ${found[2].join(' ')}` : 'npm install',
        })}\n${detail}`,
        { cause: error },
      )
    // The person's own checkout is theirs to install in.
    if (!absent || !found || !isLinkedWorktree(root)) throw explain(output)
    await install(root, found[1], found[2]).catch((failure: Error) => {
      throw explain(failure.message)
    })
    try {
      await push()
    } catch (again) {
      const still = missingTool(again)
      if (!still) throw again
      throw new Error(
        `${pushHookMessage('tool', { tool: still, folder: root })}\n${again instanceof Error ? again.message : String(again)}`,
        { cause: again },
      )
    }
  }
}
