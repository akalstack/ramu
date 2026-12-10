import { beforeEach, expect, it, vi } from 'vitest'
import type { WorkspaceUiState } from '@ramu/shared/types'
import { openThread } from '../src/navigation/openThread'

const ws = {
  ui: { sidebar: 'projects' } as Pick<WorkspaceUiState, 'sidebar'>,
  openTask: vi.fn(),
  setSidebar: vi.fn(),
}
const store = () => ws as unknown as Parameters<typeof openThread>[0]

beforeEach(() => vi.clearAllMocks())

it('opens a thread in Threads from any other place, Needs you included', () => {
  for (const sidebar of ['needs-you', 'pulls', 'work'] as const) {
    vi.clearAllMocks()
    ws.ui = { sidebar }
    openThread(store(), 't1')
    expect(ws.openTask).toHaveBeenCalledWith('t1')
    expect(ws.setSidebar).toHaveBeenCalledWith('projects')
  }
})

it('keeps a workspace tool that was open in Threads', () => {
  ws.ui = { sidebar: 'explorer' }
  openThread(store(), 't1')
  expect(ws.openTask).toHaveBeenCalledWith('t1')
  expect(ws.setSidebar).not.toHaveBeenCalled()
})
