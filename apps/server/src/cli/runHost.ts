// The running service as `ramu -p`, `ramu mcp serve` and `ramu acp` reach it, started first when it does not run.
import { runtimeInvoke, subscribeRuntime } from '@ramu/client-runtime'
import { execFileSync } from 'node:child_process'
import { basename, dirname, resolve } from 'node:path'
import { ensureService } from './server'
import { CALL_MS, type RunHost } from './turn'

export async function localRunHost(): Promise<RunHost> {
  const socketPath = await ensureService((line) => console.error(line))
  return {
    call: async <T>(method: string, args: unknown[] = []) => {
      try {
        return (await runtimeInvoke(socketPath, method, args, { timeoutMs: CALL_MS })) as T
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('Unknown method'))
          throw new Error('The running Ramu service is older than this command. Run ramu restart.', { cause: error })
        throw error
      }
    },
    subscribe: (receive) => subscribeRuntime(socketPath, receive),
  }
}

/** Who is calling: the service finds an agent's own process by this, and holds it to the limits its thread has. */
export const thisCaller = () => ({
  pid: process.pid,
  ...(process.env.RAMU_OWNER ? { owner: process.env.RAMU_OWNER } : {}),
})

/** The folder to find the project by, and the main checkout when the folder is in a Git worktree of it. */
export function projectDirectories(cwd: string): string[] {
  const directory = resolve(cwd)
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      cwd: directory,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5_000,
    }).trim()
    if (basename(common) === '.git' && dirname(common) !== directory) return [directory, dirname(common)]
  } catch {
    // Not a repository, or no Git here: the folder itself is all there is to go by.
  }
  return [directory]
}
