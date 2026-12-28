import { expect, it, vi } from 'vitest'
import { sendAttachment } from '../src/composer/sendAttachment'

const MB = 1024 * 1024
const host = () => {
  const parts: string[] = []
  const calls: string[] = []
  const invoke = vi.fn(async (method: string, ...args: unknown[]) => {
    calls.push(method)
    if (method === 'attachments.part') parts[args[1] as number] = args[2] as string
    return method === 'attachments.begin' ? 'token' : { id: 'a' }
  })
  return { parts, calls, invoke: invoke as never }
}

it.each([5, 13, 20, 30, 60])('sends a video of %i MB whole, each call within what a host takes', async (size) => {
  const bytes = Buffer.alloc(size * MB, 'video')
  const { parts, calls, invoke } = host()
  await sendAttachment(invoke, { name: 'clip.mp4', size: bytes.length } as File, bytes.toString('base64'))
  if (size === 5) return expect(calls).toEqual(['attachments.add'])
  expect([calls[0], calls.at(-1)]).toEqual(['attachments.begin', 'attachments.finish'])
  expect(Math.max(...parts.map((part) => part.length))).toBeLessThanOrEqual(6_000_000)
  expect(Buffer.concat(parts.map((part) => Buffer.from(part, 'base64'))).equals(bytes)).toBe(true)
})
