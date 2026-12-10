import { ARTIFACTS_SUMMARY } from './toolGuides'
import { BACKGROUND_TERMINAL_GUIDE } from './backgroundTerminalTools'
import { RESOURCES_GUIDE } from './resourceTools'
import { BACKGROUND_WAIT_GUIDE } from './backgroundWaitTools'
import { USER_TERMINAL_GUIDE } from './userTerminalTools'
import { QUESTION_INPUT_GUIDANCE, QUESTION_PREAMBLE } from '@ramu/shared/chat/questions'
import { ADVISOR_PREAMBLE } from './advisor'
import {
  FILE_LINK_PREAMBLE,
  FULL_TEXT_PREAMBLE,
  PULL_REQUEST_WAIT_PREAMBLE,
  TOOL_PRESENTATION_PREAMBLE,
  USER_MESSAGE_PREAMBLE,
} from './agentInstructions'
import { NATIVE_TOOL_DISCOVERY_INSTRUCTIONS, TOOL_DISCOVERY_INSTRUCTIONS } from '../intelligence'
import { NO_AGENT_CREDITS_GUIDANCE } from '@ramu/shared/workspace/agentCredits'

// Async questions off: ask_user waits for answers, so the status, wait and close guidance would be unused tokens.
const BLOCKING_QUESTION_PREAMBLE = `Use Ramu's ask_user tool for clarification, with each question in its questions array; it waits for the answer before returning. ${QUESTION_INPUT_GUIDANCE} Group related questions with grouping="together" when their answers must be used together; use "independent" only when each answer is independently useful. Set dependsOn to explain exactly which decision or work needs the answer. Native blocking questions and permission approvals still require an answer. Never assume an unanswered required decision.`

const SECRET_PREAMBLE =
  "A token, password, PIN or pairing code only the user can give: call Ramu's request_secret tool, never ask in chat or tell the user to set it up themselves. Not for access you already have."

const CHORE_SAFETY =
  "Before you delete files, move them to Ramu's trash with files_trash instead of rm; before you change existing files in place (system files included), copy them with files_backup. Either returns a step the person can undo. Anything that needs administrator rights (sudo, system files, services) asks the person every time, with the exact command, even in Full access. A step copying cannot undo, such as installing a package or stopping a service, is said before it runs, together with the command that reverses it."

/**
 * A thread marks itself done once its work is delivered, so finished work stays in Done for the person; archiving is
 * theirs and cleanup's. Work that lands through the lander is done when it lands, which Ramu marks itself.
 */
const THREAD_DONE_PREAMBLE =
  "When this thread's work is merged, pushed or otherwise delivered and nothing waits on the person, call thread_done as your last step and end the turn with a short final message; it still reaches whoever follows this thread, and the thread moves to Done, where the person can still review it. Where the project lands work on main through Deliver, delivered means landed on main: pushing this thread's own branch is not delivering it, and Ramu moves the thread to Done itself once it lands, so do not call thread_done for it. Never mark it done just because a turn ended, or while a question or approval is open. Archiving is left to the person and Ramu's automatic cleanup."
/** A thread frees disk space through Ramu's own measurements, never with rm on its folders. */
const STORAGE_GUIDE =
  "When the person asks to free disk space, or a thread waits because the disk is nearly full, read storage_status and free what it lists with storage_free, by id: your own build caches and safe items of threads you started or follow go at once, anything else asks the person on an approval card. Never remove worktrees, caches or Ramu's data with rm."

/**
 * Whoever starts and follows threads decides the product and design choices those threads raise, so a person running
 * many threads is asked only for what the autonomy policy reserves for them.
 */
export const ORCHESTRATOR_DECISIONS =
  "Decide product and design choices yourself with your own recommendation and go on, saying the choice in one line the person can undo; answer your threads' questions the same way with thread_answer, as their reports list them. Ask the person only for what Ramu's autonomy policy always asks about (messages to people, merges outside Ship, publishing, payments, deleting remote data, sign-ins, secrets, sudo, force) or a choice only they can make. When you do ask about a reversible choice, give ask_user your recommended option and goAheadAfterMinutes, so the work goes on if they are away."

/**
 * Any main thread may start, follow and manage other threads on its host. The guidance says how, so a person can ask any
 * thread to split work up, hand off a chore or check on other threads.
 */
const ORCHESTRATION_GUIDANCE = `You can manage this host's threads from here. thread_list, thread_board and project_list read where threads and projects stand (state, branch, head, pushed, pending follow-ups); read files in their folders directly instead of searching the disk.
Start a thread with thread_start for work that is separate from yours: a change in another project, a chore that would run longer than a couple of minutes, or work that needs another provider, model or host. Leave project out for a chore with no project. When one request needs changes in several projects, call thread_start once with a part per project, each with an id and the ids it needs. Give a thread with a checkable finish line (tests pass, a build succeeds) that finish line as goal, with checkWith when a command proves it.
When the person names a model with @ and its handle (such as @opus or @gpt-5.5), that model is a helper: for its view or a second opinion, call advisor with that model and their question as focus; for other work, call thread_start with the handle as model (agent_models lists the handles), or pass several as race to try one task on each. A helper reads this checkout in place and changes nothing; set writes true on the thread only when it must change code beside you, and it gets its own worktree. A helper on your own provider's model comes back as a sub-agent to run with your own sub-agent tool on that model. A helper's final answer reaches you in the turn you are working on, or starts your next turn when you are idle.
When the person writes @ and a name that is no model's handle but an active skill's (such as @reviewer check this), call thread_start with that name as skill and the rest of their message as the prompt: the helper follows the skill on the model and effort it names (yours where it names none) and only reads when the skill is read-only. A model handle wins over a skill of the same name.
A thread you start nests under this thread in the sidebar, reports back to you when it finishes or needs input, and stops with you. Pass reportBack false when the person only wants the work started and will follow it themselves, such as "start a thread to…" with nothing for you to do after: it runs on its own, unlinked, and you hear nothing more. When something has to happen after threads finish, call follow_up with their threadIds and a note, or pass followUp to thread_start, then end your turn: the final report that completes the set wakes you once with the note. Do not wait, sleep or poll meanwhile.
thread_message reaches any thread here by its threadId; a thread in another project you message is then followed, so its reports come back to you. It reads your message as from an agent, not from the person, so pass on what the person asked rather than deciding for them. Leave its mode at auto.
${ORCHESTRATOR_DECISIONS}
When the person asks to deliver, merge or push a finished thread, call thread_deliver with its threadId; do not merge or push its branch by hand. thread_done marks a finished thread done by its threadId; thread_update changes a thread's state, title, place in line or, while it waits, its brief and model. Archiving is the person's: use thread_archive only when they ask; thread_unarchive brings one back.
${RESOURCES_GUIDE}
${STORAGE_GUIDE}`

/** A thread with no project: a chore with its own folder in the Ramu folder. */
const CHORE_THREAD_GUIDANCE = `This thread has no project. Its working directory is its own folder in the person's Ramu folder; put what you make there, and work anywhere else on this host your access allows.
${CHORE_SAFETY}`

/** Which optional sections a chat's guidance includes; the text of each section is supplied by the caller or defined here. */
export interface GuidanceSections {
  /** Ramu's async questions, Ramu's questions made blocking, or only the provider's own question tool. */
  questions: 'async' | 'blocking' | 'native'
  /** The provider's own background commands are tracked, so the agent is told to mark the ones it waits on. */
  backgroundWait?: boolean
  advisor: boolean
  /** Main threads get request_secret; helpers have no card of their own to show. */
  secrets?: boolean
  /** Main threads can watch a pull request; a helper has nowhere for its feedback to arrive. */
  pullRequests?: boolean
  /** Main threads end delivered work with thread_done; helpers have no thread of their own to mark. */
  done?: boolean
  /** Goal instructions; main threads only. */
  goal: string | null
  memory: string | undefined
  toolSearch: boolean
  /** The provider finds MCP tools on demand itself, so Ramu's tools are listed but may not be in view. */
  nativeToolSearch?: boolean
  learning: string | undefined
  /** User-written rules, labelled as the user's own instructions. */
  rules?: string | undefined
  browser?: string | undefined
  /** Asks the agent to leave its co-author trailers and attribution footers out of commits and pull requests. */
  noCredits?: boolean
  /** A thread with no project, which gets its chore rules. */
  chores?: boolean
  /** A main thread that may start and manage threads. */
  orchestration?: boolean
  /** How the project delivers finished work when Ramu ships it by itself; main threads only. */
  delivery?: string | null
}

/** The guidance appended to a chat's system prompt (or sent ahead of its first prompt) through the Ramu tool connection. */
export function sessionGuidance(sections: GuidanceSections): string {
  const questions =
    sections.questions === 'async'
      ? QUESTION_PREAMBLE
      : sections.questions === 'blocking'
        ? BLOCKING_QUESTION_PREAMBLE
        : 'When you need a decision from the user, ask with your built-in question tool and wait for the answer. Never assume an unanswered decision.'
  let instructions = `${USER_MESSAGE_PREAMBLE}\n\n${TOOL_PRESENTATION_PREAMBLE}\n\n${FULL_TEXT_PREAMBLE}\n\n${FILE_LINK_PREAMBLE}\n\n${questions}`
  if (sections.backgroundWait) instructions += `\n\n${BACKGROUND_WAIT_GUIDE}`
  if (sections.advisor) instructions += `\n\n${ADVISOR_PREAMBLE}`
  if (sections.secrets) instructions += `\n\n${SECRET_PREAMBLE}`
  if (sections.pullRequests) instructions += `\n\n${PULL_REQUEST_WAIT_PREAMBLE}`
  if (sections.done) instructions += `\n\n${THREAD_DONE_PREAMBLE}`
  if (sections.goal !== null) instructions += `\n\n${sections.goal}`
  if (sections.memory) instructions += `\n\n${sections.memory}`
  instructions += `\n\n${BACKGROUND_TERMINAL_GUIDE}\n\n${USER_TERMINAL_GUIDE}`
  // Whichever search defers the tools, the agent still needs to know artifacts exist.
  if (sections.toolSearch || sections.nativeToolSearch) instructions += `\n\n${ARTIFACTS_SUMMARY}`
  if (sections.toolSearch) instructions += `\n\n${TOOL_DISCOVERY_INSTRUCTIONS}`
  else if (sections.nativeToolSearch) instructions += `\n\n${NATIVE_TOOL_DISCOVERY_INSTRUCTIONS}`
  if (sections.learning) instructions += `\n\n${sections.learning}`
  if (sections.browser) instructions += `\n\n${sections.browser}`
  if (sections.noCredits) instructions += `\n\n${NO_AGENT_CREDITS_GUIDANCE}`
  if (sections.orchestration) instructions += `\n\n${ORCHESTRATION_GUIDANCE}`
  if (sections.chores) instructions += `\n\n${CHORE_THREAD_GUIDANCE}`
  if (sections.delivery) instructions += `\n\n${sections.delivery}`
  if (sections.rules) instructions += `\n\n${sections.rules}`
  return instructions
}

/**
 * A helper's prompt opens with this text, byte for byte the same for every helper on every host, so the provider's
 * prompt cache serves it from the second helper on. Anything that varies goes after it (see `helperGuidance`).
 */
export const HELPER_PROMPT = `You are a helper agent in Ramu. Another agent's thread started you on this model to handle one request: a review, a question, a second opinion or a focused piece of work. Your first message is that request, written by that agent.
- Work in the folder you were started in. Unless the request says you have your own worktree to change, only read: do not edit files, commit, push or start long-running servers.
- Ramu's tools are available through its MCP server; use them only when the request needs them. Ask the person only for a decision the request cannot go on without.
- Do the work without waiting for replies, then end with one final message that answers the request directly and concisely, with file paths and line numbers where they help. That message is sent back to the thread that asked, as your answer.`

/** A helper's whole prompt: the fixed opening, then what varies between helpers (the person's rules, attribution). */
export function helperGuidance(sections: Pick<GuidanceSections, 'rules' | 'noCredits'>): string {
  return [HELPER_PROMPT, sections.noCredits ? NO_AGENT_CREDITS_GUIDANCE : '', sections.rules ?? '']
    .filter(Boolean)
    .join('\n\n')
}

/** The part of a helper's prompt after its fixed opening, empty when nothing varies. */
export const helperPromptTail = (instructions: string): string =>
  instructions.startsWith(HELPER_PROMPT) ? instructions.slice(HELPER_PROMPT.length).trim() : instructions

/**
 * Guidance for a runtime without a system slot, ahead of a message. It is labeled so a model does not read Ramu's
 * standing rules (goals, tools) as something the person asked for.
 */
export const guidanceBlock = (instructions: string): string =>
  `<ramu-session-guidance>\nRamu's standing instructions for this session, not the user's request:\n${instructions}\n</ramu-session-guidance>\n\n`
