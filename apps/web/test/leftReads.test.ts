import { QueryObserver } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { READ_GIVEN_UP } from '@ramu/shared/readMethods'

const drops: number[] = []
const calls: { id: number; resolve(value: unknown): void; reject(error: Error): void }[] = []
vi.stubGlobal('window', {
  ramu: {
    hostId: 'local',
    on: () => () => {},
    readOn: (id: number) => new Promise((resolve, reject) => calls.push({ id, resolve, reject })),
    dropRead: (id: number) => drops.push(id),
  },
})
const { queryClient, ipcQueryKeyOn } = await import('../src/dataQueries')
const { queryInvokerFor } = await import('../src/git/hostQuery')
const { invokeOn } = await import('../src/ipc')

const key = ipcQueryKeyOn('studio', 'files.read', 't', 'r', 'a.ts')
const show = () =>
  new QueryObserver(queryClient, {
    queryKey: key,
    queryFn: () => queryInvokerFor('studio')('files.read', 't', 'r', 'a.ts') as Promise<unknown>,
  }).subscribe(() => {})
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

afterEach(() => {
  queryClient.clear()
  drops.length = calls.length = 0
})

it('gives up an unsent read when its screen is left, and shows no error for it', async () => {
  queryClient.setQueryData(key, 'old')
  const leave = show()
  leave()
  expect(drops).toEqual([calls[0]!.id])
  calls[0]!.reject(new Error(READ_GIVEN_UP))
  await flush()
  expect(queryClient.getQueryState(key)).toMatchObject({ status: 'success', fetchStatus: 'idle', data: 'old' })
})

it('asks again when the screen came back before the read was given up', async () => {
  show()()
  const leave = show()
  calls[0]!.reject(new Error(READ_GIVEN_UP))
  await flush()
  expect(calls).toHaveLength(2)
  calls[1]!.resolve('new')
  await flush()
  expect(queryClient.getQueryData(key)).toBe('new')
  leave()
})

it('keeps a read that a caller still awaits', async () => {
  const leave = show()
  const read = invokeOn('studio', 'files.read', 't', 'r', 'a.ts')
  leave()
  expect(drops).toEqual([])
  calls[0]!.resolve('text')
  await expect(read).resolves.toBe('text')
})
