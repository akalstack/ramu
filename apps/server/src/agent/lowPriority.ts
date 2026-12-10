import { setPriority } from 'node:os'

/**
 * Agents and the commands they start run a step below the person's own apps, so a build or test run an agent starts
 * slows the agent rather than the desktop the person is using. Nice 10 (below normal on Windows) keeps every core in
 * use when the machine is otherwise idle; macOS's background policy (`taskpolicy -b`) would instead pin agents to the
 * efficiency cores and slow them even on a quiet machine. Processes they start later inherit it.
 */
export const AGENT_NICE = 10

export function lowerPriority(pid: number | undefined): void {
  if (pid === undefined) return
  try {
    setPriority(pid, AGENT_NICE)
  } catch {
    // Already gone, or a process this user may not change; it simply keeps normal priority.
  }
}
