import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { AgentService } from '../agent'
import type { AgentProvider, GoalPreferences, ChatGoal } from '@ramu/shared/types'
import { providerName } from '@ramu/shared/providers/providers'
import { goalEvidenceSchema } from './goalEvidence'

export const goalPreferencesSchema = z.object({
  mode: z
    .enum(['auto', 'manual', 'off'])
    .default('auto')
    .transform((mode) => (mode === 'off' ? 'manual' : mode))
    // The transform hides the default from the advertised schema; Settings reads it there to offer Reset.
    .meta({ default: 'auto' }),
  maxTurns: z.number().int().min(1).max(1000).nullable().default(10),
})

const AUTO_GOAL_POLICY = `A goal keeps the agent starting another turn by itself after your response ends, through the provider’s own goal mode, until it is met; it is not a plan or a progress tracker. Decide in your first response, in this order:
1. Respect an explicit request not to create a goal or to keep going by itself. Questions, explanations, brainstorming and plan-only discussion authorize no implementation and no goal.
2. A /goal command has already created the goal; Ramu sends it as "Work toward this Ramu goal", so work toward it without calling set_goal again, which would replace the person’s wording. A message that asks in words for a Ramu goal is the other explicit request; then call set_goal and quote the person’s exact words in continuationReason. Never write a quote or a /goal the person did not send. A greeting, a test message, a question or a single action (such as opening an app) is never a goal request: answer it or do it directly.
3. Call set_goal before substantial work when the request has many separate parts or cannot honestly be finished and verified in one turn:
- its scope is open-ended: find and fix whatever is broken, review or audit an area and act on what you find, dogfood or test an app and fix its bugs, clean up across a codebase;
- it asks for three or more separate changes, each needing its own work and its own check, whether in one message or added over the thread: a numbered list of fixes, tests, a rewrite and documentation, or one fix followed by "also" and "and" requests. Count the parts, not whether one long turn might fit them all: the goal is what keeps the later parts from being dropped. Three one-line edits are still one small task;
- it works through a list whose length is not known yet, or in stages where a later stage needs an earlier one's result, such as an app-wide migration with staged implementation and UI verification, or a batch service that only unlocks the next batch in another agent turn.
A quick look at the request and the repository is enough to decide; do not explore at length first, because that exploration is the work the goal keeps going. Do not require certainty that this turn will run out.
4. Otherwise do the task directly without a goal: a question, a lookup, or one or two bounded fixes, features, edits, renames, setups or commands you can finish and check in this turn. Several tool calls, several files, tests or a slow check inside one change do not by themselves make a task need a goal.
In continuationReason name what makes the work span turns (the open scope, the separate parts or the stages) and what will likely remain for a later turn. Reassess when the scope grows: a direct task that turns out open-ended gets a goal then. A goal does not replace doing the work now or justify ending a turn early. Do all useful authorized work available in this turn; do not finish with only a progress report when that work is still possible. Keep a goal active for work requiring a later turn, completed only with verification evidence, waiting while only something that ends by itself is left, or blocked when the person must give or do something and no useful independent work remains.`

/** The part of a goal worth repeating in every prompt; evidence, check output and stall bookkeeping stay out of it. */
function promptGoal(goal: ChatGoal) {
  const { id, objective, status, waiting, turns, reason, updatedAt } = goal
  return { id, objective, status, ...(waiting ? { waiting } : {}), turns, reason, updatedAt }
}

/**
 * The goal an agent still has to act on. A completed goal is history: repeating it in every prompt reads as an
 * invitation to start the next one, so it counts as none; so does one closed with its done thread.
 */
export function openGoal(goal: ChatGoal | null): ChatGoal | null {
  return goal && goal.status !== 'completed' && !goal.closed ? goal : null
}

/** Opens the goal state line, which `goalInstructions` puts last so instructions can keep its policy in their shared opening. */
export const CURRENT_GOAL = 'Current goal: '

/** Per-turn goal state for a session whose system instructions already carry the goal policy. */
export function goalState(goal: ChatGoal | null): string {
  const open = openGoal(goal)
  return `${CURRENT_GOAL}${open ? JSON.stringify(promptGoal(open)) : 'none'}`
}

/** `provider`'s own /goal loop drives this thread's goals. */
export function goalInstructions(preferences: GoalPreferences, goal: ChatGoal | null, provider: AgentProvider): string {
  return `Ramu sets this thread's goals and hands an active one to ${providerName(provider)}'s own /goal loop, which starts your follow-up turns and says when the goal is met. Do not start, change or clear that /goal yourself, and do not call set_goal again for a goal the thread already has.
Use Ramu's MCP tools set_goal, get_goal and update_goal. When a goal is warranted, use set_goal rather than merely describing a goal in your response.
${preferences.mode === 'auto' ? AUTO_GOAL_POLICY : 'Only create a goal when the user explicitly requests one.'}
Keep the goal within the user-authorized scope. Later instructions refine that scope; questions do not cancel unfinished work. The objective states the whole requested outcome: call set_goal again only when the user adds, removes or changes a requirement, and keep progress out of it.
Before ending each turn that worked on an active goal, audit ALL requirements against files, tests, tool results or produced artifacts, and call update_goal: active with what is done and the next step, completed with the checks you ran and the files you changed, waiting with what you wait for when all that is left ends by itself (a pull request’s checks, a command you started, another thread, a time), or blocked with what the person must give or do when no useful independent work remains. Ramu wakes you when a wait ends; never record a wait as blocked, which stops the goal until the person acts. Say in your reply what you verified, since ${providerName(provider)}'s loop decides from the conversation. A turn that only answered an unrelated side request leaves the goal as it was.
The user controls pause, resume and clear. Do not keep working on a paused goal unless the user requests it.
${goalState(goal)}`
}

/** The one message that starts a thread's process for a goal its provider's loop takes over when that turn ends. */
export function goalStart(goal: ChatGoal): string {
  return `Work toward this Ramu goal: ${JSON.stringify({ objective: goal.objective, progress: goal.reason })}
Audit the latest user instructions and actual evidence first. Finish remaining authorized work; do not repeat completed actions.`
}

/** Claude Code reads a `/goal` condition of at most 4000 characters, on one line. */
const CLAUDE_CONDITION_MAX = 3800

/** What Ramu gives a provider's own /goal loop: the goal in one line, within what Claude Code reads. */
export function nativeObjective(goal: ChatGoal, provider: AgentProvider): string {
  const objective = goal.objective.replace(/\s+/g, ' ').trim()
  if (provider !== 'claude-code' || objective.length <= CLAUDE_CONDITION_MAX) return objective
  return `${objective.slice(0, CLAUDE_CONDITION_MAX - 1)}…`
}

export function registerGoalTools(server: McpServer, agents: AgentService, sessionId: string): void {
  const result = async (operation: () => unknown) => {
    try {
      return { content: [{ type: 'text' as const, text: JSON.stringify(await operation()) }] }
    } catch (error) {
      return {
        isError: true,
        content: [{ type: 'text' as const, text: error instanceof Error ? error.message : String(error) }],
      }
    }
  }
  server.registerTool(
    'set_goal',
    {
      // The decision rule is in the session's instructions whenever automatic goals are on; repeating it here would
      // send it twice with every request.
      description:
        agents.launchSettings(sessionId).goalMode === 'manual'
          ? 'Set or refine this thread’s Ramu goal. Automatic goals are off: call this only when the user explicitly requests a goal, and quote the person’s exact words in continuationReason. A /goal command has already created its goal. Never expand scope or resume a paused goal.'
          : 'Set or refine this thread’s Ramu goal from the user’s requested outcome, when the goal decision rule in your instructions calls for one. A /goal command has already created its goal. Never expand scope or resume a paused goal.',
      inputSchema: {
        objective: z.string().trim().min(1).max(8000),
        continuationReason: z
          .string()
          .trim()
          .min(1)
          .max(8000)
          .describe(
            'Name what makes the work span turns (an open-ended scope, several separate deliverables or dependent stages) and the authorized work likely to remain for a later turn. Task size, steps, files or tests alone are insufficient. For an explicit user goal request, quote the person’s exact words instead; never invent a quote. For a refinement, name the requirement the user added, removed or changed.',
          ),
      },
    },
    ({ objective, continuationReason }) =>
      result(() => {
        if (!continuationReason?.trim())
          throw new Error(
            'Do the task directly without a goal unless it is open-ended, bundles separate deliverables or runs in dependent stages. Provide continuationReason naming which, or quote an explicit user goal request.',
          )
        const problem = agents.goalContinuationProblem(sessionId, continuationReason)
        if (problem) throw new Error(problem)
        return agents.setGoal(sessionId, objective)
      }),
  )
  server.registerTool(
    'get_goal',
    { description: 'Read this thread’s goal and continuation count.', inputSchema: {} },
    () => result(() => agents.getGoal(sessionId)),
  )
  server.registerTool(
    'update_goal',
    {
      description:
        'Report on the goal before ending a turn: active with what is done and the next concrete step, completed with the checks you ran and the files you changed (recorded; the goal reads active until its loop agrees), waiting when only something that ends by itself is left, or blocked with what the person must give or do, including an answer or approval, once no useful work remains. waiting is for a pull request’s checks, a command you started, another thread’s report, or a time (pass minutes): the goal takes no turns and Ramu wakes you when it ends, so end your turn; it is refused when Ramu follows nothing that would end it. The provider’s own goal loop says when the goal is met; blocked stops it until the person acts. User controls pause/resume/clear.',
      inputSchema: {
        status: z.enum(['active', 'completed', 'waiting', 'blocked']),
        reason: z.string().trim().min(1).max(8000),
        evidence: goalEvidenceSchema.optional(),
        minutes: z
          .number()
          .int()
          .min(1)
          .max(10_080)
          .optional()
          .describe('With waiting only: look again after this many minutes, for something Ramu cannot follow.'),
      },
    },
    ({ status, reason, evidence, minutes }) =>
      result(async () => {
        const goal = await agents.updateGoal(sessionId, status, reason, evidence, minutes)
        if (status !== 'completed') return goal
        // It answers with status active, which read alone looks like a claim that was turned down.
        return {
          ...goal,
          note: `Your completion is recorded; this is not an error. The goal reads active until ${providerName(agents.get(sessionId).provider)}'s own goal loop, which reads the conversation, says it is met. Say in your reply what you verified and end your turn; do not report it again.`,
        }
      }),
  )
}
