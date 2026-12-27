import { describe, expect, it, vi } from 'vitest'
import { pauseProject, pausedByLine } from '../src/chat/chatPause'

const answer = { paused: true, running: [] }

describe('pausing a project', () => {
  it('says which button did it, and asks a host from before that the old way', async () => {
    const newer = vi.fn(async () => answer)
    await pauseProject(newer as never, 't', 'threads')
    expect(newer.mock.calls).toEqual([['chats.pauseFrom', 't', 'threads']])

    const older = vi.fn(async (method: string) => {
      if (method === 'chats.pauseFrom') throw new Error('Unknown method chats.pauseFrom')
      return answer
    })
    expect(await pauseProject(older as never, 't', 'menu')).toEqual(answer)
    expect(older.mock.calls.at(-1)).toEqual(['chats.pause', 't'])
  })

  it('does not ask twice when the host refuses', async () => {
    const refuses = vi.fn(async () => Promise.reject(new Error('Only a project can be paused this way.')))
    await expect(pauseProject(refuses as never, 't', 'menu')).rejects.toThrow(/Only a project/)
    expect(refuses).toHaveBeenCalledOnce()
  })
})

describe('who paused it', () => {
  const at = new Date(2026, 11, 27, 19, 32).getTime()
  const later = new Date(2026, 11, 29, 8, 0).getTime()
  const phone = { at, by: { device: 'iPhone' } }

  it('names the device and the time, with the date once the day has passed', () => {
    expect(pausedByLine(phone, 'en', at)).toMatch(/^Paused from iPhone at \d{1,2}[:.]32/)
    expect(pausedByLine(phone, 'en', at)).not.toContain('27')
    expect(pausedByLine(phone, 'id', later)).toMatch(/^Dijeda dari iPhone pada 27 Des.*19[.:]32$/)
  })

  it('leaves out a device it does not know, and says nothing for an older pause', () => {
    expect(pausedByLine({ at, by: {} }, 'en', at)).toMatch(/^Paused at /)
    expect(pausedByLine({}, 'en', at)).toBe('')
  })
})
