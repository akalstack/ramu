import { describe, expect, it } from 'vitest'
import {
  destinationChoices,
  destinationFlag,
  destinationLost,
  ownThreadText,
  routineDestination,
  withDestination,
} from '../src/routineDestination'
import { askedConversation, placeText, rowPlaceText } from '../src/routinePlace'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type RoutineInput, type Task } from '../src/types'

const task = (id: string, extra: Partial<Task> = {}): Task =>
  ({
    id,
    title: id,
    projectId: 'p',
    workspaceId: null,
    status: 'idle',
    doneAt: null,
    lastActiveAt: 1,
    ...extra,
  }) as Task
const chat = (id: string, extra: Partial<Task> = {}) =>
  task(id, { projectId: NO_PROJECT, channel: { id: 'ramu-chat', name: 'Ramu', inApp: true }, ...extra })

describe('destinationChoices', () => {
  it('lists chats and threads apart, latest first, done last and archived or unwritten ones not at all', () => {
    const { chats, threads } = destinationChoices([
      task('old'),
      task('finished', { lastActiveAt: 9, doneAt: 9 }),
      task('new', { lastActiveAt: 5 }),
      task('archived', { status: 'archived' }),
      task('queued', { providers: [] }),
      chat('chat'),
      chat('untouched', { providers: [] }),
    ])
    expect(chats.map((t) => t.id)).toEqual(['chat'])
    expect(threads.map((t) => t.id)).toEqual(['new', 'old', 'finished'])
  })
})

describe('routineDestination', () => {
  it('reads the listed thread over what the host said, and the host when the thread is not listed', () => {
    const routine = { targetTaskId: 'x', destination: { kind: 'chat', title: 'Was', state: 'deleted' } as const }
    expect(routineDestination(routine, chat('x', { title: 'Now' }))).toEqual({
      kind: 'chat',
      title: 'Now',
      state: 'open',
    })
    const gone = routineDestination(routine, undefined)
    expect(destinationLost(gone)).toBe(true)
    expect(destinationFlag(gone)).toBe('Project or thread deleted')
    expect(routineDestination({ targetTaskId: null }, undefined)).toBeNull()
  })
})

describe('withDestination', () => {
  it("takes the thread's project and drops what only a new thread or a chat post would use", () => {
    const input: RoutineInput = {
      name: 'Daily',
      prompt: 'Check',
      projectId: 'other',
      timezone: 'UTC',
      rule: { kind: 'daily', time: '09:00' },
      missedPolicy: 'latest',
      settings: DEFAULT_AGENT_SETTINGS,
      readOnly: true,
      deliver: { channel: 'slack', chatId: 'C1', kind: 'group', name: 'x' },
    }
    const next = withDestination(input, chat('c'))
    expect(next).toMatchObject({ targetTaskId: 'c', projectId: NO_PROJECT, workspaceId: null })
    expect(next).not.toHaveProperty('readOnly')
    expect(next).not.toHaveProperty('deliver')
  })
})

describe('where a routine answers in a chat app', () => {
  const say = (text: string, values: Record<string, string> = {}) =>
    text.replace(/\{(\d)\}/g, (_, key: string) => values[key] ?? '')
  const app = { kind: 'chat' as const, title: 'WhatsApp', state: 'open' as const, app: 'whatsapp' as const }
  const own = { prompt: 'Walks', projectId: NO_PROJECT, answers: app }
  it('names the app where it runs or where its result goes', () => {
    expect(placeText({ prompt: 'Walks', destination: app }, say)).toBe('Runs in WhatsApp')
    expect(placeText(own, say)).toBe('Own thread, result sent to WhatsApp')
    expect(ownThreadText(own, null, say)).toBe('Own thread, result sent to WhatsApp')
    expect(ownThreadText({ ...own, projectId: 'p' }, 'site', say)).toBe('Own thread in site, result sent to WhatsApp')
    expect(rowPlaceText({ answers: app }, say)).toBe('Sent to WhatsApp')
    expect(placeText({ prompt: '', answers: app }, say)).toBe('Sent to WhatsApp')
  })
  it('claims no app once it was unlinked', () => {
    const { app: _app, ...gone } = app
    expect(placeText({ prompt: 'Walks', answers: gone }, say)).toBeNull()
    expect(askedConversation({ answerTaskId: 't', answers: gone })).toBeNull()
  })
})
