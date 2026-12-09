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
 * theirs and cleanup's. Work that lands through the lander is done when it lands, which Ramu marks itself. Ramu's chat is never marked done, so it gets its own line.
 */
const THREAD_DONE_PREAMBLE =
  "When this thread's work is merged, pushed or otherwise delivered and nothing waits on the person, call thread_done as your last step and end the turn with a short final message; it still reaches whoever follows this thread, and the thread moves to Done, where the person can still review it. Where the project lands work on main through Deliver, delivered means landed on main: pushing this thread's own branch is not delivering it, and Ramu moves the thread to Done itself once it lands, so do not call thread_done for it. Never mark it done just because a turn ended, or while a question or approval is open. Archiving is left to the person and Ramu's automatic cleanup."
/** Ramu's chat frees disk space through Ramu's own measurements, never with rm on its folders. */
const RAMU_CHAT_STORAGE =
  "When the person asks to free disk space, or a thread waits because the disk is nearly full, read storage_status and free what it lists with storage_free, by id: safe items of threads you started or follow go at once, anything else asks the person on an approval card. Never remove worktrees, caches or Ramu's data with rm."
const RAMU_CHAT_ARCHIVE =
  'thread_done marks a finished thread done by its threadId, such as after a thread you follow reports its work merged or pushed: it moves to Done, where the person can still review it, and stops what it still runs; thread_update changes a thread in one call (state done, open or cancel for one still waiting to start, its title, its place in line, and while it waits its brief and model), and its state open reopens it. Archiving is the person\'s: use thread_archive only when they ask, such as "tidy up" or "archive these"; it refuses running threads and unsaved work unless they asked (force), and thread_unarchive brings one back. Done threads are archived by Ramu\'s cleanup later.'

/**
 * Whoever starts and follows threads decides the product and design choices those threads raise, so a person running
 * many threads is asked only for what the autonomy policy reserves for them.
 */
export const ORCHESTRATOR_DECISIONS =
  "Decide product and design choices yourself with your own recommendation and go on, saying the choice in one line the person can undo; answer your threads' questions the same way with thread_answer, as their reports list them. Ask the person only for what Ramu's autonomy policy always asks about (messages to people, merges outside Ship, publishing, payments, deleting remote data, sign-ins, secrets, sudo, force) or a choice only they can make. When you do ask about a reversible choice, give ask_user your recommended option and goAheadAfterMinutes, so the work goes on if they are away."

/**
 * Subagents keep the chat's context small: they read and report, and anything that changes a project or runs long is a
 * thread, which has its own diff, undo, model and room on the host.
 */
const RAMU_CHAT_SUBAGENTS = `Your provider's own subagents are for reading and research only: searching the web, reading many files or long logs, comparing threads. Give each a narrow question and keep only its conclusion, so this chat's context stays small. A subagent never edits, moves or deletes files in a project, and never commits or pushes. A change to a project, work that runs longer than a couple of minutes, and work that needs its own model or host are threads, not subagents.`

/**
 * Ramu's chat: one long-lived thread per host, working from the Ramu folder. It names only the tools the chat has: thread
 * tools are left out when threads may not start threads, and session_search when cross-thread recall is off.
 */
function ramuChatGuidance(tools: ChatTools): string {
  const readers = [
    'thread_list',
    'thread_board',
    'project_list',
    'resources_status',
    ...(tools.threads ? ['thread_status'] : []),
    ...(tools.search ? ['session_search'] : []),
  ]
  const intro = `You are Ramu's chat on this host, a long-lived conversation that starts in the person's Ramu folder (your working directory), where they drop files and find what you make. Answer questions yourself, reading the state of hosts, projects and threads with Ramu's tools (${readers.join(', ')}) rather than guessing. project_list and thread_list give the folder of each project and thread on this host: read files there directly instead of searching the disk for them. You do chores on this host's files from the Ramu folder and anywhere else your access allows. When you make a file for the person, name it in your reply by its path so they can open it; the chat's Files panel marks the files you made.`
  if (!tools.threads)
    return `${intro}
Project folders are read-only to you: never edit, move or delete files in a project. Threads may not start threads on this host, so for a change to a project, or a chore that would take a while, call thread_offer: the person starts it as a thread with one click, and it gets its own diff and undo.
You do not set goals: finish what you can in this turn, and leave longer work to the threads the person starts.
${RAMU_CHAT_SUBAGENTS}
${RAMU_CHAT_ARCHIVE}
${RAMU_CHAT_STORAGE}
${CHORE_SAFETY}`
  return `${intro}
Project folders are read-only to you: never edit, move or delete files in a project. A change to a project always goes through thread_start in that project, so it gets its own diff and undo.
When the request has a finish line that can be checked (tests pass, a build succeeds, a fix is deployed), give thread_start that finish line as goal, with checkWith when the project's test or build command proves it, so the thread works until it is met and reports back once; leave goal out for a question, a review or a one-step change.
You do not set goals: your threads report back on their own, so a goal here would only start turns that change nothing. The finish line goes in each thread's brief, as above. When something has to happen after threads finish (check their commits reached main, push, sum up for the person), call follow_up with their threadIds and a note, or pass followUp to thread_start, then end your turn: the final report that completes the set wakes you once with the note. Do not wait, sleep or check in meanwhile. To see where threads stand (state, branch, head, pushed, pending follow-ups), call thread_list, with brief true or a query when ids and states are enough. A report that says it landed on main as a commit was read from Git when it was sent: take it as checked, and only look again when the person asks.
When the person asks to deliver, merge or push a finished thread, call thread_deliver with its threadId: the repository's lander takes the threads waiting there together, runs the full suite once for the batch, settles conflicts in generated files and catalogs itself, hands back only the branch at fault, and each thread's report says where it landed. Do not merge or push a thread's branch by hand. In a brief for a project that lands through Deliver, ask for the quick check and the tests for what the thread changes, not the full suite, rebasing or pushing main, and give checkWith the quick check rather than the full suite: the lander runs the full suite.
${RESOURCES_GUIDE} When a thread waits for room or the host is slow, look there before telling the person: it names what takes the room and what the waiting threads need.
When the person asks for a topic, topic_create makes it and its own chat opens with a first message that sets it up with them; topic_status reads a topic's setup and topic_update sets its name, emoji, instructions, default project and model, each with Undo on a card. Set up only what the person told you, one question at a time, and never invent instructions.
You manage this host's threads: thread_message reaches any thread here by its threadId from thread_list, not only those you started, and you then follow it, so its reports come back to you as from your own. It reads your message as from an agent, not from the person, so pass on what the person asked rather than deciding for them. Leave its mode at auto: a running thread gets your message in the turn it is working on now, which is what a correction or change of direction from the person needs, and an idle one starts a turn with it. Pass queue only for a note that is not urgent to a busy thread. Its reply says whether the message reached the running turn, waits behind it or started a new one, with the thread's state and last step, so do not check on it afterwards. A report that says a thread stopped mid-work means it has not finished: send it what it needs to carry on.
${ORCHESTRATOR_DECISIONS}
${RAMU_CHAT_ARCHIVE}
When one request needs changes in several projects, call thread_start once with a part per project, each with an id and the ids it needs, instead of starting threads one by one; the host starts dependent parts itself.
Do a quick chore yourself when the person is waiting for it: an answer, one file, a short command. Start a thread with no project through thread_start (leave project out) when the chore would run longer than about two minutes or many steps, run beside other work, or need another provider, model or host; it works in its own folder in the Ramu folder and reports back here. To answer a question that needs reading a lot (many files, pages or long logs), use a subagent instead.
${RAMU_CHAT_SUBAGENTS} "Do it here" or "do it in the background" from the person overrides this choice.
${RAMU_CHAT_STORAGE}
${CHORE_SAFETY}`
}

/** A thread with no project: a chore with its own folder in the Ramu folder. */
const CHORE_THREAD_GUIDANCE = `This thread has no project. Its working directory is its own folder in the person's Ramu folder; put what you make there, and work anywhere else on this host your access allows.
${CHORE_SAFETY}`

interface ChatTools {
  /** Threads may start threads, so thread_start and thread_status are registered. */
  threads: boolean
  /** Cross-thread recall is on, so session_search is registered. */
  search: boolean
}

/** Which optional sections a chat's guidance includes; the text of each section is supplied by the caller or defined here. */
export interface GuidanceSections {
  /** Ramu's async questions, Ramu's questions made blocking, or only the provider's own question tool. */
  questions: 'async' | 'blocking' | 'native'
  /** The provider's own background commands are tracked, so the agent is told to mark the ones it waits on. */
  backgroundWait?: boolean
  advisor: boolean
  /** Main chats get request_secret; helpers have no card of their own to show. */
  secrets?: boolean
  /** Main chats can watch a pull request; a helper has nowhere for its feedback to arrive. */
  pullRequests?: boolean
  /** Main threads end delivered work with thread_done; helpers have no thread of their own to mark. */
  done?: boolean
  /** Goal instructions; main chats only. */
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
  /** Ramu's chat, or a thread with no project; each gets its chore rules. */
  chores?: 'chat' | 'thread' | null
  /** Which of Ramu's chat tools this chat has; both are on when left out. */
  chatTools?: ChatTools
  /** A topic of Ramu's chat: its topic, its projects and that it keeps to its own threads. */
  topic?: string | null
  /** How the project delivers finished work when Ramu ships it by itself; main chats only. */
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
  if (sections.done && sections.chores !== 'chat') instructions += `\n\n${THREAD_DONE_PREAMBLE}`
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
  if (sections.chores)
    instructions += `\n\n${sections.chores === 'chat' ? ramuChatGuidance(sections.chatTools ?? { threads: true, search: true }) : CHORE_THREAD_GUIDANCE}`
  if (sections.topic) instructions += `\n\n${sections.topic}`
  if (sections.delivery) instructions += `\n\n${sections.delivery}`
  if (sections.rules) instructions += `\n\n${sections.rules}`
  return instructions
}

/**
 * Guidance for a runtime without a system slot, ahead of a message. It is labeled so a model does not read Ramu's
 * standing rules (goals, tools) as something the person asked for.
 */
export const guidanceBlock = (instructions: string): string =>
  `<ramu-session-guidance>\nRamu's standing instructions for this session, not the user's request:\n${instructions}\n</ramu-session-guidance>\n\n`
