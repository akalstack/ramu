// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Computer } from '@ramu/shared/types'

const host = (id: string, more: Partial<Computer> = {}) =>
  ({ id, name: id, local: false, url: null, status: 'connected', ...more }) as Computer
const here = host('here', { local: true })
const box = host('box', { ssh: 'box' })

const state = vi.hoisted(() => ({
  calls: [] as unknown[][],
  pair: (): Promise<unknown> => Promise.resolve(null),
}))
vi.mock('../src/ipc', () => ({
  ramu: { on: () => () => {} },
  invoke: (method: string, ...args: unknown[]) => {
    state.calls.push([method, ...args])
    return method === 'computers.sshHosts' ? Promise.resolve(['box', 'other']) : state.pair()
  },
}))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => ({ computers: [here] }) }))
vi.mock('../src/settings/NearbyHosts', () => ({ NearbyHosts: () => null }))
const { AddHostDialog } = await import('../src/settings/access/AddHostDialog')

const events: string[] = []
const open = () => {
  render(
    createElement(AddHostDialog, {
      onAdded: (added) => events.push(`added ${added.id}`),
      onClose: () => events.push('closed'),
    }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Link, address or SSH' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Link, address or SSH host' }), { target: { value: 'me@box' } })
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
}

beforeEach(() => {
  events.length = 0
  state.calls = []
})
afterEach(cleanup)

it('says which host was added over SSH, then closes', async () => {
  state.pair = () => Promise.resolve({ computers: [here, box] })
  open()
  await waitFor(() => expect(events).toEqual(['added box', 'closed']))
  expect(state.calls).toContainEqual(['computers.pairSsh', 'me@box', undefined])
})

it('stays open with the reason when the host cannot be added', async () => {
  state.pair = () => Promise.reject(new Error('Ramu is not installed on me@box.'))
  open()
  await screen.findByText('Ramu is not installed on me@box.')
  expect(events).toEqual([])
})
