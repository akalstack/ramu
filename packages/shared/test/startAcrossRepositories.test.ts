import { expect, it, vi } from 'vitest'
import { hasStartedThreads, messageElsewhere, notTogether, type Invoke } from '../src/workspace/startAcrossRepositories'
import type { IdentitySnapshot } from '../src/identities'

const snapshot = {
  settings: { identities: [{ id: 'work', isDefault: true }, { id: 'home' }] },
  projects: [{ projectId: 'blog', identityId: 'home' }],
} as unknown as IdentitySnapshot
const on = (host: string, id: string) => ({ host, id, name: id })

it('lets one project work only with repositories of its own host and identity, where projects are on', async () => {
  const why = (ids: ReturnType<typeof on>[], enabled = true, read = async () => snapshot) =>
    notTogether(ids, () => enabled, read)
  expect(await why([on('mac', 'app'), on('mac', 'api')])).toBeNull()
  expect(await why([on('mac', 'app'), on('mac', 'blog')])).toBe('identities')
  expect(await why([on('mac', 'app'), on('vps', 'api')])).toBe('hosts')
  expect(await why([on('mac', 'app'), on('mac', 'api')], false)).toBe('off')
  // A host from before identities has none to mix.
  const older = async () => {
    throw new Error('Unknown method')
  }
  expect(await why([on('mac', 'app'), on('mac', 'blog')], true, older)).toBeNull()
})

it('copies a file of several parts to the other host, in order and whole', async () => {
  const parts = ['first', 'second', 'last']
  const bytes = parts.join('')
  const from = vi.fn(async (_method: string, _id: string, offset: number) => {
    let start = 0
    for (const part of parts) {
      if (start === offset) return { data: btoa(part), size: bytes.length }
      start += part.length
    }
    return { data: '', size: bytes.length }
  })
  const arrived: string[] = []
  const to = vi.fn(async (method: string, ...args: unknown[]) => {
    if (method === 'attachments.begin') return 'token'
    if (method === 'attachments.part') arrived[args[1] as number] = atob(args[2] as string)
    return method === 'attachments.finish' ? { id: 'there' } : undefined
  })
  const message = await messageElsewhere(from as unknown as Invoke, to as unknown as Invoke, {
    text: 'Look at this',
    attachments: [{ id: 'here', name: 'log.txt' }],
    context: [],
  })
  expect(arrived).toEqual(parts)
  expect(message).toEqual({ text: 'Look at this', attachments: ['there'], context: [] })
})

it('knows a project that leads a thread, on its host or another', () => {
  expect(hasStartedThreads('p', [{ id: 'p' }, { id: 't', reportsTo: 'q' }])).toBe(false)
  expect(hasStartedThreads('p', [{ id: 'p' }, { id: 't', reportsTo: 'p' }])).toBe(true)
  expect(hasStartedThreads('p', [{ id: 'p', startedElsewhere: ['vps:t'] }])).toBe(true)
})
