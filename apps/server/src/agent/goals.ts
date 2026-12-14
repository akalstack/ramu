import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { AgentService } from '../agent'
import type { AgentProvider, GoalPreferences, ChatGoal } from '@ramu/shared/types'
import { providerName } from '@ramu/shared/providers/providers'
import { goalEvidenceSchema } from './goalEvidence'

const nativeGoalChoice = z.enum(['default', 'on', 'off']).default('default')

export const goalPreferencesSchema = z.object({
  mode: z
    .enum(['auto', 'manual', 'off'])
    .default('auto')
    .transform((mode) => (mode === 'off' ? 'manual' : mode))
    // The transform hides the default from the advertised schema; Settings reads it there to offer Reset.
    .meta({ default: 'auto' }),
  maxTurns: z.number().int().min(1).max(1000).nullable().default(10),
  native: z.boolean().default(true),
  // Only providers that have a /goal loop Ramu can drive; `default` follows `native`.
  providerOverrides: z
    .object({
      codex: nativeGoalChoice,
      'claude-code': nativeGoalChoice,
      opencode: nativeGoalChoice,
      cursor: nativeGoalChoice,
    })
    .default({ codex: 'default', 'claude-code': 'default', opencode: 'default', cursor: 'default' }),
})

const AUTO_GOAL_POLICY = `A goal makes Ramu start another agent turn by itself after your response ends, until the work is done and verified; it is not a plan or a progress tracker. Decide in your first response, in this order:
1. Respect an explicit request not to create a goal or to keep going by itself. Questions, explanations, brainstorming and plan-only discussion authorize no implementation and no goal.
2. A /goal command has already created the goal; Ramu sends it as "Work toward this Ramu goal", so work toward it without calling set_goal again, which would replace the person’s wording. A message that asks in words for a Ramu goal is the other explicit request; then call set_goal and quote the person’s exact words in continuationReason. Never write a quote or a /goal the person did not send. A greeting, a test message, a question or a single action (such as opening an app) is never a goal request: answer it or do it directly.
3. Call set_goal before substantial work when the request has many separate parts or cannot honestly be finished and verified in one turn:
- its scope is open-ended: find and fix whatever is broken, review or audit an area and act on what you find, dogfood or test an app and fix its bugs, clean up across a codebase;
- it asks for three or more separate changes, each needing its own work and its own check, whether in one message or added over the thread: a numbered list of fixes, tests, a rewrite and documentation, or one fix followed by "also" and "and" requests. Count the parts, not whether one long turn might fit them all: the goal is what keeps the later parts from being dropped. Three one-line edits are still one small task;
- it works through a list whose length is not known yet, or in stages where a later stage needs an earlier one's result, such as an app-wide migration with staged implementation and UI verification, or a batch service that only unlocks the next batch in another agent turn.
A quick look at the request and the repository is enough to decide; do not explore at length first, because that exploration is the work the goal keeps going. Do not require certainty that this turn will run out.
4. Otherwise do the task directly without a goal: a question, a lookup, or one or two bounded fixes, features, edits, renames, setups or commands you can finish and check in this turn. Several tool calls, several files, tests or a slow check inside one change do not by themselves make a task need a goal.
In continuationReason name what makes the work span turns (the open scope, the separate parts or the stages) and what will likely remain for a later turn. Reassess when the scope grows: a direct task that turns out open-ended gets a goal then. A goal does not replace doing the work now or justify ending a turn early. Do all useful authorized work available in this turn; do not finish with only a progress report when that work is still possible. Keep a goal active for work requiring a later turn, completed only with verification evidence, or blocked when required input or an external obstacle leaves no useful independent work.`

/** The part of a goal worth repeating in every prompt; evidence, check output and stall bookkeeping stay out of it. */
function promptGoal(goal: ChatGoal) {
  const { id, objective, status, turns, reason, updatedAt } = goal
  return { id, objective, status, turns, reason, updatedAt }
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

/** How the thread's goals continue: Ramu's own loop, or Ramu handing the goal to the provider's own /goal loop. */
function continuationPolicy(native: AgentProvider | null): string {
  if (!native)
    return "Ramu owns goals and continuation for this thread. Do not start the provider's native /goal or another continuation loop."
  return `Ramu owns goals for this thread and hands an active goal to ${providerName(native)}'s own /goal loop, which then starts your follow-up turns. Do not start, change or clear that /goal yourself, and do not call set_goal again for a goal the thread already has. Ramu still decides completion: the loop saying the goal is met is not enough, so when everything is done call update_goal with completed and evidence before you stop.`
}

/** `native`: the provider whose own /goal loop may drive this thread's goals; null when Ramu's own loop does. */
export function goalInstructions(
  preferences: GoalPreferences,
  goal: ChatGoal | null,
  native: AgentProvider | null = null,
): string {
  return `${continuationPolicy(native)}
Use Ramu's MCP tools set_goal, get_goal and update_goal. When a goal is warranted, use set_goal rather than merely describing a goal in your response. If your runtime defers tool discovery, discover the Ramu goal tools before concluding they are unavailable.
${preferences.mode === 'auto' ? AUTO_GOAL_POLICY : 'Only create a goal when the user explicitly requests one.'}
Keep the goal within the user-authorized scope. Later instructions refine that scope; questions do not cancel unfinished work. The objective states the whole requested outcome: call set_goal again only when the user adds, removes or changes a requirement, and keep progress out of it. Record progress with update_goal instead.
Before ending each turn that worked on an active goal, audit ALL requirements against files, tests, tool results or produced artifacts; a turn that only answered an unrelated side request leaves the goal as it was. Call update_goal with active and a reason naming what is done and the next concrete step, since the next continuation starts from that reason; completed only when everything requested is done, or blocked and the missing input or obstacle when no useful independent work remains. Completed needs structured evidence: the checks you actually ran for this goal, with whether each passed (evidence.checks), and every file you changed (evidence.changedFiles). Ramu rejects completion with no checks or with a failed check. Name files you did not change in evidence.otherChanges; anything changed in the workspace that you name in neither list is shown with the completion, so the person can see it. A finished turn, a proposed plan, or an exhausted budget does not establish completion. Pending required approvals/answers prevent completion: while one is pending, report active if useful work remains, else blocked naming what you wait for. Ramu blocks a goal whose continuations repeat the same tool calls and change nothing, and a continuation that makes no tool call leaves the goal waiting until a message, a thread's report or a finished command arrives.
The user controls pause, resume, clear and turn limits. Ramu starts follow-up turns only while the thread is idle. Do not keep working on a paused goal unless the user requests it.
${goalState(goal)}`
}

/**
 * Ramu's own next turn for a goal. `handBack`: why Ramu did not accept the completion the provider's own /goal loop
 * reported, sent once before the goal goes back to that loop.
 */
export function goalContinuation(goal: ChatGoal, handBack?: string): string {
  return `Ramu goal continuation: ${JSON.stringify({ objective: goal.objective, progress: goal.reason })}${handBack ? `\n${handBack}` : ''}
Audit the latest user instructions and actual evidence first. Finish remaining authorized work; do not repeat completed actions. If already done, call update_goal with completed and evidence (checks you ran with results, and files you changed). If work remains, continue and report active with the next concrete step before ending. If a required answer, permission or external change prevents progress, report blocked. Use Ramu's goal tools, not the provider's native goals.`
}

/** Claude Code reads a `/goal` condition of at most 4000 characters, on one line. */
const CLAUDE_CONDITION_MAX = 3800

/**
 * What Ramu gives a provider's own /goal loop. Claude Code's evaluator reads only the conversation, so its condition
 * names what Ramu checks too (the completion report) and the rounds Ramu still allows.
 */
export function nativeObjective(goal: ChatGoal, provider: AgentProvider, rounds: number | null): string {
  const objective = goal.objective.replace(/\s+/g, ' ').trim()
  if (provider !== 'claude-code') return objective
  const checks = `Met only when the agent has called Ramu's update_goal with status completed and evidence.${rounds !== null ? ` Stop after ${rounds} more rounds even if it is not met.` : ''}`
  const room = CLAUDE_CONDITION_MAX - checks.length - 2
  return `${objective.length > room ? `${objective.slice(0, room - 1)}…` : objective}. ${checks}`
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
      // Automatic goals off: the long decision rule would only cost tokens on every request.
      description:
        agents.launchSettings(sessionId).goalMode === 'manual'
          ? 'Set or refine this thread’s Ramu goal. Automatic goals are off: call this only when the user explicitly requests a goal, and quote the person’s exact words in continuationReason. A /goal command has already created its goal. Never expand scope or resume a paused goal.'
          : `Set or refine this thread’s Ramu goal from the user’s requested outcome. The thread's goal mode takes precedence: Manual requires an explicit user goal request; Auto uses the following decision rule. ${AUTO_GOAL_POLICY} Never expand scope or resume a paused goal.`,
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
        'Audit goal completion before ending a turn. Report active with what is done and the next concrete step (the next continuation starts from this reason), completed with evidence, or blocked with the missing input/obstacle, including an answer or approval you wait for once no useful work remains. Completed requires evidence: the checks you ran with their results (evidence.checks) and the files you changed (evidence.changedFiles; evidence.otherChanges for uncommitted files you did not change). Completion is rejected with no checks or a failed check; changes you name in neither list are shown with it. User controls pause/resume/clear.',
      inputSchema: {
        status: z.enum(['active', 'completed', 'blocked']),
        reason: z.string().trim().min(1).max(8000),
        evidence: goalEvidenceSchema.optional(),
      },
    },
    ({ status, reason, evidence }) => result(() => agents.updateGoal(sessionId, status, reason, evidence)),
  )
}
