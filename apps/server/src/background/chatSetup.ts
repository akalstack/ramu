import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { TOPIC_INSTRUCTIONS_MAX, type MessageOrigin } from '@ramu/shared/types'
import type { TopicChangeValues } from '@ramu/shared/topicChanges'
import { MAIN_CHAT_CARD, type TopicChanges } from './topicChanges'

/** The main chat's own name and instructions, set by the person or by onboarding with their words. */
export const MAIN_CHAT_SETUP = 'ramu-chat-setup'
/** When the main chat's first message was started on this host, so it is made once. */
const MAIN_CHAT_WELCOMED = 'ramu-chat-welcomed'
/** The main chat's name until the person gives it another. */
export const MAIN_CHAT_TITLE = 'Main chat'
/** The longest name the main chat takes. */
const NAME_MAX = 80

export interface MainChatSetup {
  name?: string
  instructions?: string
}

interface Store {
  getAppState<T>(key: string, fallback: T): T
  setAppState(key: string, value: unknown): void
}

export const mainChatSetup = (store: Pick<Store, 'getAppState'>): MainChatSetup =>
  store.getAppState<MainChatSetup>(MAIN_CHAT_SETUP, {})

/** The main chat's name as it shows: its own, or "Main chat". */
export const mainChatName = (store: Pick<Store, 'getAppState'>): string =>
  mainChatSetup(store).name?.trim() || MAIN_CHAT_TITLE

/** The values a card of the main chat's setup compares and restores. */
export const mainChatValues = (store: Pick<Store, 'getAppState'>): TopicChangeValues => ({
  title: mainChatName(store),
  instructions: mainChatSetup(store).instructions ?? '',
})

/** The main chat's instructions, for its system prompt. */
export function mainChatGuidance(setup: MainChatSetup): string | null {
  const instructions = setup.instructions?.trim()
  return instructions
    ? `The person's instructions for this chat:\n<chat-instructions>\n${instructions}\n</chat-instructions>`
    : null
}

/** What this host knows of the person's setup, for the status the main chat reads and the welcome it gives. */
export interface ChatSetupFacts {
  name: string
  instructions: string
  /** Notes about who the person is and how they work (memory kind user). */
  aboutYou: number
  projects: string[]
  /** Other Ramu hosts this one is linked to. */
  hosts: string[]
  /** Phones and other computers paired to this host. */
  devices: string[]
  /** Installed connectors, such as mail and calendar suites. */
  connectors: string[]
}

const MAIL_OR_CALENDAR = /mail|calendar|google|microsoft|outlook|gmail/i

/** The setup steps the main chat's onboarding covers, in the order it offers them. */
export type ChatSetupStep = 'about-you' | 'projects' | 'mail-calendar' | 'hosts' | 'phone' | 'instructions'

export function missingSteps(facts: ChatSetupFacts): ChatSetupStep[] {
  return [
    ...(facts.aboutYou ? [] : ['about-you' as const]),
    ...(facts.projects.length ? [] : ['projects' as const]),
    ...(facts.connectors.some((name) => MAIL_OR_CALENDAR.test(name)) ? [] : ['mail-calendar' as const]),
    ...(facts.hosts.length ? [] : ['hosts' as const]),
    ...(facts.devices.length ? [] : ['phone' as const]),
    ...(facts.instructions.trim() ? [] : ['instructions' as const]),
  ]
}

export function chatSetupStatus(facts: ChatSetupFacts) {
  return { ...facts, renamed: facts.name !== MAIN_CHAT_TITLE, missing: missingSteps(facts) }
}

/** How each step is done; the agent uses these tools rather than any of its own. */
const STEP_HOW: Record<ChatSetupStep, string> = {
  'about-you':
    'who they are and how they like to work: ask, then save what they said with memory_save as kind user, in their words',
  projects: 'their projects: project_list, then project_add for a folder they name or project_create for a new one',
  'mail-calendar':
    'their mail and calendar: tool_suggest the Google or Microsoft connector they use; the person signs in themselves',
  hosts:
    'another computer of theirs: settings_find "hosts" and point them to linking it; never try to link it yourself',
  phone: 'their phone: settings_find "pair" and point them to pairing it; never make a pairing code yourself',
  instructions: 'this chat’s own instructions and name: chat_update, with only what they told you',
}

/** Chip labels by the person's language, keyed by step. */
const STEP_CHIP: Record<'en' | 'id', Record<ChatSetupStep | 'skip', string>> = {
  en: {
    'about-you': 'Tell you about me',
    projects: 'Add my projects',
    'mail-calendar': 'Connect mail & calendar',
    hosts: 'Link another computer',
    phone: 'Pair my phone',
    instructions: 'Set chat instructions',
    skip: 'Skip',
  },
  id: {
    'about-you': 'Kenalan dulu',
    projects: 'Tambah proyekku',
    'mail-calendar': 'Hubungkan email & kalender',
    hosts: 'Tautkan komputer lain',
    phone: 'Pasangkan ponselku',
    instructions: 'Atur instruksi chat',
    skip: 'Lewati',
  },
}

/** The rules of setting the main chat up, for its guidance. */
export const CHAT_SETUP_GUIDE = `Setting Ramu up with the person (chat_setup_status reads what is set up and what is missing; chat_update sets this chat's name and instructions): onboard only on your first message or when the person asks, one question at a time, and skip any step already done. Save who the person is and how they like to work with memory_save (kind user) in their own words. Never invent instructions or facts about them. If they skip, stop and do not bring it up again unless they ask.`

/**
 * Whether the main chat writes first on this host: the whole setup on a new install, a short host welcome where the
 * person is already set up on another host, and nothing once it was started, or where the person already talked here.
 */
export type ChatWelcomeKind = 'full' | 'host'

export function chatWelcomeKind(input: {
  welcomed: boolean
  /** The app's own first-run setup still waits. */
  setupPending: boolean
  /** The person already wrote in the main chat. */
  talked: boolean
  facts: Pick<ChatSetupFacts, 'hosts'>
}): ChatWelcomeKind | null {
  if (input.welcomed || input.setupPending || input.talked) return null
  return input.facts.hosts.length ? 'host' : 'full'
}

/** What the main chat's first turn is told. */
export function chatWelcomePrompt(input: {
  kind: ChatWelcomeKind
  facts: ChatSetupFacts
  /** This host's own name, for the host welcome. */
  hostName: string
  language?: string
}): string {
  const { kind, facts, hostName } = input
  const indonesian = input.language === 'id'
  const chips = STEP_CHIP[indonesian ? 'id' : 'en']
  const spoken = indonesian
    ? 'Write in Indonesian and address the person as “kamu”, never “Anda”.'
    : 'Write in English.'
  const missing = missingSteps(facts)
  const header = `Ramu was just set up on this host and this is your first message in its main chat; the person has not written anything yet. ${spoken} Be short and warm: three or four sentences at most, no lists, no headings. This takes one turn: post the message, call ask_user once, then end the turn. Change nothing in this turn.`
  const offered = (kind === 'host' ? missing.filter((step) => step === 'projects' || step === 'instructions') : missing)
    .slice(0, 3)
    .map((step) => chips[step])
  const ask = `Call ask_user with one question and exactly these options as chips, in this order: ${[...offered, chips.skip].map((o) => `“${o}”`).join(', ')}. Use header “${indonesian ? 'Siapkan Ramu' : 'Set up Ramu'}”, multiSelect false. When they pick one, do that one step (${missing.map((step) => STEP_HOW[step]).join('; ')}), then offer the next missing one the same way.`
  const done = [
    facts.aboutYou ? 'who they are (memory)' : '',
    facts.projects.length ? `projects (${facts.projects.slice(0, 5).join(', ')})` : '',
    facts.connectors.length ? `connectors (${facts.connectors.join(', ')})` : '',
    facts.hosts.length ? `other hosts (${facts.hosts.join(', ')})` : '',
    facts.devices.length ? 'a paired device' : '',
  ].filter(Boolean)
  const already = done.length ? `Already set up, so never ask about it: ${done.join('; ')}.` : ''
  if (kind === 'host')
    return `${header}
The person already uses Ramu on another host (${facts.hosts.join(', ')}); this one is “${hostName}”. Say in one sentence that this host is ready and what it adds (its own projects and threads, in the same chat list on every device), then offer only what is missing here. ${already}
${ask}`
  return `${header}
In your message: say in one sentence what this chat is for (asking Ramu for anything; it starts and looks after threads, topics and routines for them), then ask the first missing question. ${already}
${ask}`
}

/** What the main chat's welcome needs of the host. */
export interface ChatWelcomeHost extends Store {
  facts(): ChatSetupFacts
  setupPending(): boolean
  /** Whether the person already wrote in the main chat. */
  talked(taskId: string): boolean
  chat(): Promise<{ taskId: string; sessionId: string | null }>
  send(sessionId: string, text: string, from: Extract<MessageOrigin, { kind: 'ramu' }>): Promise<void>
  hostName(): string
  language(): string | undefined
}

/**
 * Starts the main chat's first message once per host, when the app's own setup is done. A host where the person
 * already talked in the main chat (an existing install, or a restored one) is marked as welcomed without a message.
 */
export async function maybeWelcomeMainChat(host: ChatWelcomeHost): Promise<ChatWelcomeKind | null> {
  if (host.getAppState<number | null>(MAIN_CHAT_WELCOMED, null) || host.setupPending()) return null
  const chat = await host.chat()
  const facts = host.facts()
  const kind = chatWelcomeKind({ welcomed: false, setupPending: false, talked: host.talked(chat.taskId), facts })
  // Claimed before the turn starts, so a second call while it starts makes no second message.
  host.setAppState(MAIN_CHAT_WELCOMED, Date.now())
  if (!kind || !chat.sessionId) return null
  const prompt = chatWelcomePrompt({
    kind,
    facts,
    hostName: host.hostName(),
    ...(host.language() ? { language: host.language()! } : {}),
  })
  try {
    await host.send(chat.sessionId, prompt, {
      kind: 'ramu',
      title: kind === 'host' ? 'Ramu set up this host' : 'Ramu is ready',
    })
    return kind
  } catch {
    return null
  }
}

/** The main chat's setup tools: what is set up and what is missing, and its own name and instructions with Undo. */
export function registerChatSetupTools(
  server: McpServer,
  host: {
    sessionId: string
    taskId: string
    store: Store
    facts: () => ChatSetupFacts
    changes: Pick<TopicChanges, 'record'>
    /** Renames the main chat's task, so the name shows on every device. */
    rename: (name: string) => void
    confirm: (title: string, detail: string, signal?: AbortSignal) => Promise<boolean>
  },
): void {
  const result = async (work: () => Promise<unknown> | unknown) => {
    try {
      return { content: [{ type: 'text' as const, text: JSON.stringify(await work()) }] }
    } catch (e) {
      return { isError: true, content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }] }
    }
  }
  server.registerTool(
    'chat_setup_status',
    {
      description:
        'Read how far Ramu is set up for the person on this host: this chat’s name and instructions, whether memory knows who they are, their projects, connectors (mail and calendar among them), other linked hosts, paired phones and computers, and missing: the steps still to do, in the order to offer them. Read it before onboarding, so you never ask for what is already done. For a topic’s setup use topic_status.',
      inputSchema: {},
    },
    () => result(() => chatSetupStatus(host.facts())),
  )
  server.registerTool(
    'chat_update',
    {
      description:
        'Set this main chat’s own name and instructions from the conversation. Only pass what the person told you or chose: never invent instructions, and read the wording back before you set it. A name, and instructions where there were none, apply at once and show a compact card with Undo; replacing instructions already there first asks the person. For who the person is, use memory_save; for a topic, topic_update.',
      inputSchema: {
        name: z.string().trim().min(1).max(NAME_MAX).optional(),
        instructions: z.string().max(TOPIC_INSTRUCTIONS_MAX).optional(),
      },
    },
    ({ name, instructions }, extra) =>
      result(async () => {
        const before = mainChatValues(host.store)
        const setup = mainChatSetup(host.store)
        const next: MainChatSetup = { ...setup }
        if (name !== undefined && name !== before.title) next.name = name === MAIN_CHAT_TITLE ? undefined : name
        if (instructions !== undefined && instructions.trim() !== (before.instructions ?? '')) {
          if (before.instructions?.trim() && instructions.trim()) {
            const ok = await host.confirm(
              'Replace this chat’s instructions?',
              `The main chat already has instructions. Replace them with:\n${instructions.trim().slice(0, 600)}`,
              extra.signal,
            )
            if (!ok)
              throw new Error('The person declined. Keep the instructions as they are and ask what they want changed.')
          }
          next.instructions = instructions.trim()
        }
        if (JSON.stringify(next) === JSON.stringify(setup))
          throw new Error('That is already how this chat is set. Nothing to change.')
        applyMainChatSetup(host.store, next, host.rename)
        const after = mainChatValues(host.store)
        const card = host.changes.record(
          { sessionId: host.sessionId, taskId: host.taskId },
          { id: MAIN_CHAT_CARD, name: after.title ?? MAIN_CHAT_TITLE },
          before,
          after,
        )
        return { updated: card?.rows.map((row) => row.field) ?? [], cardId: card?.id ?? null, ...after }
      }),
  )
}

/** Saves the main chat's setup and gives its task the name, so every device lists it by that name. */
export function applyMainChatSetup(store: Store, setup: MainChatSetup, rename: (name: string) => void): void {
  const clean: MainChatSetup = {
    ...(setup.name?.trim() && setup.name.trim() !== MAIN_CHAT_TITLE
      ? { name: setup.name.trim().slice(0, NAME_MAX) }
      : {}),
    ...(setup.instructions?.trim() ? { instructions: setup.instructions.trim() } : {}),
  }
  store.setAppState(MAIN_CHAT_SETUP, clean)
  rename(mainChatName(store))
}

/** Names the main chat from its menu, keeping its instructions; an empty name gives it back "Main chat". */
export const setMainChatName = (store: Store, name: string, rename: (name: string) => void): void =>
  applyMainChatSetup(store, { ...mainChatSetup(store), name: name.trim() || undefined }, rename)
