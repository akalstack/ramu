// @vitest-environment jsdom
import { createElement } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { HostCall } from '@ramu/shared/chat/threadRoutines'

vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
const { ThreadRoutinesDialog, confirmArchive, offerRoutines } = await import('../src/chat/ThreadRoutinesDialog')
afterEach(cleanup)

const host = (extra = {}) => {
  const call = vi.fn(async (method: string) =>
    method === 'routines.ofThreads'
      ? { routines: [{ id: 'r', name: 'Brief', taskId: 'a', nextRunAt: null, ...extra }], reminders: 0 }
      : undefined,
  )
  return { call: call as unknown as HostCall, taskId: 'a', calls: call }
}
const press = (name: string) => act(async () => fireEvent.click(screen.getByRole('button', { name })))

it('archives and pauses only once the person says so', async () => {
  render(createElement(ThreadRoutinesDialog))
  const thread = host()
  let asked = confirmArchive([thread])
  await screen.findByText('Routines that pause: Brief.')
  await press('Cancel')
  expect(await asked).toBeNull()
  expect(screen.queryByRole('alertdialog')).toBeNull()

  asked = confirmArchive([thread])
  await screen.findByText('Routines that pause: Brief.')
  await press('Archive and pause')
  await (await asked)!.archive(thread)
  expect(thread.calls).toHaveBeenLastCalledWith('tasks.archivePausing', 'a')
})

it('leaves routines paused unless the person resumes them', async () => {
  render(createElement(ThreadRoutinesDialog))
  const thread = host({ pausedByArchive: true })
  offerRoutines([thread])
  await screen.findByText('Archiving paused: Brief.')
  await press('Keep paused')
  expect(thread.calls).toHaveBeenCalledTimes(1)
  offerRoutines([thread])
  await screen.findByText('Archiving paused: Brief.')
  await press('Resume')
  expect(thread.calls).toHaveBeenLastCalledWith('routines.pause', 'r', false)
})

it('pauses nothing where the question cannot be shown', async () => {
  expect(await confirmArchive([host()])).toBeNull()
})
