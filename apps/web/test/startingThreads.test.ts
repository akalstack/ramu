import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentEvent, type QueuedMessage } from '@ramu/shared/types'
import { openingLanded } from '../src/views/agent/lib/derive'
import {
  sendingThreads,
  startingThreads,
  startPageInFront,
  type SendingThread,
  type StartingThread,
} from '../src/workspace/startingThreads'

const thread = (status: string): StartingThread => ({
  text: 'Fix the login page',
  attachments: [],
  sentAt: 1_000,
  status,
  settings: DEFAULT_AGENT_SETTINGS,
})

it('keeps drawing the first message until the host has it as a message or in its queue', () => {
  const user = { kind: 'user', text: 'Fix the login page', at: 2_000 } as AgentEvent
  const helper = { kind: 'user', text: 'Report', agentId: 'a1', at: 2_000 } as AgentEvent
  const queued = { id: 'q1', text: 'Fix the login page', mode: 'queue' } as QueuedMessage
  expect(openingLanded([], [])).toBe(false)
  // A helper's message is not the person's first message.
  expect(openingLanded([helper], [])).toBe(false)
  expect(openingLanded([user], [])).toBe(true)
  expect(openingLanded([], [queued])).toBe(true)
})

it('moves a starting thread on to what it is doing now, keeping its message and when it was sent', () => {
  startingThreads.set('t1', thread('Starting the agent…'))
  startingThreads.status('t1', 'Creating worktrees…')
  expect(startingThreads.get('t1')).toEqual(thread('Creating worktrees…'))
  startingThreads.delete('t1')
})

it('does not bring back a thread that already opened or failed when a late status arrives', () => {
  startingThreads.set('t2', thread('Starting the agent…'))
  startingThreads.delete('t2')
  startingThreads.status('t2', 'Starting the agent…')
  expect(startingThreads.get('t2')).toBeUndefined()
})

const send = (id: string, part: Partial<SendingThread> = {}): SendingThread => ({
  ...thread('Starting the agent…'),
  id,
  hostId: 'mac',
  kind: 'thread',
  page: 'p1',
  title: `Send ${id}`,
  ...part,
})
const front = (page: string | null, hostId = 'mac') =>
  sendingThreads.setInFront(page === null ? null : { hostId, page })

it('counts the page the window opens on as a start page, and none behind another page', () => {
  const page = (part: Partial<Parameters<typeof startPageInFront>[0]>) =>
    startPageInFront({ shown: true, chatStarting: false, start: null, launcher: null, ...part })
  expect(page({ chatStarting: true, start: 'none' })).toBe('new-chat')
  expect(page({ start: 'p1' })).toBe('p1')
  expect(page({ launcher: 'p2' })).toBe('p2')
  // An open thread is no start page.
  expect(page({})).toBeNull()
  expect(page({ shown: false, chatStarting: true, start: 'p1' })).toBeNull()
})

describe('sends in progress', () => {
  beforeEach(() => {
    for (const { id } of sendingThreads.all()) sendingThreads.delete(id)
    sendingThreads.open('mac')
    front('p1')
  })

  it('opens what it started only while the page it was sent from is in front', () => {
    sendingThreads.add(send('a'))
    expect(sendingThreads.shown('mac', 'p1')?.id).toBe('a')
    expect(sendingThreads.shown('mac', 'p2')).toBeUndefined()
    expect(sendingThreads.onScreen('a')).toBe(true)
    // Another thread or page.
    front(null)
    expect(sendingThreads.onScreen('a')).toBe(false)
    // The same project on another host.
    front('p1', 'linux')
    expect(sendingThreads.onScreen('a')).toBe(false)
    // Back on it.
    front('p1')
    expect(sendingThreads.onScreen('a')).toBe(true)
  })

  it('makes room for an empty box when New thread is opened again, and holds several at once', () => {
    const leave = vi.fn()
    const page = sendingThreads.page('mac')
    sendingThreads.add(send('a', { leave }))
    sendingThreads.open('mac')
    expect(leave).toHaveBeenCalledOnce()
    expect(sendingThreads.page('mac')).toBe(page + 1)
    expect(sendingThreads.shown('mac', 'p1')).toBeUndefined()
    expect(sendingThreads.onScreen('a')).toBe(false)
    sendingThreads.add(send('b'))
    expect(sendingThreads.all().map((entry) => entry.id)).toEqual(['a', 'b'])
    // The row of the first brings it back.
    sendingThreads.comeBack('a')
    sendingThreads.open('mac')
    expect(sendingThreads.shown('mac', 'p1')?.id).toBe('a')
    expect(sendingThreads.onScreen('b')).toBe(false)
  })

  it('leaves a page the person writes in alone when an earlier start ends', () => {
    const leave = vi.fn()
    sendingThreads.add(send('a', { leave }))
    sendingThreads.add(send('b', { leave }))
    sendingThreads.open('mac')
    leave.mockClear()
    const page = sendingThreads.page('mac')
    sendingThreads.finish('a', 't1')
    sendingThreads.giveBack('b', 'No space left')
    // Not opened anew, and its saved draft not emptied: that would lose what is being typed.
    expect(sendingThreads.page('mac')).toBe(page)
    expect(leave).not.toHaveBeenCalled()
    expect(sendingThreads.get('b')?.returned).toEqual({ reason: 'No space left' })
  })

  it('gives a failed message back to its page when that is in front, else to its row', () => {
    sendingThreads.add(send('a'))
    sendingThreads.giveBack('a', 'No space left')
    expect(sendingThreads.shown('mac', 'p1')?.returned?.reason).toBe('No space left')
    sendingThreads.delete('a')
    sendingThreads.add(send('b'))
    front(null)
    sendingThreads.giveBack('b', 'No space left')
    expect(sendingThreads.shown('mac', 'p1')).toBeUndefined()
    sendingThreads.comeBack('b')
    sendingThreads.open('mac')
    expect(sendingThreads.shown('mac', 'p1')?.returned?.reason).toBe('No space left')
  })
})

it('lists sends in progress with how each is going, the one on screen as the selected row', async () => {
  vi.doMock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select() {} }) }))
  vi.doMock('../src/ipc', () => ({ invokeOn: vi.fn(), ramu: {} }))
  vi.doMock('../src/workspace/computers', () => ({
    useComputers: () => ({ computers: [{ id: 'mac', name: 'Studio' }] }),
  }))
  vi.doMock('../src/i18n', () => ({ t: (text: string) => text, useLanguage: () => 'en' }))
  const { SendingRows } = await import('../src/composer/WaitingThreads')
  front('p1')
  const waiting = send('a', { status: 'Choosing a repository…' })
  sendingThreads.add(waiting)
  const failed = send('b', { returned: { reason: 'No space left' } })
  const html = renderToStaticMarkup(createElement(SendingRows, { sends: [waiting, failed], namesHost: true }))
  expect(html).toContain('Send a')
  expect(html).toContain('Studio · Choosing a repository…')
  expect(html).toContain('Studio · No space left')
  expect(html.match(/aria-current="true"/g)).toHaveLength(1)
  sendingThreads.delete('a')
})
