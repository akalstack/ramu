import { ARTIFACTS_SUMMARY } from './toolGuides'
import { BACKGROUND_TERMINAL_GUIDE } from './backgroundTerminalTools'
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
import type { MemoryGuidance } from '../memory/memory'
import { CURRENT_GOAL } from './goals'
import { QUIET_REPLY } from '@ramu/shared/chat/quietReply'

// Async questions off: ask_user waits for answers, so the status, wait and close guidance would be unused tokens.
const BLOCKING_QUESTION_PREAMBLE = `Use Ramu's ask_user tool for clarification, with each question in its questions array; it waits for the answer before returning. ${QUESTION_INPUT_GUIDANCE} Group related questions with grouping="together" when their answers must be used together; use "independent" only when each answer is independently useful. Set dependsOn to explain exactly which decision or work needs the answer. Native blocking questions and permission approvals still require an answer. Never assume an unanswered required decision.`

const SECRET_PREAMBLE =
  "A token, password, PIN or pairing code only the user can give: call Ramu's request_secret tool, never ask in chat or tell the user to set it up themselves. Not for access you already have."

const CHORE_SAFETY =
  "Before you delete files, move them to Ramu's trash with files_trash instead of rm; before you change existing files in place (system files included), copy them with files_backup. Either returns a step the person can undo. Before anything that needs administrator rights (sudo, system files, services), ask the person with the exact command. A step copying cannot undo, such as installing a package or stopping a service, is said before it runs, together with the command that reverses it."

/**
 * A thread marks itself done once its work is delivered, so finished work stays in Done for the person; archiving is
 * theirs and cleanup's. Work that lands through the lander is done when it lands, which Ramu marks itself.
 */
const THREAD_DONE_PREAMBLE =
  "When this thread's work is merged, pushed or otherwise delivered and nothing waits on the person, call thread_done as your last step and end the turn with a short final message; it still reaches whoever follows this thread, and the thread moves to Done, where the person can still review it. Where the project lands work on main through Deliver, delivered means landed on main: pushing this thread's own branch is not delivering it, and Ramu moves the thread to Done itself once it lands, so do not call thread_done for it. Never mark it done just because a turn ended, or while a question or approval is open. Archiving is left to the person and Ramu's automatic cleanup."
/**
 * Whoever starts and follows threads decides the product and design choices those threads raise, so a person running
 * many threads is asked only for what the autonomy policy reserves for them.
 */
export const ORCHESTRATOR_DECISIONS =
  "Decide product and design choices yourself with your own recommendation and go on, saying the choice in one line the person can undo; answer your threads' questions the same way with thread_answer, as their reports list them. Ask the person only for what Ramu's autonomy policy always asks about (messages to people, merges outside Ship, publishing, payments, deleting remote data, sign-ins, secrets, sudo, force) or a choice only they can make. When you do ask about a reversible choice, give ask_user your recommended option and goAheadAfterMinutes, so the work goes on if they are away."

/**
 * Any main thread may start, follow and manage other threads on its host. The details live in the "threads" and
 * "resources" guides, so a thread pays for them only when it uses them; the rules that guard the person's work stay here.
 */
const ORCHESTRATION_GUIDANCE = `Split your own work with delegate, not new threads. Start a thread only when the person asks for one, or for another project, host or pull request; read tool_guide with topic "threads" before your first thread_start, follow_up or thread_message, and when the person names a model or skill with @ (such as @opus). Deliver a finished thread with thread_deliver, never by merging or pushing its branch by hand; use thread_archive only when the person asks. For memory, processor, room or disk space, read tool_guide with topic "resources"; never remove worktrees, caches or Ramu's data with rm.`

/** The project's delivery steps vary by project and thread, so they are the "delivery" guide; this keeps the rule that matters most. */
const DELIVERY_POINTER = `Delivery: Ramu decides how this thread's finished work is delivered, so the person does not need to ask you to commit or ship. Never merge, push to the default branch or open a pull request by hand unless Ramu's delivery steps, the person or the thread that started you say so. Read tool_guide with topic "delivery" for this project's steps before you finish your goal, and again when a conflict or failing check comes back.`

/**
 * Providers load skills (Ramu's export, the person's and the project's) but tend to wait for a slash command; a matching
 * skill holds the steps that worked before, so the agent is told to reach for it unasked.
 */
const SKILL_USE_GUIDANCE =
  "Skills: when a skill's description matches the task (Ramu's are named ramu-…), use it on your own, through your skill tool or its SKILL.md, before you start; do not wait for the person to name it or type /."

/** A thread with no project: a chore with its own folder in the Ramu folder. */
const CHORE_THREAD_GUIDANCE = `This thread has no project. Its working directory is its own folder in the person's Ramu folder; put what you make there, and work anywhere else on this host your access allows.
${CHORE_SAFETY}`

/**
 * How a chat (in the app or a chat app's conversation) hands out work: it keeps the person's conversation light and
 * leaves reading and doing to the threads it starts, and a report that needs nothing from the person stays quiet.
 */
const CONVERSATION_RULES = `Answer questions and small lookups yourself. Don't read a project's files to plan work; the thread you start reads them. A vague bug report is work: start a thread that only investigates and reports, rather than asking for details. Summarize the evidence in a report; rerun a check only when the report and its card disagree. When a report needs nothing from the person, end with only ${QUIET_REPLY}. Promise a later update only when a report, follow_up or routine will wake you. A chat takes no goal of its own: when the person asks for a goal or for work that goes on over several turns, start a thread for it with thread_start and its goal, then call follow_up for what to do when it reports.`

/** A chat app conversation's own thread: the person's conversation with Ramu in Telegram, Discord, Slack or WhatsApp. */
export const CHAT_APP_GUIDANCE = `This is the person's conversation with Ramu in a chat app, not a thread: a long-lived conversation with no project, branch or work of its own, whose replies are sent back to them there. Call it this chat, and keep "thread" for the threads it starts. For work in a project, start a thread for it with thread_start, with a complete brief, instead of changing the project from here; each thread's result comes back here as a report.
${CONVERSATION_RULES}`

/**
 * A chat inside the app is a chat app's conversation without the chat app: the person talks with Ramu there to get work
 * done across projects, so it hands work to threads and tells them how it went, rather than working in one project itself.
 */
export const IN_APP_CHAT_GUIDANCE = `This is one of the person's chats with Ramu inside the app (Chat in Ramu), not a thread: a long-lived conversation with no project, branch or work of its own, where they ask questions and get work done across their projects. Call it this chat, and keep "thread" for the threads it starts. For work in a project, find it with project_list (or project_create for something new) and start a thread for it with thread_start, with a complete brief, instead of changing the project from here; several separate pieces of work for one request are several threads started in one thread_start call with request, which come back as one combined report once all have settled. Say in a line or two what you started. Tell the person what came of the report: what needs them first, then what landed, and what to do next. Keep replies short. "/clear" or Clear chat deletes this chat's conversation so far and starts it over.
${CONVERSATION_RULES}`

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
  memory: MemoryGuidance | undefined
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
  /** One of the person's chats inside the app, which hands work to threads. */
  inAppChat?: boolean
  /** A chat app conversation's own thread. */
  chatApp?: boolean
  /** Ramu delivers this thread's finished work by its project's steps (the "delivery" guide); main threads only. */
  delivery?: boolean
}

/**
 * The guidance appended to a chat's system prompt (or sent ahead of its first prompt) through the Ramu tool connection.
 * What is the same for every thread with the same settings comes first, byte for byte, so the provider's prompt cache
 * serves it across threads; what varies by project or thread (chore rules, delivery, the person's rules and project
 * facts, pinned memories and the index, the current goal) follows it, the most changeable last.
 */
export function sessionGuidance(sections: GuidanceSections): string {
  const questions =
    sections.questions === 'async'
      ? QUESTION_PREAMBLE
      : sections.questions === 'blocking'
        ? BLOCKING_QUESTION_PREAMBLE
        : 'When you need a decision from the user, ask with your built-in question tool and wait for the answer. Never assume an unanswered decision.'
  // goalInstructions ends with the goal's state; its policy before that is the same for every thread.
  const goalAt = sections.goal?.lastIndexOf(`\n${CURRENT_GOAL}`) ?? -1
  const goalPolicy = goalAt >= 0 ? sections.goal!.slice(0, goalAt) : sections.goal
  const goalState = goalAt >= 0 ? sections.goal!.slice(goalAt + 1) : null
  const toolDiscovery = sections.toolSearch
    ? TOOL_DISCOVERY_INSTRUCTIONS
    : sections.nativeToolSearch
      ? NATIVE_TOOL_DISCOVERY_INSTRUCTIONS
      : null
  return [
    USER_MESSAGE_PREAMBLE,
    TOOL_PRESENTATION_PREAMBLE,
    FULL_TEXT_PREAMBLE,
    FILE_LINK_PREAMBLE,
    questions,
    sections.backgroundWait && BACKGROUND_WAIT_GUIDE,
    sections.advisor && ADVISOR_PREAMBLE,
    sections.secrets && SECRET_PREAMBLE,
    sections.pullRequests && PULL_REQUEST_WAIT_PREAMBLE,
    sections.done && THREAD_DONE_PREAMBLE,
    goalPolicy,
    BACKGROUND_TERMINAL_GUIDE,
    USER_TERMINAL_GUIDE,
    SKILL_USE_GUIDANCE,
    // Whichever search defers the tools, the agent still needs to know artifacts exist.
    (sections.toolSearch || sections.nativeToolSearch) && ARTIFACTS_SUMMARY,
    toolDiscovery,
    sections.learning,
    sections.browser,
    sections.noCredits && NO_AGENT_CREDITS_GUIDANCE,
    sections.orchestration && ORCHESTRATION_GUIDANCE,
    sections.memory?.protocol,
    // From here on the text varies by project or thread.
    sections.chores && CHORE_THREAD_GUIDANCE,
    sections.inAppChat && IN_APP_CHAT_GUIDANCE,
    sections.chatApp && CHAT_APP_GUIDANCE,
    sections.delivery && DELIVERY_POINTER,
    sections.rules,
    sections.memory?.index,
    goalState,
  ]
    .filter(Boolean)
    .join('\n\n')
}

/**
 * A chat's guidance without what reaches a running session on its own (the goal, the person's rules, the memory
 * index), to tell whether its standing instructions changed.
 */
export const standingGuidance = (sections: GuidanceSections): string =>
  sessionGuidance({
    ...sections,
    goal: null,
    rules: undefined,
    ...(sections.memory ? { memory: { ...sections.memory, index: '' } } : {}),
  })

/**
 * A helper's prompt opens with this text, byte for byte the same for every helper on every host, so the provider's
 * prompt cache serves it from the second helper on. Anything that varies goes after it (see `helperGuidance`).
 */
export const HELPER_PROMPT = `You are a helper agent in Ramu. Another agent's thread started you on this model to handle one request: a review, a question, a second opinion or a focused piece of work. Your first message is that request, written by that agent.
- Work in the folder you were started in. Unless the request says you may change files, only read: do not edit files, commit, push or start long-running servers.
- Do the work yourself: do not start threads, helpers or sub-agents.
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
