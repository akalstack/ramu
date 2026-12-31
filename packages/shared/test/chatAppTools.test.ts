import { describe, expect, it } from 'vitest'
import {
  CHAT_APPS_PLACE,
  chatAppName,
  chatAppTools,
  onlyHere,
  placeOfScope,
  scopeForPlace,
  serverReach,
  skillReach,
  withChatApp,
} from '../src/chatAppTools'
import { scopeReaches, type McpScope } from '../src/mcp'

const WHATSAPP = 'whatsapp-1'
const TELEGRAM = 'telegram-1'
const owner = (id: string) => ({ projectId: null, chatApp: { id, owner: true } })
const other = (id: string) => ({ projectId: null, chatApp: { id, owner: false } })
const homeAssistant: McpScope = { hostWide: false, projectIds: [], channels: [{ id: WHATSAPP, others: false }] }

describe('scopeReaches', () => {
  it('keeps a chat-app-only server out of coding threads and other chat apps', () => {
    expect(scopeReaches(homeAssistant, owner(WHATSAPP))).toBe(true)
    expect(scopeReaches(homeAssistant, { projectId: 'p1' })).toBe(false)
    expect(scopeReaches(homeAssistant, { projectId: null })).toBe(false)
    expect(scopeReaches(homeAssistant, owner(TELEGRAM))).toBe(false)
  })

  it('reaches every thread and chat app owner when host-wide, and a project only when listed', () => {
    const everywhere: McpScope = { hostWide: true, projectIds: [] }
    expect(scopeReaches(everywhere, { projectId: 'p1' })).toBe(true)
    expect(scopeReaches(everywhere, owner(TELEGRAM))).toBe(true)
    const project: McpScope = { hostWide: false, projectIds: ['p1'] }
    expect(scopeReaches(project, { projectId: 'p1' })).toBe(true)
    expect(scopeReaches(project, { projectId: 'p2' })).toBe(false)
    expect(scopeReaches(project, owner(WHATSAPP))).toBe(false)
  })

  it('never reaches someone other than the owner, whose servers are chosen for them', () => {
    expect(scopeReaches(homeAssistant, other(WHATSAPP))).toBe(false)
    expect(scopeReaches({ hostWide: true, projectIds: [] }, other(WHATSAPP))).toBe(false)
    expect(scopeReaches({ ...homeAssistant, channels: [{ id: WHATSAPP, others: true }] }, other(WHATSAPP))).toBe(false)
  })
})

describe('chat app scope changes', () => {
  it('adds and removes a chat app', () => {
    const both = withChatApp(homeAssistant, TELEGRAM, true)
    expect(both.channels!.map((use) => use.id)).toEqual([WHATSAPP, TELEGRAM])
    expect(withChatApp(both, TELEGRAM, false)).toEqual(homeAssistant)
    expect(withChatApp(homeAssistant, WHATSAPP, false)).toEqual({ hostWide: false, projectIds: [] })
  })

  it('reads and writes the Where choice', () => {
    expect(placeOfScope({ hostWide: true, projectIds: [] })).toEqual({ place: '', channels: [] })
    expect(placeOfScope({ hostWide: false, projectIds: ['p1'], channels: [{ id: WHATSAPP, others: false }] })).toEqual({
      place: 'p1',
      channels: [WHATSAPP],
    })
    expect(placeOfScope(homeAssistant)).toEqual({ place: CHAT_APPS_PLACE, channels: [WHATSAPP] })
    expect(scopeForPlace(homeAssistant, CHAT_APPS_PLACE, [WHATSAPP, TELEGRAM]).channels!.map((use) => use.id)).toEqual([
      WHATSAPP,
      TELEGRAM,
    ])
    expect(scopeForPlace(homeAssistant, '', [])).toEqual({ hostWide: true, projectIds: [] })
    expect(scopeForPlace(homeAssistant, 'p1', [])).toEqual({
      hostWide: false,
      projectIds: ['p1'],
      channels: homeAssistant.channels,
    })
    expect(onlyHere({ hostWide: true, projectIds: ['p1'] }, WHATSAPP)).toEqual(homeAssistant)
  })

  it('names a chat app by its account only when another of the same app is linked', () => {
    const whatsapp = { id: WHATSAPP, kind: 'whatsapp' as const, account: '+62 811' }
    expect(chatAppName(whatsapp, [whatsapp])).toBe('WhatsApp')
    expect(chatAppName(whatsapp, [whatsapp, { id: 'w2', kind: 'whatsapp' }])).toBe('WhatsApp · +62 811')
  })
})

describe('serverReach', () => {
  it('says why a server reaches a chat app’s owner', () => {
    expect(serverReach({ hostWide: true, projectIds: [] }, WHATSAPP)).toBe('everywhere')
    expect(serverReach(homeAssistant, WHATSAPP)).toBe('only-here')
    expect(serverReach({ ...homeAssistant, projectIds: ['p1'] }, WHATSAPP)).toBe('here-and-elsewhere')
    expect(serverReach(withChatApp(homeAssistant, TELEGRAM, true), WHATSAPP)).toBe('here-and-elsewhere')
    expect(serverReach(homeAssistant, TELEGRAM)).toBeNull()
  })
})

describe('skillReach', () => {
  it('stays everywhere by default, and reaches only the chosen chat apps once kept to them', () => {
    expect(skillReach({ projectId: null }, WHATSAPP)).toBe('everywhere')
    expect(skillReach({ projectId: 'p1' }, WHATSAPP)).toBeNull()
    expect(skillReach({ projectId: null, channels: [WHATSAPP] }, WHATSAPP)).toBe('only-here')
    expect(skillReach({ projectId: null, channels: [WHATSAPP, TELEGRAM] }, WHATSAPP)).toBe('here-and-elsewhere')
    expect(skillReach({ projectId: null, channels: [TELEGRAM] }, WHATSAPP)).toBeNull()
  })
})

describe('chatAppTools', () => {
  const server = (id: string, scope: McpScope, enabled = true, extra: object = {}) => ({
    connection: { id, name: id, enabled, scope },
    ...extra,
  })
  const skill = (id: string, extra: object = {}) => ({
    id,
    name: id,
    status: 'active' as const,
    projectId: null,
    ...extra,
  })

  it('lists what reaches the chat app and why, kept-here ones first, and what could be added', () => {
    const state = chatAppTools(
      WHATSAPP,
      [
        server('search', { hostWide: true, projectIds: [] }),
        server('home-assistant', homeAssistant),
        server('github', { hostWide: false, projectIds: ['p1'], channels: [{ id: WHATSAPP, others: false }] }),
        server('linear', { hostWide: false, projectIds: ['p1'] }),
        server('off-everywhere', { hostWide: true, projectIds: [] }, false),
        server('gmail', { hostWide: false, projectIds: ['p1'] }, true, { connector: { id: 'google', name: 'Google' } }),
      ],
      [
        skill('review'),
        skill('scenes', { channels: [WHATSAPP] }),
        skill('paused', { channels: [WHATSAPP], status: 'disabled' }),
        skill('telegram-only', { channels: [TELEGRAM] }),
        skill('project-only', { projectId: 'p1' }),
        skill('old', { status: 'archived' }),
      ],
    )
    expect(state.tools.map((tool) => [tool.name, tool.reach, tool.on])).toEqual([
      ['github', 'here-and-elsewhere', true],
      ['home-assistant', 'only-here', true],
      ['paused', 'only-here', false],
      ['scenes', 'only-here', true],
      ['search', 'everywhere', true],
    ])
    expect(state.everywhereSkills.map((tool) => tool.name)).toEqual(['review'])
    expect(state.addable).toEqual([
      { kind: 'server', id: 'linear', name: 'linear' },
      { kind: 'skill', id: 'telegram-only', name: 'telegram-only' },
    ])
  })
})
