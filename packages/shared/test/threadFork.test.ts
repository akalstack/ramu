import { describe, expect, it } from 'vitest'
import {
  FORK_BRIEF_LIMIT,
  forkHasOwnCheckout,
  forkRequest,
  forkTranscript,
  forkedFrom,
  mergeBackMessage,
} from '../src/chat/threadFork'
import { parseThreadReference } from '../src/chat/chatReferences'
import { splitHiddenContext, visibleMessage } from '../src/chat/visibleMessage'
import { threadOriginLabel } from '../src/workspace/threadOrigin'
import type { AgentEvent } from '../src/types'

const user = (text: string): AgentEvent => ({ kind: 'user', text })
const reply = (text: string): AgentEvent => ({ kind: 'text', text })

describe('forkTranscript', () => {
  it('carries the person’s words and the replies up to the chosen one, without tools, helpers or hidden context', () => {
    const events: AgentEvent[] = [
      user('Add a dueDate to the API\n\n<ramu-context>\nopen file: api.ts\n</ramu-context>'),
      { kind: 'tool-use', toolUseId: 't1', name: 'Bash', summary: 'cat secrets.env' },
      { kind: 'tool-result', toolUseId: 't1', isError: false, summary: 'TOKEN=abc' },
      { kind: 'text', text: 'Helper notes', agentId: 'helper' },
      reply('Added it as an ISO string.'),
      user('Use a Date instead'),
      reply('Switched to Date.'),
    ]
    const brief = forkTranscript(events, 5)
    expect(brief).toBe('USER: Add a dueDate to the API\n\nASSISTANT: Added it as an ISO string.')
    expect(brief).not.toContain('TOKEN')
    expect(brief).not.toContain('Helper notes')
    expect(brief).not.toContain('Switched to Date')
  })

  it('keeps the first request and the reply, and says how many messages in between did not fit', () => {
    const events: AgentEvent[] = [user('The goal')]
    for (let index = 0; index < 60; index++) events.push(user(`step ${index} ${'x'.repeat(1000)}`), reply('ok'))
    events.push(reply('The reply to fork from'))
    const brief = forkTranscript(events, events.length)
    expect(brief.length).toBeLessThanOrEqual(FORK_BRIEF_LIMIT + 64)
    expect(brief.startsWith('USER: The goal')).toBe(true)
    expect(brief.endsWith('ASSISTANT: The reply to fork from')).toBe(true)
    expect(brief).toMatch(/\[\d+ earlier messages left out\]/)
    // What is kept between them is the newest part of the conversation.
    expect(brief).toContain('step 59')
    expect(brief).not.toContain('step 0 ')
  })

  it('leaves out messages other threads sent', () => {
    const events: AgentEvent[] = [
      user('Mine'),
      { kind: 'user', text: 'From elsewhere', from: { kind: 'thread-message', title: 'Other' } },
      reply('Done'),
    ]
    expect(forkTranscript(events, 3)).toBe('USER: Mine\n\nASSISTANT: Done')
  })
})

describe('forkRequest', () => {
  it('hides the brief from the person and names the thread it came from', () => {
    const text = forkRequest('Due dates', 'USER: hi')
    expect(visibleMessage(text)).toContain('fork of the thread "Due dates"')
    expect(splitHiddenContext(text).hidden).toContain('<forked-conversation>\nUSER: hi\n</forked-conversation>')
  })

  it('sends no brief when the provider forked its own session', () => {
    const text = forkRequest('Due dates', null)
    expect(text).not.toContain('<ramu-context>')
    expect(text).toBe(visibleMessage(text))
  })
})

describe('mergeBackMessage', () => {
  const fork = { taskId: 'fork-1', title: 'Fork: Due [dates]', sessionId: 'session-9' }

  it('links the fork’s reply and carries it for the agent and the card', () => {
    const { text, detail } = mergeBackMessage({
      fork,
      reply: { text: 'Dates work better as Date.', seq: 12 },
      changes: { kind: 'shared' },
    })
    const link = /\[Fork: Due dates\]\((ramu-thread:[^)]+)\)/.exec(text)?.[1]
    expect(link && parseThreadReference(link)).toEqual({ taskId: 'fork-1', sessionId: 'session-9', seq: 12 })
    expect(text).toContain('<fork-reply>\nDates work better as Date.\n</fork-reply>')
    expect(text).toContain('already here')
    expect(detail).toBe('Dates work better as Date.')
  })

  it('names the fork’s branch, and whether it is being delivered', () => {
    const waiting = mergeBackMessage({
      fork,
      reply: { text: 'Done', seq: 3 },
      changes: { kind: 'branch', branch: 'fork-dates', delivering: false },
    }).text
    expect(waiting).toContain('`fork-dates`')
    expect(waiting).toContain('thread_deliver')
    const delivering = mergeBackMessage({
      fork,
      reply: { text: 'Done', seq: 3 },
      changes: { kind: 'branch', branch: 'fork-dates', delivering: true },
    }).text
    expect(delivering).toContain('Ramu is delivering them')
  })

  it('shortens a long reply without a model call', () => {
    const long = 'word '.repeat(10_000)
    const { text, detail } = mergeBackMessage({ fork, reply: { text: long, seq: 2 }, changes: { kind: 'shared' } })
    expect(text).toContain('[The rest of the reply is left out; read it in the fork.]')
    expect(text.length).toBeLessThan(14_000)
    expect(detail.length).toBeLessThanOrEqual(4_000)
  })
})

describe('fork origin', () => {
  it('tells a fork from a thread an agent started, in the words lists use', () => {
    const t = (text: string, values: Record<string, string> = {}) => text.replace('{0}', values['0'] ?? '')
    const fork = { groupId: 'fork:abc', taskId: 'source', title: 'Due dates' }
    expect(forkedFrom(fork)).toBe(true)
    expect(threadOriginLabel(fork, t)).toBe('Forked from Due dates')
    expect(forkedFrom({ groupId: 'group-1' })).toBe(false)
    expect(threadOriginLabel({ groupId: 'group-1', taskId: 'source', title: 'Due dates' }, t)).toBe(
      'Started by the agent in Due dates',
    )
  })

  it('knows when a fork has a worktree of its own', () => {
    expect(forkHasOwnCheckout({ mode: 'worktree', workspaceId: 'w1' }, { mode: 'worktree', workspaceId: 'w1' })).toBe(
      false,
    )
    expect(forkHasOwnCheckout({ mode: 'current', workspaceId: null }, { mode: 'current', workspaceId: null })).toBe(
      false,
    )
    expect(forkHasOwnCheckout({ mode: 'worktree', workspaceId: 'w2' }, { mode: 'current', workspaceId: null })).toBe(
      true,
    )
  })
})
