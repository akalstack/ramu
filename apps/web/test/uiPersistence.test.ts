import { expect, it, vi } from 'vitest'
import { createUiPersistence } from '../src/workspace/uiPersistence'
import type { RamuBridge } from '@ramu/shared/api'
import type { TaskUiState } from '@ramu/shared/types'

it('never lets a sidebar-only store overwrite saved selection, and flushes the departing active host', () => {
  const invoke = vi.fn(async () => undefined)
  let tick: (() => void) | null = null
  const persistence = createUiPersistence(invoke as unknown as RamuBridge['invoke'], {
    schedule: (run) => {
      tick = run
      return () => {
        tick = null
      }
    },
  })
  const state = { ui: { openTaskIds: ['same'], activeTaskId: 'same', sidebar: 'projects' as const }, taskUi: {} }
  persistence.update(state, true)
  persistence.setLoaded(true)
  expect(tick).toBeNull()
  expect(invoke).not.toHaveBeenCalled()
  persistence.setActive(true)
  expect(tick).not.toBeNull()
  persistence.setActive(false)
  expect(invoke).toHaveBeenCalledWith('ui.setWorkspace', state.ui)
  expect(tick).toBeNull()
  invoke.mockClear()
  persistence.update({ ...state, ui: { ...state.ui, activeTaskId: null } }, true)
  expect(invoke).not.toHaveBeenCalled()
  expect(tick).toBeNull()
})

/** A saver on screen, with what its host answers and a way to let the debounce pass. */
function saver(answer: (layout: TaskUiState) => void) {
  const sent: TaskUiState[] = []
  let tick: (() => void) | null = null
  const invoke = async (method: string, _id: string, layout: TaskUiState) => {
    if (method !== 'ui.setTask') return
    sent.push(layout)
    answer(layout)
  }
  const persistence = createUiPersistence(invoke as unknown as RamuBridge['invoke'], {
    schedule: (run) => {
      tick = run
      return () => {
        tick = null
      }
    },
  })
  persistence.setActive(true)
  persistence.setLoaded(true)
  const ui = { openTaskIds: ['t'], activeTaskId: 't', sidebar: 'projects' as const }
  return {
    sent,
    async change(taskUi: Record<string, TaskUiState>, touched: string[]) {
      touched.forEach((id) => persistence.touch(id))
      persistence.update({ ui, taskUi }, true)
      tick?.()
      await new Promise((resolve) => setTimeout(resolve))
    },
  }
}
const files = { views: [{ kind: 'explorer' as const, id: 'e' }], activeViewId: 'e' }
const withArtifact: TaskUiState = {
  ...files,
  views: [...files.views, { kind: 'artifact', id: 'a', artifactId: 'page', title: 'Plan' }],
}

it('sends a layout the host refused again only once it changes', async () => {
  const { sent, change } = saver(() => {
    throw new Error('Views: Too long')
  })
  await change({ t: files }, ['t'])
  await change({ t: files, other: files }, ['other'])
  expect(sent).toHaveLength(2)
  await change({ t: { ...files, activeViewId: null } }, ['t'])
  expect(sent).toHaveLength(3)
})

it('sends a layout again with the next save when the host could not be reached or was too busy', async () => {
  for (const problem of ['Background service socket is not connected', 'Too many pending remote requests']) {
    const { sent, change } = saver(() => {
      if (sent.length === 1) throw new Error(problem)
    })
    await change({ t: files }, ['t'])
    await change({ t: files }, [])
    expect(sent, problem).toEqual([files, files])
  }
})

it('keeps the tabs an older host knows when it refuses one it does not', async () => {
  const { sent, change } = saver((layout) => {
    if (layout.views.some((view) => view.kind === 'artifact'))
      throw new Error("Kind: Invalid discriminator value. Expected 'agent' | 'file'")
  })
  await change({ t: withArtifact }, ['t'])
  expect(sent).toEqual([withArtifact, files])
})
