import { expect, it } from 'vitest'
import type { TaskUiState, ViewDescriptor } from '@ramu/shared/types'
import { openChat, withoutDuplicateChats } from '../src/workspace/workspaceModel'

const chat = (id: string, sessionId: string): ViewDescriptor => ({ id, kind: 'agent', sessionId })

it('finds the tab an earlier open in the same frame added for the conversation', () => {
  const views = [chat('first', 'session')]
  expect(openChat(views, chat('second', 'session'))?.id).toBe('first')
  expect(openChat(views, chat('other', 'another'))).toBeUndefined()
})

it('keeps one tab per conversation in a saved layout, moving focus to the one kept', () => {
  const file: ViewDescriptor = { id: 'file', kind: 'file', repoId: 'repo', path: 'a.ts' }
  const state: TaskUiState = {
    views: [chat('kept', 'session'), file, chat('twin', 'session'), chat('other', 'another')],
    activeViewId: 'twin',
    activeAgentViewId: 'twin',
  }
  const single = withoutDuplicateChats(state)
  expect(single.views.map((view) => view.id)).toEqual(['kept', 'file', 'other'])
  expect(single.activeViewId).toBe('kept')
  expect(single.activeAgentViewId).toBe('kept')
})

it('leaves a layout with one tab per conversation as it is', () => {
  const state: TaskUiState = { views: [chat('a', 'one'), chat('b', 'two')], activeViewId: 'b' }
  expect(withoutDuplicateChats(state)).toBe(state)
})
