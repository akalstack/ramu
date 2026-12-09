/** What marking a thread done stops: running work the person confirms before it ends. */
export interface ThreadDoneImpact {
  /** Background commands still running, which includes any dev server they run. */
  commands: number
  /** Helper agents still working. */
  helpers: number
  /** The thread is using a computer. */
  computer: boolean
  /** Browser tabs the thread has open. */
  browserTabs: number
  /** Servers the thread's work left running outside its background commands, such as one started with `nohup`. */
  servers: number
  /** The thread's own agent is working on a turn, or waiting for an answer in one. */
  turn: boolean
}

/** Whether marking the thread done would stop anything, so it is worth asking first. */
export const doneStopsWork = (impact: ThreadDoneImpact): boolean =>
  impact.commands > 0 ||
  impact.helpers > 0 ||
  impact.computer ||
  impact.browserTabs > 0 ||
  impact.servers > 0 ||
  impact.turn

/** The arguments that mark a thread done once the person has seen `impact`: only a turn they agreed to stop is stopped. */
export const markDoneArgs = (taskId: string, impact: ThreadDoneImpact): [string, boolean, boolean] => [
  taskId,
  true,
  impact.turn,
]

/** Several threads' impacts as one, for marking a selection done. */
export const combinedImpact = (impacts: ThreadDoneImpact[]): ThreadDoneImpact => ({
  commands: impacts.reduce((sum, impact) => sum + impact.commands, 0),
  helpers: impacts.reduce((sum, impact) => sum + impact.helpers, 0),
  computer: impacts.some((impact) => impact.computer),
  browserTabs: impacts.reduce((sum, impact) => sum + impact.browserTabs, 0),
  servers: impacts.reduce((sum, impact) => sum + impact.servers, 0),
  turn: impacts.some((impact) => impact.turn),
})

/**
 * Whether a list shows a thread as done: marked done, and not delivering. A thread in its repository's line to land
 * stays where it is, shown as delivering, even if something marked it done meanwhile; it moves to Done once it lands.
 */
export const shownDone = (thread: { doneAt?: number | null; delivery?: unknown }): boolean =>
  !!thread.doneAt && !thread.delivery
