// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'

let beside: typeof import('../src/workspace/besideThreads')
beforeEach(async () => {
  vi.resetModules()
  localStorage.clear()
  beside = await import('../src/workspace/besideThreads')
})

it('remembers the thread beside each chat and host, until the person goes back to the list', () => {
  beside.setBesideThread('mac', 'plan', { host: 'mini', taskId: 'far' })
  beside.setBesideThread('mini', 'plan', { host: 'mini', taskId: 'near' })
  expect(beside.besideThread('mac', 'plan')).toEqual({ host: 'mini', taskId: 'far' })
  beside.setBesideThread('mac', 'plan', null)
  expect(beside.besideThread('mac', 'plan')).toBeNull()
  expect(beside.besideThread('mini', 'plan')?.taskId).toBe('near')
})

it('keeps the 200 chats opened last, so what the device holds stays small', () => {
  for (let chat = 0; chat < 205; chat++) beside.setBesideThread('mac', `c${chat}`, { host: 'mac', taskId: 't' })
  expect(beside.besideThread('mac', 'c0')).toBeNull()
  expect(beside.besideThread('mac', 'c4')).toBeNull()
  expect(beside.besideThread('mac', 'c5')).not.toBeNull()
  expect(beside.besideThread('mac', 'c204')).not.toBeNull()
})

it('gives the keyboard once to a thread the person just opened, never to one restored with its chat', () => {
  const thread = { host: 'mac', taskId: 'fix' }
  expect(beside.takeOpenedBeside(thread)).toBe(false)
  beside.markOpenedBeside(thread)
  expect(beside.takeOpenedBeside({ host: 'mini', taskId: 'fix' })).toBe(false)
  expect(beside.takeOpenedBeside(thread)).toBe(true)
  expect(beside.takeOpenedBeside(thread)).toBe(false)
})

it('closes the thread beside a chat before a panel over the conversation, one for each Esc', () => {
  const closed: string[] = []
  const cover = (name: string, isBeside: boolean) => {
    let open = true
    return beside.onEscapeCover(() => {
      if (!open) return false
      open = false
      closed.push(name)
      return true
    }, isBeside)
  }
  cover('panel', false)
  cover('thread', true)
  expect([beside.closeEscapeCover(), beside.closeEscapeCover(), beside.closeEscapeCover()]).toEqual([true, true, false])
  expect(closed).toEqual(['thread', 'panel'])
})
