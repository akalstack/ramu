// @vitest-environment jsdom
import { createElement } from 'react'
import { notifyManager, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
import type { AgentEvent, LearningJob } from '@ramu/shared/types'

const host = vi.hoisted(() => ({
  invoke: vi.fn(),
  notes: [] as object[],
  jobs: [] as object[],
  open: vi.fn(),
}))
vi.mock('../src/ipc', () => ({
  ramu: { on: () => () => {} },
  invokerFor: () => host.invoke,
  invokeUncachedOn: async (_host: string, method: string) =>
    method === 'memory.get' ? { memories: host.notes } : { jobs: host.jobs, skills: [], running: false },
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local' }) }))
vi.mock('../src/workspace/workspace', () => ({ onHostEvent: () => () => {} }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/connectors/openToolSettings', () => ({ openMemoryNote: host.open }))
vi.mock('../src/learning/LearningDetails', () => ({
  LearningDetailsDialog: ({ onApply }: { onApply?: () => void }) =>
    createElement('div', { role: 'dialog' }, onApply && createElement('a', { onClick: onApply }, 'Apply it')),
}))
const { queryClient } = await import('../src/dataQueries')
const { TurnMemory } = await import('../src/learning/TurnMemory')

const event = (value: object): ChatBlock => ({ kind: 'event', event: value as AgentEvent })
const save = { kind: 'tool-use', toolUseId: 'a', name: 'mcp__ramu__memory_save', summary: '', input: '{}' }
const work = {
  user: event({ kind: 'user', text: 'Group the list' }),
  items: [
    { kind: 'tools', tools: [save] } as unknown as ChatBlock,
    event({ kind: 'text', text: 'Done [memory:used-1]' }),
  ],
  results: new Map([
    [
      'a',
      {
        kind: 'tool-result',
        toolUseId: 'a',
        isError: false,
        summary: '{"action":"added","memory":{"id":"new-1","title":"Group by owner"}}',
      },
    ],
  ]) as never,
}
const job = (more: Partial<LearningJob> = {}) => ({
  id: 'j',
  sessionId: 's',
  projectId: null,
  seq: 4,
  status: 'applied',
  createdAt: 1,
  error: null,
  proposal: null,
  changes: { memories: [], skills: [{ id: 'k', name: 'Rerun a check', before: null, after: 1 }] },
  ...more,
})
const waiting = (skill: object) =>
  job({
    status: 'pending',
    changes: undefined,
    proposal: JSON.stringify({ memories: [], skills: [skill], archive: [] }),
  })
const draw = async (props: object = {}) => {
  render(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(TurnMemory, {
        sessionId: 's',
        sequences: [1, 2, 3, 4],
        here: () => true,
        work,
        memoryKey: 'memory:1:end',
        ...props,
      }),
    ),
  )
  // The host's notes and reviews are read, and the query client tells the row in the order it was asked to, so what is
  // asked of it once nothing is being read any more runs after the row has them.
  await act(async () => {
    await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0))
    await new Promise<void>((resolve) => notifyManager.schedule(resolve))
  })
}
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name })
/** A disabled button with a tooltip stays reachable, so it says so in ARIA instead. */
const off = (name: string) => button(name).disabled || button(name).getAttribute('aria-disabled') === 'true'
const open = () => fireEvent.click(document.querySelector('[data-turn-memory] [data-row-trigger]')!)
const status = () => screen.getByRole('status').textContent

beforeEach(() => {
  queryClient.clear()
  host.notes = [{ id: 'used-1', title: 'Phone first', status: 'active' }]
  host.jobs = [job()]
  host.open.mockReset()
  host.invoke.mockReset().mockResolvedValue({ kept: 0 })
})
afterEach(cleanup)

it('is one closed row that opens to a line for each note and skill', async () => {
  await draw()
  const trigger = button(/Saved 1 note · Learned 1 new skill/)
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(trigger.textContent).toContain('Used 1 note')
  expect(screen.queryByRole('list')).toBeNull()
  open()
  expect(screen.getAllByRole('listitem').map((line) => line.textContent)).toEqual([
    'SavedGroup by ownerUndo',
    'LearnedRerun a checkDetailsUndo',
    'UsedPhone firstNot relevant',
  ])
  // A long title gives way to Undo and Not relevant, which the button's own `shrink-0` would keep it from doing.
  expect(button('Phone first').className.split(' ')).toEqual(expect.arrayContaining(['min-w-0', 'shrink']))
  expect(button('Phone first').className.split(' ')).not.toContain('shrink-0')
  fireEvent.click(button('Phone first'))
  expect(host.open).toHaveBeenCalledWith('local', 'used-1')
})

it('puts each result where its action was, announces it, and keeps it when the row closes', async () => {
  await draw()
  open()
  button('Undo: Group by owner').focus()
  fireEvent.click(button('Undo: Group by owner'))
  await waitFor(() => expect(status()).toBe('Undone'))
  expect(host.invoke).toHaveBeenCalledWith('memory.undoChange', 'new-1')
  expect(document.activeElement?.textContent).toBe('Undone')
  fireEvent.click(button('Not relevant: Phone first'))
  await waitFor(() => expect(status()).toBe('Marked not relevant'))
  expect(host.invoke).toHaveBeenCalledWith('memory.notRelevant', 'used-1', 'Group the list')
  open()
  open()
  expect(screen.getAllByRole('listitem').map((line) => line.textContent)).toEqual([
    'SavedGroup by ownerUndone',
    'LearnedRerun a checkDetailsUndo',
    'UsedPhone firstMarked not relevant',
  ])
})

it('says how many items Undo kept because they changed since', async () => {
  host.invoke.mockImplementation(async () => {
    host.jobs = [job({ status: 'undone' })]
    return { kept: 1 }
  })
  await draw()
  open()
  fireEvent.click(button('Undo: Rerun a check'))
  await waitFor(() => expect(screen.getByText('Undone, 1 kept')).toBeTruthy())
  expect(status()).toBe('Undone. 1 item changed since, so it was kept.')
  expect(button('Details: Rerun a check')).toBeTruthy()
})

it('says a skill an agent saved itself was learned, not fixed', async () => {
  host.jobs = [job({ inUse: true, skillVersions: {} })]
  await draw({ work: undefined })
  expect(button('Learned: Rerun a check')).toBeTruthy()
  open()
  expect(screen.getByRole('listitem').textContent).not.toContain('Fixed while in use')
})

it('says when a skill was fixed while in use', async () => {
  host.jobs = [job({ inUse: true, skillVersions: { rerun: 1 } })]
  await draw({ work: undefined })
  expect(button('Skill fixed while in use: Rerun a check')).toBeTruthy()
  open()
  expect(screen.getByRole('listitem').textContent).toContain('Fixed while in use')
})

it('changes nothing for a viewer, who can still read the details', async () => {
  await draw({ readOnly: true })
  open()
  for (const name of ['Undo: Group by owner', 'Undo: Rerun a check', 'Not relevant: Phone first'])
    expect(off(name)).toBe(true)
  expect(off('Details: Rerun a check')).toBe(false)
})

it('keeps a suggestion on a card of its own, which joins the row once applied', async () => {
  host.jobs = [waiting({ name: 'Release' })]
  host.invoke.mockImplementation(async () => {
    host.jobs = [job()]
  })
  await draw()
  expect(button(/Saved to memory: Group by owner/)).toBeTruthy()
  const card = document.querySelector('[data-asks]')!
  expect(card.textContent).toBe('Ramu can save 1 new skillDetailsDismissApply')
  fireEvent.click(button('Apply'))
  await waitFor(() => expect(button(/Saved 1 note · Learned 1 new skill/)).toBeTruthy())
  expect(host.invoke).toHaveBeenCalledWith('learning.apply', 'j')
  expect(document.querySelector('[data-asks]')).toBeNull()
  expect(status()).toBe('Applied')
})

it('has a script read before it can be applied', async () => {
  host.jobs = [waiting({ name: 'Release', files: [{ path: 'scripts/run.sh', content: '#!/bin/sh' }] })]
  await draw({ work: undefined })
  expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull()
  fireEvent.click(button('Read script, then apply'))
  expect(host.invoke).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Apply it'))
  await waitFor(() => expect(host.invoke).toHaveBeenCalledWith('learning.apply', 'j'))
})

it('announces a dismissal though nothing is left to show', async () => {
  host.jobs = [waiting({ name: 'Release' })]
  host.invoke.mockImplementation(async () => {
    host.jobs = [job({ status: 'dismissed', changes: undefined })]
  })
  await draw({ work: undefined })
  fireEvent.click(button('Dismiss'))
  await waitFor(() => expect(document.querySelector('[data-asks]')).toBeNull())
  expect(status()).toBe('Dismissed')
})
