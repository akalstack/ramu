import { describe, expect, it } from 'vitest'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { openDb } from '../src/db'
import {
  MAIN_CHAT_SETUP,
  applyMainChatSetup,
  chatWelcomePrompt,
  mainChatSetup,
  mainChatValues,
  maybeWelcomeMainChat,
  missingSteps,
  registerChatSetupTools,
  setMainChatName,
  type ChatSetupFacts,
  type ChatWelcomeHost,
} from '../src/background/chatSetup'
import { MAIN_CHAT_CARD, TopicChanges } from '../src/background/topicChanges'
import { topicGuidance } from '../src/background/ramuTopics'
import { RAMU_CHAT } from '../src/workspace/ramuFolder'

/** App state in memory, as the host keeps it. */
function memoryStore() {
  const state = new Map<string, unknown>()
  return {
    state,
    getAppState: <T>(key: string, fallback: T): T => (state.has(key) ? (state.get(key) as T) : fallback),
    setAppState: (key: string, value: unknown) => void state.set(key, value),
  }
}

const NEW: ChatSetupFacts = {
  name: 'Main chat',
  instructions: '',
  aboutYou: 0,
  projects: [],
  hosts: [],
  devices: [],
  connectors: [],
}

function welcomeHost(facts: ChatSetupFacts, options: { pending?: boolean; talked?: boolean } = {}) {
  const store = memoryStore()
  const sent: { text: string; title: string }[] = []
  const host: ChatWelcomeHost = {
    ...store,
    facts: () => facts,
    setupPending: () => !!options.pending,
    talked: () => !!options.talked,
    chat: async () => ({ taskId: 'main', sessionId: 's-1' }),
    send: async (_sessionId, text, from) => void sent.push({ text, title: from.title }),
    hostName: () => 'Studio',
    language: () => undefined,
  }
  return { host, sent, store }
}

describe('main chat first message', () => {
  it('starts once on a new host, and never again', async () => {
    const { host, sent } = welcomeHost(NEW)
    expect(await maybeWelcomeMainChat(host)).toBe('full')
    expect(await maybeWelcomeMainChat(host)).toBeNull()
    expect(sent).toHaveLength(1)
    expect(sent[0]!.title).toBe('Ramu is ready')
    expect(sent[0]!.text).toContain('“Tell you about me”, “Add my projects”, “Connect mail & calendar”, “Skip”')
  })

  it('waits while the app’s own setup is still open, then starts', async () => {
    const pending = welcomeHost(NEW, { pending: true })
    expect(await maybeWelcomeMainChat(pending.host)).toBeNull()
    expect(pending.sent).toEqual([])
    const done = { ...pending.host, setupPending: () => false }
    expect(await maybeWelcomeMainChat(done)).toBe('full')
  })

  it('says nothing where the person already talked, and is marked so it never comes later', async () => {
    const { host, sent } = welcomeHost(NEW, { talked: true })
    expect(await maybeWelcomeMainChat(host)).toBeNull()
    const quiet = { ...host, talked: () => false }
    expect(await maybeWelcomeMainChat(quiet)).toBeNull()
    expect(sent).toEqual([])
  })

  it('gives a host linked beside others a short host welcome', async () => {
    const { host, sent } = welcomeHost({ ...NEW, aboutYou: 2, hosts: ['Laptop'], devices: ['Phone'] })
    expect(await maybeWelcomeMainChat(host)).toBe('host')
    expect(sent[0]!.title).toBe('Ramu set up this host')
    expect(sent[0]!.text).toContain('“Studio”')
    expect(sent[0]!.text).toContain('Laptop')
    // Only what a new host adds: its projects and this chat's instructions.
    expect(sent[0]!.text).toContain('“Add my projects”, “Set chat instructions”, “Skip”')
    expect(sent[0]!.text).not.toContain('Pair my phone')
  })

  it('skips the steps already done', () => {
    const facts = {
      ...NEW,
      aboutYou: 1,
      projects: ['Shop'],
      connectors: ['Google Workspace'],
      devices: ['iPhone'],
    }
    expect(missingSteps(facts)).toEqual(['hosts', 'instructions'])
    const prompt = chatWelcomePrompt({ kind: 'full', facts, hostName: 'Studio', language: 'id' })
    expect(prompt).toContain('“Tautkan komputer lain”, “Atur instruksi chat”, “Lewati”')
    expect(prompt).toContain('never ask about it')
    expect(prompt).toContain('“kamu”')
    expect(prompt).not.toContain('Kenalan dulu')
  })
})

describe('chat_setup_status and chat_update', () => {
  function tools(answer = true) {
    const store = memoryStore()
    const shown: string[] = []
    const renamed: string[] = []
    const asked: string[] = []
    const changes = new TopicChanges(
      store,
      {
        values: () => mainChatValues(store),
        restore: async (_id, values) =>
          applyMainChatSetup(
            store,
            {
              ...mainChatSetup(store),
              ...(values.title !== undefined ? { name: values.title } : {}),
              ...(values.instructions !== undefined ? { instructions: values.instructions } : {}),
            },
            (name) => void renamed.push(name),
          ),
      },
      (_sessionId, cardId) => void shown.push(cardId),
      () => {},
    )
    type Handler = (
      input: Record<string, unknown>,
      extra: { signal: AbortSignal },
    ) => Promise<{ isError?: boolean; content: { text: string }[] }>
    const handlers = new Map<string, Handler>()
    const server = { registerTool: (name: string, _: unknown, handler: Handler) => handlers.set(name, handler) }
    registerChatSetupTools(server as unknown as McpServer, {
      sessionId: 's-1',
      taskId: 'main',
      store,
      facts: () => ({ ...NEW, ...mainChatValues(store), name: mainChatValues(store).title! }) as ChatSetupFacts,
      changes,
      rename: (name) => void renamed.push(name),
      confirm: async (title) => {
        asked.push(title)
        return answer
      },
    })
    const call = (name: string, input: Record<string, unknown>) =>
      handlers.get(name)!(input, { signal: new AbortController().signal })
    return { store, shown, renamed, asked, changes, call }
  }

  it('reads what is missing', async () => {
    const env = tools()
    const status = JSON.parse((await env.call('chat_setup_status', {})).content[0]!.text)
    expect(status.missing).toEqual(['about-you', 'projects', 'mail-calendar', 'hosts', 'phone', 'instructions'])
    expect(status.renamed).toBe(false)
  })

  it('names the chat and sets its instructions with a card, and Undo puts them back', async () => {
    const env = tools()
    const set = await env.call('chat_update', { name: 'Ramu HQ', instructions: 'Answer in short bullets.' })
    expect(set.isError).toBeFalsy()
    expect(env.asked).toEqual([])
    expect(env.store.state.get(MAIN_CHAT_SETUP)).toEqual({ name: 'Ramu HQ', instructions: 'Answer in short bullets.' })
    expect(env.renamed).toEqual(['Ramu HQ'])
    const card = env.changes.get(env.shown[0]!)!
    expect(card.topicId).toBe(MAIN_CHAT_CARD)
    expect(card.rows.map((row) => row.field)).toEqual(['title', 'instructions'])

    await env.changes.undo(card.id)
    expect(env.store.state.get(MAIN_CHAT_SETUP)).toEqual({})
    expect(env.renamed.at(-1)).toBe('Main chat')
  })

  it('asks before replacing instructions, and keeps them when declined', async () => {
    const env = tools(false)
    applyMainChatSetup(env.store, { instructions: 'Be brief.' }, () => {})
    const replace = await env.call('chat_update', { instructions: 'Be thorough.' })
    expect(replace.isError).toBe(true)
    expect(env.asked).toEqual(['Replace this chat’s instructions?'])
    expect(mainChatSetup(env.store).instructions).toBe('Be brief.')
    expect(env.shown).toEqual([])
  })

  it('takes a name from the menu, keeps its instructions, and an empty name resets it', () => {
    const env = tools()
    applyMainChatSetup(env.store, { instructions: 'Be brief.' }, () => {})
    setMainChatName(env.store, ' Ops desk ', (name) => void env.renamed.push(name))
    expect(mainChatSetup(env.store)).toEqual({ name: 'Ops desk', instructions: 'Be brief.' })
    setMainChatName(env.store, '', (name) => void env.renamed.push(name))
    expect(mainChatSetup(env.store)).toEqual({ instructions: 'Be brief.' })
    expect(env.renamed).toEqual(['Ops desk', 'Main chat'])
  })

  it('refuses an update that changes nothing', async () => {
    const env = tools()
    expect((await env.call('chat_update', { name: 'Main chat' })).isError).toBe(true)
  })
})

describe('main chat guidance', () => {
  it('carries its setup rules and its instructions, for the main chat only', () => {
    const db = openDb(':memory:')
    db.prepare('INSERT INTO app_state (key, value) VALUES (?, ?), (?, ?)').run(
      RAMU_CHAT,
      JSON.stringify('main'),
      MAIN_CHAT_SETUP,
      JSON.stringify({ instructions: 'Answer in short bullets.' }),
    )
    expect(topicGuidance(db, 'main')).toContain('chat_setup_status')
    expect(topicGuidance(db, 'main')).toContain('Answer in short bullets.')
    expect(topicGuidance(db, 'other')).toBeNull()
    db.close()
  })
})
