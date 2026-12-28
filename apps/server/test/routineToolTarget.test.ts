import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type Routine } from '@ramu/shared/types'
import {
  createdRoutine,
  routineOf,
  routineToolInput,
  updatedRoutine,
  type ToolPlace,
} from '../src/background/routineToolTarget'

const work = {
  name: 'Weekend ideas',
  prompt: 'Suggest one short walk',
  timezone: 'UTC',
  rule: { kind: 'weekly', time: '18:00', weekdays: [6, 7] },
  settings: { ...DEFAULT_AGENT_SETTINGS, serviceTier: 'standard' },
}
const { prompt: _prompt, ...rest } = work
const reminder = { ...rest, message: 'Water the plants' }
const thread: ToolPlace = {
  taskId: 'thread',
  projectId: 'repo',
  workspaceId: null,
  settings: DEFAULT_AGENT_SETTINGS,
  conversation: false,
  chatApp: false,
}
const project: ToolPlace = { ...thread, taskId: 'project', projectId: NO_PROJECT, conversation: true }
const whatsapp: ToolPlace = { ...project, taskId: 'whatsapp', chatApp: true }

// Through the schema the tool registers, as an agent's call arrives: a default filled in there once hid every omission.
const parse = (value: unknown) => z.object(routineToolInput.shape).parse(value)
const create = (value: unknown, place: ToolPlace) => createdRoutine(routineOf(parse(value)), place)
const update = (value: unknown, old: Partial<Routine>, place: ToolPlace) =>
  updatedRoutine(routineOf(parse(value)), old as Routine, place, (id) => id === 'whatsapp')

describe('a routine an agent makes', () => {
  it('leaves an unnamed repository unnamed', () => {
    expect(parse(work).repositoryId).toBeUndefined()
  })
  it.each([whatsapp, project])('runs in the conversation that asked, also when it said no repository', (place) => {
    for (const value of [work, { ...work, repositoryId: NO_PROJECT }, { ...work, workspaceId: null }])
      expect(create(value, place)).toMatchObject({ targetTaskId: place.taskId, sourceTaskId: place.taskId })
  })
  it('works in its own thread and answers in the chat app for a repository, long or read-only work', () => {
    for (const more of [{ repositoryId: 'repo' }, { inThisThread: false }, { readOnly: true }]) {
      const made = create({ ...work, ...more }, whatsapp)
      expect(made).toMatchObject({ answerTaskId: 'whatsapp', projectId: more.repositoryId ?? NO_PROJECT })
      expect(made.targetTaskId).toBeUndefined()
    }
  })
  it('posts a message in the chat app that asked, and reminds the person elsewhere', () => {
    expect(create(reminder, whatsapp)).toMatchObject({ answerTaskId: 'whatsapp', message: 'Water the plants' })
    expect(create({ ...reminder, inThisThread: true }, whatsapp).targetTaskId).toBeUndefined()
    expect(create(reminder, project).answerTaskId).toBeUndefined()
  })
  it('stays in Ramu when asked to, and goes to another chat when one is named', () => {
    const kept = create({ ...work, replyHere: false }, whatsapp)
    expect([kept.targetTaskId, kept.answerTaskId]).toEqual([undefined, undefined])
    expect(kept).not.toHaveProperty('replyHere')
    const deliver = { channel: 'whatsapp', chatId: '1203@g.us', kind: 'group', name: 'Garden' }
    expect(create({ ...reminder, deliver }, whatsapp).answerTaskId).toBeUndefined()
  })
  it('keeps to its own repository outside a conversation, except a wait', () => {
    expect(create(work, thread)).toMatchObject({ projectId: 'repo' })
    expect(create(work, thread).targetTaskId).toBeUndefined()
    expect(create({ ...work, repositoryId: NO_PROJECT }, thread).projectId).toBe(NO_PROJECT)
    expect(create({ ...work, once: true }, thread).targetTaskId).toBe('thread')
  })
})

describe('a routine an agent changes', () => {
  const old = { projectId: 'repo', workspaceId: 'checkout', sourceTaskId: 'asked', targetTaskId: null }
  it('keeps its repository and checkout when the change names none, wherever it is asked for', () => {
    for (const place of [thread, project, whatsapp]) {
      const next = update(work, old, place)
      expect(next).toMatchObject({ projectId: 'repo', workspaceId: 'checkout', sourceTaskId: 'asked' })
      expect([next.targetTaskId, next.answerTaskId]).toEqual([undefined, undefined])
    }
  })
  it('keeps the thread it runs in, unless the change names another place', () => {
    const into = { ...old, targetTaskId: 'elsewhere' }
    expect(update(work, into, project).targetTaskId).toBe('elsewhere')
    expect(update({ ...work, repositoryId: 'other' }, into, project).targetTaskId).toBeUndefined()
    expect(update({ ...work, inThisThread: false }, into, project).targetTaskId).toBeUndefined()
    expect(update({ ...work, repositoryId: NO_PROJECT }, into, project).targetTaskId).toBe('project')
  })
  it('keeps answering in its conversation as it moves to threads of its own', () => {
    const chat = { projectId: NO_PROJECT, sourceTaskId: 'whatsapp', targetTaskId: 'whatsapp' }
    expect(update({ ...work, inThisThread: false }, chat, thread).answerTaskId).toBe('whatsapp')
    expect(update(reminder, chat, thread).answerTaskId).toBe('whatsapp')
    expect(update({ ...work, replyHere: false }, chat, whatsapp)).not.toHaveProperty('answerTaskId')
    expect(update(work, { ...old, answerTaskId: 'whatsapp' }, thread).answerTaskId).toBe('whatsapp')
  })
  it('does not move an older routine by itself, only when asked', () => {
    const before = { projectId: NO_PROJECT, sourceTaskId: 'whatsapp' }
    for (const value of [work, { ...work, repositoryId: NO_PROJECT }]) {
      const next = update(value, before, whatsapp)
      expect([next.targetTaskId, next.answerTaskId]).toEqual([undefined, undefined])
    }
    expect(update({ ...work, inThisThread: true }, before, whatsapp).targetTaskId).toBe('whatsapp')
    expect(update({ ...work, replyHere: true }, before, whatsapp).answerTaskId).toBe('whatsapp')
  })
})
