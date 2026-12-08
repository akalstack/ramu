import { NO_PROJECT, type MessageOrigin, type RamuTopic } from '@ramu/shared/types'
import { isPlaceholderTopicName } from '@ramu/shared/topicEmoji'

/**
 * Whether a new topic gets a first message from Ramu's chat. A topic opened with its instructions already written, or
 * with threads moved into it, gets only a light one that confirms the setup and offers next steps; a topic moved out of
 * the main chat already has its conversation and gets none.
 */
export type WelcomeKind = 'full' | 'light'

export function welcomeKind(
  topic: Pick<RamuTopic, 'instructions' | 'threadIds'>,
  carried: boolean,
): WelcomeKind | null {
  if (carried) return null
  return topic.instructions?.trim() || topic.threadIds.length ? 'light' : 'full'
}

/** Words of a name that say what it is about; short words and digits-only ones match too much. */
const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 3 && !/^\d+$/.test(word))

/**
 * Projects whose names share a word with the topic's name, best match first, for the first message to suggest as the
 * default project. A topic that still has the placeholder name matches nothing.
 */
export function suggestProjects(
  title: string,
  projects: { id: string; name: string }[],
  exclude: string[] = [],
  limit = 3,
): string[] {
  if (isPlaceholderTopicName(title)) return []
  const wanted = new Set(words(title))
  const whole = title.toLowerCase()
  return projects
    .filter((project) => project.id !== NO_PROJECT && !exclude.includes(project.name))
    .map((project) => {
      const own = words(project.name)
      const shared = own.filter((word) => wanted.has(word)).length
      const contained = whole.includes(project.name.toLowerCase()) ? 2 : 0
      return { name: project.name, score: shared + contained }
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((entry) => entry.name)
}

/** The chips of the first message, by the person's language; the agent offers exactly these as ask_user options. */
export const WELCOME_CHIPS = {
  en: { instructions: 'Set instructions', project: 'Pick a default project', skip: 'Skip', routine: 'Add a routine' },
  id: { instructions: 'Atur instruksi', project: 'Pilih proyek bawaan', skip: 'Lewati', routine: 'Tambah rutinitas' },
} as const

/** The rules of setting a topic up, for Ramu's chat and each topic's chat. */
export const TOPIC_SETUP_GUIDE = `Setting a topic up (topic_status reads its setup, topic_update sets it): onboard only when a topic is new or the person asks, and keep it to one question at a time. Never invent instructions: write into topic_update only what the person told you, in their words, and read the wording back in the chat before you set it. A default project is the first of the topic's projects; suggest ones from project_list whose names match the subject, and set one only when the person picks it. Name and emoji are cosmetic and apply with Undo; replacing instructions that are already there, or changing the topic's model, asks the person first. Access stays the person's own choice: never try to change it. Offer connectors (tool_suggest) and routines (routine_create) only when they fit the subject, and one at a time. If the person skips, stop onboarding and do not bring it up again unless they ask.`

export interface WelcomeInput {
  topic: Pick<RamuTopic, 'title' | 'instructions' | 'projects'>
  kind: WelcomeKind
  /** The person's app language; Indonesian is addressed as "kamu". */
  language?: string
  /** Project names that match the topic's name, best first. */
  suggested: string[]
}

/** What the first message's turn is told: who the person is to this topic, what to say, and the one question to ask. */
export function welcomePrompt(input: WelcomeInput): string {
  const { topic, kind, language, suggested } = input
  const indonesian = language === 'id'
  const chips = indonesian ? WELCOME_CHIPS.id : WELCOME_CHIPS.en
  const placeholder = isPlaceholderTopicName(topic.title)
  const spoken = indonesian
    ? 'Write in Indonesian and address the person as “kamu”, never “Anda”.'
    : 'Write in English.'
  const named = placeholder
    ? 'The topic still has a placeholder name, so do not use it; ask what to call it, and give it that name with topic_update once the person answers.'
    : `The topic is called “${topic.title}”; use that name once, naturally.`
  const defaultProject = topic.projects[0]?.name
  const options =
    kind === 'full'
      ? [chips.instructions, ...(defaultProject ? [chips.routine] : [chips.project]), chips.skip]
      : [...(defaultProject ? [chips.routine] : [chips.project]), chips.skip]
  const projectLine = defaultProject
    ? `Its default project is already ${defaultProject}.`
    : suggested.length
      ? `Projects that might fit by name: ${suggested.join(', ')}. Mention them as a suggestion; do not set one yet.`
      : 'No project name stands out; call project_list if you want to suggest likely ones.'
  const header = `Ramu just opened this topic for the person and this is your first message in it; they have not written anything yet. ${spoken} ${named} Be short and warm: three or four sentences at most, no lists, no headings. This takes one turn: post the message, call ask_user once, then end the turn.`
  const ask = `Call ask_user with one question and exactly these options as chips, in this order: ${options.map((o) => `“${o}”`).join(', ')}. Use header “${indonesian ? 'Atur topik' : 'Topic setup'}”, multiSelect false, and the question itself must be the one in your message. If they choose Skip, answer with one line and stop onboarding.`
  const rules =
    'Change nothing now: do not call topic_update in this turn, and never invent instructions the person did not give.'
  if (kind === 'light')
    return `${header}
The topic already has setup: ${topic.instructions?.trim() ? 'its instructions are written' : 'threads were moved into it'}. ${projectLine} Confirm in one line that you have it (do not repeat the instructions back), then offer the next step that fits: a default project if it has none, a routine or a connector that suits the subject. Ask only whether they want that.
${ask}
${rules}`
  return `${header}
In your message: say in one sentence what a topic is for (a chat of its own kept to one subject, with its own instructions, default project and routines); ask what the topic is about and what good help looks like, as one question; and offer to set its instructions, its default project, and any connectors or routines that fit. ${projectLine}
${ask}
${rules}`
}

/** What the first message needs of the host: the topic's chat session, a way to send it a message, and two settings. */
export interface WelcomeHost {
  sessionOf(taskId: string): string | null
  /** Sends a message as Ramu, not the person: the turn starts on the topic's own host and model. */
  send(sessionId: string, text: string, from: Extract<MessageOrigin, { kind: 'ramu' }>): Promise<void>
  projects(): { id: string; name: string }[]
  language(): string | undefined
}

/**
 * Starts the one short turn that posts a topic's first message. Best effort: the topic works without it, so a turn
 * that cannot start leaves the topic as it was, and the person simply sees an empty chat.
 */
export async function startWelcome(host: WelcomeHost, topic: RamuTopic, kind: WelcomeKind): Promise<boolean> {
  const sessionId = host.sessionOf(topic.taskId)
  if (!sessionId) return false
  const known = host.projects()
  const prompt = welcomePrompt({
    topic,
    kind,
    ...(host.language() ? { language: host.language()! } : {}),
    suggested: suggestProjects(
      topic.title,
      known,
      topic.projects.map((project) => project.name),
    ),
  })
  try {
    await host.send(sessionId, prompt, { kind: 'ramu', title: 'Ramu opened this topic' })
    return true
  } catch {
    return false
  }
}
