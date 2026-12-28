// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

vi.stubGlobal('ramu', { hostId: 'local', invoke: vi.fn(async () => []), on: () => () => {} })
let list: () => Promise<unknown[]>
const invoke = vi.fn((method: string) => (method === 'routines.list' ? list() : Promise.resolve([])))
vi.mock('../src/workspace/HostProvider', async (load) => ({
  ...(await load<object>()),
  useHost: () => ({ id: 'local', invoke }),
}))
vi.mock('../src/workspace/workspace', async (load) => ({
  ...(await load<object>()),
  useHostRuntime: () => ({ on: () => () => {} }),
}))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: vi.fn() }) }))
vi.mock('../src/composer/useViewOnly', () => ({ useViewOnly: () => false }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))

afterEach(cleanup)

it('says a routine is gone only when its host said so, not when the host could not be read', async () => {
  const { RoutineBeside } = await import('../src/routines/RoutineBeside')
  list = () => Promise.reject(new Error('Connection lost'))
  render(createElement(RoutineBeside, { id: 'r1', onClose: () => {} }))
  expect(await screen.findByText(/could not be read/)).toBeTruthy()
  expect(screen.queryByText(/no longer exists/)).toBeNull()
  list = () => Promise.resolve([])
  screen.getByRole('button', { name: 'Try again' }).click()
  await waitFor(() => expect(screen.getByText(/no longer exists/)).toBeTruthy())
})
