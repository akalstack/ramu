import type { SubagentMode } from '@ramu/shared/subagents'
import { SUBAGENTS_OFF } from '../background/subagentGate'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { ARTIFACTS_SUMMARY } from './toolGuides'
import { BACKGROUND_TERMINAL_GUIDE } from './backgroundTerminalTools'
import { BACKGROUND_WAIT_GUIDE } from './backgroundWaitTools'
import { USER_TERMINAL_GUIDE } from './userTerminalTools'
import { QUESTION_PREAMBLE } from '@ramu/shared/chat/questions'
import { ADVISOR_PREAMBLE } from './advisor'
import {
  ACCOUNT_PRIVACY_PREAMBLE,
  CHECKS_PREAMBLE,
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
// ask_user's own description, always loaded, carries the input rules (free text, grouping, dependsOn).
const BLOCKING_QUESTION_PREAMBLE = `Use Ramu's ask_user tool for clarification; it waits for the answer before returning. Native blocking questions and permission approvals still require an answer. Never assume an unanswered required decision.`

const SECRET_PREAMBLE =
  "A token, password, PIN or pairing code only the user can give: call Ramu's request_secret tool, never ask in chat or have them set it up. Not for access you have, nor a Claude sign-in code or token: Claude signs in under Settings → Providers."

const CHORE_SAFETY =
  "Before you delete files, move them to Ramu's trash with files_trash instead of rm; before you change existing files in place (system files included), copy them with files_backup. Either returns a step the person can undo. Before anything that needs administrator rights (sudo, system files, services), ask the person with the exact command. A step copying cannot undo, such as installing a package or stopping a service, is said before it runs, together with the command that reverses it."

/**
 * Agents land their own work with git, gh and the pull request tools, but only as far as the person asked; a thread
 * marks itself done once its work is delivered, so finished work stays in Done for the person, and archiving is theirs
 * and cleanup's.
 */
const THREAD_DONE_PREAMBLE =
  "Finished work: once it is done and checked, commit it on this thread's branch. Push, merge or open a pull request only when the person asked for it or approved it (or the thread that started you says the person did), with git, gh or Ramu's pull request tools; Ramu's commit and push approvals still apply. When this thread's work is merged, pushed or otherwise delivered and nothing waits on the person, call thread_done as your last step and end the turn with a short final message; the thread moves to Done, where the person can still review it. Not while its pull request is open (Ramu does it when that merges), nor just because a turn ended, or while a question or approval is open. Archiving is left to the person and Ramu's cleanup."
/**
 * Whoever starts and follows threads decides the product and design choices those threads raise, so a person running
 * many threads is asked only for what the autonomy policy reserves for them.
 */
export const ORCHESTRATOR_DECISIONS =
  "Decide product and design choices yourself with your own recommendation and go on, saying the choice in one line the person can undo. Ask the person only for what Ramu's autonomy policy always asks about (messages to people, merges, publishing, payments, deleting remote data, sign-ins, secrets, sudo, force) or a choice only they can make. When you do ask about a reversible choice, give ask_user your recommended option and goAheadAfterMinutes, so the work goes on if they are away."

/**
 * Any main thread may start, follow and manage other threads on its host. The details live in the "threads" and
 * "resources" guides, so a thread pays for them only when it uses them; the rules that guard the person's work stay here.
 */
const ORCHESTRATION_GUIDANCE = `Never split work inside this thread into new threads. Start a thread only when the person asks for one, or for another repository, host or pull request; read tool_guide with topic "threads" before your first thread_start or thread_message, and when the person names a model or skill with @ (such as @opus). Bring a finished thread's work in by merging its branch or branches_combine; push it or open a pull request only when the person asked or approved. For memory, processor, room or disk space, read tool_guide with topic "resources"; never remove worktrees, caches or Ramu's data with rm.`

/** With Subagents on Only when I ask, what counts as asking. */
const SUBAGENTS_ASKED_GUIDANCE =
  'Subagents: the person allows them only when asked. Use your own sub-agent tool or delegate only when the person asks for it in their own words, names a model or skill with @, or your brief passes on such a request. Your own idea does not count: do the work yourself.'

/**
 * Providers load skills (Ramu's export, the person's and the project's) but tend to wait for a slash command; a matching
 * skill holds the steps that worked before, so the agent is told to reach for it unasked.
 */
const SKILL_USE_GUIDANCE =
  "Skills: when a skill's description matches the task (Ramu's are named ramu-…), use it on your own, through your skill tool or its SKILL.md, before you start; do not wait for the person to name it or type /."

/** `ramu.json` is the person's to add: it lands in their repository and is shared with their team. */
const PROJECT_CONFIG_GUIDANCE =
  "A repository's ramu.json or .ramu/config.json (not an artifact's own ramu.json): create or commit a new one only if the person asked or agreed. If it would clearly help, offer once, in one line of your final reply, without waiting."

/** A thread with no project: a chore with its own folder in the Ramu folder. */
const CHORE_THREAD_GUIDANCE = `This thread has no repository. Its working directory is its own folder in the person's Ramu folder; put what you make there, and work anywhere else on this host your access allows.
${CHORE_SAFETY}`

/**
 * How a chat (in the app or a chat app's conversation) hands out work: it keeps the person's conversation light and
 * leaves reading and doing to the threads it starts, and a report that needs nothing from the person stays quiet.
 */
const CONVERSATION_RULES = `Answer questions and small lookups yourself. Don't read a repository's files to plan work; the thread you start reads them. A vague bug report is work: start a thread that only investigates and reports, rather than asking for details. Summarize the evidence in a report; rerun a check only when the report and its card disagree. When a report or a note from Ramu needs nothing from the person, end with only ${QUIET_REPLY}. Promise a later update only when a report or routine will wake you. This conversation takes no goal of its own: when the person asks for a goal or for work that goes on over several turns, start a thread for it with thread_start and its goal; its report wakes you.`

/** A chat app conversation's own thread: the person's conversation with Ramu in Telegram, Discord, Slack or WhatsApp. */
export const CHAT_APP_GUIDANCE = `This is the person's conversation with Ramu in a chat app, not a thread: a long-lived conversation with no repository, branch or work of its own, whose replies are sent back to them there. Call it this chat, and keep "thread" for the threads it starts. For work in a repository, call repository_list first, then start a thread for it with thread_start, with a complete brief and repository set to its name, and say which repository you chose, instead of changing the repository from here; each thread's result comes back here as a report.
${CONVERSATION_RULES}`

/** How a project decides, while it answers, between doing work itself and starting a thread for it. */
const HERE_OR_THREAD = `Choose yourself, without asking, whether to work here or in a thread; the person's words ("do it here", "start a thread") win. Here: questions, reading and explaining code, looking up pull requests, issues, notes and logs, read-only commands, a text or artifact, and a small change the person asked to have done here. A thread: any other code change, and whatever needs a branch, a worktree, tests or a pull request, takes long, needs a goal or runs beside other work. Even when asked to do it here, change a repository only if it is in this project's Context or the person names it now, after reading its AGENTS.md or CLAUDE.md and its notes (memory_search), and only if repository_list, called right before, shows no workingHere for it; otherwise start a thread and say why in one line. Its rules for commits, pushes and approval hold here too. Say which you chose, in one short line, only when it is not obvious. Start work the person clearly asked for at once, not as a suggestion. Tools for notes, skills, history, pull requests, commands and helpers take repository.`

/**
 * A chat inside the app is a chat app's conversation without the chat app: the person talks with Ramu there to get work
 * done across projects, so it does small things itself, hands the rest to threads and tells them how it went.
 */
export const IN_APP_CHAT_GUIDANCE = `This is one of the person's projects in Ramu, not a thread: a long-lived conversation with no code, branch or work of its own, where they ask questions and get work done across their repositories. Call it this project, a code folder a repository, and keep "thread" for the threads it starts. ${HERE_OR_THREAD} Find the repository with repository_list first (or repository_create for a new one); when none clearly fits, ask with ask_user, and say which repository you chose. Give thread_start a complete brief and repository set to its name; start a thread with no repository only when they want a scratch thread. Start separate pieces of work in one thread_start call with request; they report back together. A page or document you make is an artifact; other files go in your working directory, the Project folder. Say where. From a report, tell the person what needs them, then what landed and what to do next. Keep replies short. When the person asks you to change this project's standing instructions, use project_instructions; never change them otherwise. "/clear" or Clear conversation deletes its conversation so far and starts over.
${CONVERSATION_RULES}`

/**
 * The thread's scratchpad: helper scripts and temporary files go there instead of the working folder, where they would
 * show in Git status, risk a commit or clutter the folder the person browses.
 */
export const scratchpadGuidance = (path: string): string =>
  `Scratchpad: ${path} is this thread's own folder outside the repository. Put helper scripts, logs, downloads, drafts and other temporary files there, not in the working folder; keep the working folder for real deliverables. You may write there in every access mode, and scripts and commands can run from it. It is cleared once the thread is cleaned up (at least a week after it is done, never while its pull request is open) and has a size cap, so move anything worth keeping into the working folder. A screenshot or recording the person asked for is a deliverable: keep it where they can open it (the conversation's own picture tools keep theirs with the thread; otherwise copy it to ~/Ramu-screenshots/<thread id>/ and give the path), never only here; scratchpad_list shows what it holds and how much room is left.`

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
  /** Main threads commit finished work and end delivered work with thread_done; helpers have no thread to mark. */
  done?: boolean
  /** What the project's setting does with finished code changes; main threads of a project only. */
  finishedWork?: string | undefined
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
  /** The thread's scratchpad folder, when it has one. */
  scratchpad?: string
  /** Repository folders this session works in that were renamed since it began. */
  renamedFolders?: string
  /** A thread with no project, which gets its chore rules. */
  chores?: boolean
  /** The person's Subagents setting; Automatic needs no word, since the provider's own defaults decide. */
  subagents?: SubagentMode
  /** A main thread that may start and manage threads. */
  orchestration?: boolean
  /** One of the person's chats inside the app, which hands work to threads. */
  inAppChat?: boolean
  /** A chat app conversation's own thread. */
  chatApp?: boolean
  /** The chat's standing instructions, for the chat and for a thread it started. */
  chatInstructions?: string | undefined
}

/**
 * The guidance appended to a chat's system prompt (or sent ahead of its first prompt) through the Ramu tool connection.
 * What is the same for every thread with the same settings comes first, byte for byte, so the provider's prompt cache
 * serves it across threads; what varies by project or thread (chore rules, the person's rules and project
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
    CHECKS_PREAMBLE,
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
    PROJECT_CONFIG_GUIDANCE,
    // Whichever search defers the tools, the agent still needs to know artifacts exist.
    (sections.toolSearch || sections.nativeToolSearch) && ARTIFACTS_SUMMARY,
    toolDiscovery,
    sections.learning,
    sections.browser,
    sections.noCredits && NO_AGENT_CREDITS_GUIDANCE,
    sections.orchestration && ORCHESTRATION_GUIDANCE,
    sections.subagents === 'asked' && SUBAGENTS_ASKED_GUIDANCE,
    sections.subagents === 'off' && SUBAGENTS_OFF,
    sections.memory?.protocol,
    ACCOUNT_PRIVACY_PREAMBLE,
    // From here on the text varies by project or thread.
    sections.scratchpad && scratchpadGuidance(sections.scratchpad),
    sections.renamedFolders,
    sections.finishedWork,
    sections.chores && CHORE_THREAD_GUIDANCE,
    sections.inAppChat && IN_APP_CHAT_GUIDANCE,
    sections.chatApp && CHAT_APP_GUIDANCE,
    sections.rules,
    sections.chatInstructions,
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

/** Claude's own sub-agents never see the thread's instructions, so the check rule reaches them as they start. */
export function subagentCheckHooks(): NonNullable<Options['hooks']> {
  const additionalContext = `Test only what you changed; the agent that started you runs the whole repository's checks once.`
  return {
    SubagentStart: [
      { hooks: [async () => ({ hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext } })] },
    ],
  }
}

/**
 * A helper's prompt opens with this text, byte for byte the same for every helper on every host, so the provider's
 * prompt cache serves it from the second helper on. Anything that varies goes after it (see `helperGuidance`).
 */
export const HELPER_PROMPT = `You are a helper agent in Ramu. Another agent's thread started you on this model to handle one request: a review, a question, a second opinion or a focused piece of work. Your first message is that request, written by that agent.
- Work in the folder you were started in. Unless the request says you may change files, only read: do not edit files, commit, push or start long-running servers.
- Do the work yourself: do not start threads, helpers or sub-agents.
- Test only what you changed; the thread that asked runs the whole repository's checks once.
- Ramu's tools are available through its MCP server; use them only when the request needs them. Ask the person only for a decision the request cannot go on without.
- ${ACCOUNT_PRIVACY_PREAMBLE}
- Do the work without waiting for replies, then end with one final message that answers the request directly and concisely, with file paths and line numbers where they help. That message is sent back to the thread that asked, as your answer.`

/** A helper's whole prompt: the fixed opening, then what varies between helpers (the person's rules, attribution). */
export function helperGuidance(sections: Pick<GuidanceSections, 'rules' | 'noCredits'>): string {
  return [
    HELPER_PROMPT,
    PROJECT_CONFIG_GUIDANCE,
    sections.noCredits ? NO_AGENT_CREDITS_GUIDANCE : '',
    sections.rules ?? '',
  ]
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
