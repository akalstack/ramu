// @vitest-environment jsdom
import { QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { act, cleanup, renderHook } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

const invoke = vi.fn(async (_method: string) => ({ signedIn: true }))
const invokeOn = vi.fn(async (_host: string, _method: string): Promise<unknown> => ({}))
Object.assign(window, { ramu: { hostId: 'local', on: () => () => {}, invoke, invokeOn } })
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
const { ipcQueryKeyOn, queryClient } = await import('../src/dataQueries')
const { invokeOn: cachedInvokeOn } = await import('../src/ipc')
const { HostProvider } = await import('../src/workspace/HostProvider')
const { useOwnAccount } = await import('../src/settings/AccountProfile')
const { useHostLogins, useHostPreferences } = await import('../src/connectors/hostLogins')

afterEach(() => {
  cleanup()
  queryClient.clear()
  invokeOn.mockClear()
})

it('reads another host’s logins while the page shows that host', async () => {
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(HostProvider, { hostId: 'studio', children }),
    )
  const { result } = renderHook(() => (useHostPreferences(), useHostLogins()), { wrapper })
  let logins: unknown = 'still waiting'
  await act(async () => {
    void result.current({ providers: ['codex'] }).then((read) => (logins = read))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  expect(logins).toEqual([{ provider: 'codex', accountId: 'default' }])
})

it('shows this computer’s own account', async () => {
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children)
  const { result } = renderHook(() => useOwnAccount(), { wrapper })
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  expect(result.current).toEqual({ signedIn: true })
})

it('answers a query that reads through the cached call, also when it is asked again in the middle', async () => {
  let answer = () => {}
  invokeOn.mockImplementation(() => new Promise((resolve) => (answer = () => resolve({ language: 'id' }))))
  const key = ipcQueryKeyOn('studio', 'settings.app.get')
  queryClient.setQueryData(key, { language: 'en' })
  const query = new QueryObserver(queryClient, {
    queryKey: key,
    queryFn: () => cachedInvokeOn('studio', 'settings.app.get'),
  })
  const leave = query.subscribe(() => {})
  void queryClient.invalidateQueries({ queryKey: key })
  // Someone else asking meanwhile waits for the same answer.
  const other = cachedInvokeOn('studio', 'settings.app.get')
  answer()
  await expect(other).resolves.toEqual({ language: 'id' })
  expect(query.getCurrentResult()).toMatchObject({ data: { language: 'id' }, fetchStatus: 'idle' })
  expect(invokeOn).toHaveBeenCalledTimes(2)
  leave()
})
