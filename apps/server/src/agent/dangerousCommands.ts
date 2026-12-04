import { commandDeploy } from '@ramu/shared/deployActions'
import { parseCommand } from './autoCommandRules'

/**
 * The one command Ramu itself asks about at every access level: a deploy to production. Everything else follows the
 * thread's access level and the agent's own checks, as T3 Code does: under Full access Claude's own safety checks and
 * the commands Codex judges dangerous still ask, and Ramu passes those to the person.
 */

/** Where a command runs and the folders the thread works in. */
export interface CommandScope {
  cwd: string
  additionalDirs?: string[]
  covers?: string[]
}

/** A shell's `-c` script (`bash -lc "vercel deploy --prod"`, as Codex sends commands), else the command itself. */
const SHELL_SCRIPT = /^\s*(?:\S*\/)?(?:ba|z|da|k)?sh\s+(?:-\w*c\w*\s+)(['"]?)([\s\S]*)\1\s*$/

/** Why a command asks at every access level: it deploys to production. */
export function productionDeploy(command: string): string | null {
  const script = SHELL_SCRIPT.exec(command)?.[2]
  return commandDeploy(command) === 'production' || (script !== undefined && commandDeploy(script) === 'production')
    ? 'Deploys to production'
    : null
}

const ELEVATE = new Set(['sudo', 'doas'])
const SHELL = /^(?:ba|z|da|k)?sh$/
/** Commands that run the command after them, so `env sudo …` or `nohup doas …` still runs as an administrator. */
const LAUNCHERS = new Set(['env', 'command', 'exec', 'builtin', 'nohup', 'time', 'nice', 'ionice', 'timeout', 'xargs'])

function runsElevated(command: string, depth: number): boolean {
  const segments = parseCommand(command)
  // A line the parser does not read (substitutions, subshells, newlines) is judged by its words, so syntax cannot hide it.
  if (!segments) return /(?:^|[^\w-])(?:sudo|doas)(?![\w-])/.test(command)
  return segments.some((words) => {
    for (const [i, word] of words.entries()) {
      // Variable assignments, a launcher's options and its durations come before the command it runs.
      if (/^[A-Za-z_]\w*=/.test(word) || word.startsWith('-') || /^\d+(?:\.\d+)?[smhd]?$/.test(word)) continue
      const name = word.replace(/^.*\//, '')
      if (ELEVATE.has(name)) return true
      if (SHELL.test(name)) {
        const flag = words.findIndex((w, j) => j > i && /^-[a-z]*c[a-z]*$/i.test(w))
        const script = flag > 0 ? words[flag + 1] : undefined
        return !!script && depth < 3 && runsElevated(script, depth + 1)
      }
      if (!LAUNCHERS.has(name)) return false
    }
    return false
  })
}

/** Why a command asks every time in Ramu's chat and chore threads: it runs with administrator rights. */
export function administratorCommand(command: string): string | null {
  return runsElevated(command, 0) ? 'Runs with administrator rights' : null
}
