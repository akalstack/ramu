import { describe, expect, it } from 'vitest'
import type { TaskUiState, ViewDescriptor } from '@ramu/shared/types'
import { asideShowing, asideTab, openAside, toggleAside, WHOLE_CHAT } from '../src/chat/asideTabs'
import { LAUNCHER_ITEMS, launcherPins, viewKey, withoutUnknownViews } from '../src/workspace/workspaceModel'

const aside = (sessionId: string, id = `aside-${sessionId}`): ViewDescriptor => ({ kind: 'aside', id, sessionId })

function fakeWorkspace(views: ViewDescriptor[], activeViewId: string | null, launcher = false) {
  const state: TaskUiState = { views, activeViewId }
  const calls: string[] = []
  return {
    calls,
    taskUi: { t: state },
    ui: { launcher },
    openView: (_task: string, view: { kind: string }) => void calls.push(`open:${view.kind}`),
    closeView: (_task: string, id: string) => void calls.push(`close:${id}`),
  }
}

describe('the Aside tab', () => {
  it('is one tab per conversation', () => {
    expect(viewKey(aside('s1'))).toBe('aside:s1')
    expect(viewKey({ kind: 'aside', sessionId: 's1', taskId: 'other' })).toBe(viewKey(aside('s1', 'x')))
    expect(viewKey(aside('s2'))).not.toBe(viewKey(aside('s1')))
  })

  it('is offered in the launcher, and a saved choice of pins can include it', () => {
    expect(LAUNCHER_ITEMS).toContain('aside')
    expect(launcherPins('["aside","files"]')).toEqual(['files', 'aside'])
  })

  it('is left out of a layout by a build that does not know the kind, and kept by this one', () => {
    const saved: TaskUiState = {
      views: [{ kind: 'agent', id: 'chat', sessionId: 's' }, aside('s'), { kind: 'future', id: 'f' } as never],
      activeViewId: 'f',
    }
    const read = withoutUnknownViews(saved)
    expect(read.views.map((view) => view.kind)).toEqual(['agent', 'aside'])
    expect(read.activeViewId).toBe('chat')
  })

  it('opens or focuses the conversation tab, about the passage when there is one', () => {
    const ws = fakeWorkspace([], null)
    openAside(ws, 't', 's', { quote: 'a passage', from: 'user' })
    expect(ws.calls).toEqual(['open:aside'])
    expect(WHOLE_CHAT.quote).toBe('')
  })

  it('toggles: closes the tab while it is on screen, otherwise shows it', () => {
    const shown = fakeWorkspace([aside('s')], 'aside-s')
    expect(asideShowing(shown, 't', 's')).toBe(true)
    toggleAside(shown, 't', 's')
    expect(shown.calls).toEqual(['close:aside-s'])

    const behind = fakeWorkspace([aside('s'), { kind: 'scm', id: 'c' }], 'c')
    expect(asideShowing(behind, 't', 's')).toBe(false)
    toggleAside(behind, 't', 's')
    expect(behind.calls).toEqual(['open:aside'])

    const covered = fakeWorkspace([aside('s')], 'aside-s', true)
    toggleAside(covered, 't', 's')
    expect(covered.calls).toEqual(['open:aside'])

    const none = fakeWorkspace([], null)
    toggleAside(none, 't', 's')
    expect(none.calls).toEqual(['open:aside'])
  })

  it("finds only the conversation's own tab", () => {
    const ws = fakeWorkspace([aside('other')], 'aside-other')
    expect(asideTab(ws, 't', 's')).toBeUndefined()
    expect(asideTab(ws, 't', 'other')?.id).toBe('aside-other')
  })
})
