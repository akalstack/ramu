// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/react'
import { createElement, useImperativeHandle, type Ref } from 'react'
import { expect, it, vi } from 'vitest'
import type { AgentTask } from '@ramu/shared/types'

const toEnd = vi.hoisted(() => vi.fn())
vi.mock('../src/i18n', () => ({ useLanguage: () => {}, t: (text: string) => text }))
vi.mock('../src/ipc', () => ({ invoke: vi.fn() }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: () => {} }))
vi.mock('../src/composer/ComposerInput', () => ({ focusComposer: () => {} }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'host' }),
  useHostConnection: () => ({ offline: false }),
}))
vi.mock('../src/composer/usePanelDraft', () => ({
  usePanelDraft: () => ({ draft: 'Also check the tests', setDraft: () => {}, putBack: () => true }),
}))
vi.mock('../src/composer/Composer', () => ({
  Composer: ({ onSubmit }: { onSubmit: () => void }) => createElement('button', { onClick: onSubmit }, 'send'),
}))
vi.mock('../src/models/ProviderIcon', () => ({ ProviderIcon: () => null }))
vi.mock('../src/chat/ActivityText', () => ({ ActivityText: () => null }))
vi.mock('../src/views/agent/components/AgentRoster', () => ({ AgentRoster: () => null }))
vi.mock('../src/views/agent/components/TranscriptTurn', () => ({ TranscriptTurn: () => null }))
vi.mock('../src/views/agent/components/TaskStatus', () => ({
  RoleTag: () => null,
  TaskStatusIcon: () => null,
  taskMeta: () => '',
}))
vi.mock('../src/views/agent/components/TranscriptList', () => ({
  TranscriptList: ({ scrollToEnd }: { scrollToEnd?: Ref<() => void> }) => {
    useImperativeHandle(scrollToEnd, () => toEnd)
    return null
  },
}))

const { AgentTaskPanel } = await import('../src/views/agent/components/AgentTaskPanel')

it('brings a message sent to a sub-agent to the end', () => {
  const task = {
    agentId: 'a1',
    name: 'Explore',
    status: 'running',
    taskType: 'local_agent',
    canMessage: true,
    startedAt: 1,
  } as unknown as AgentTask
  const view = render(
    createElement(AgentTaskPanel, {
      tasks: [task],
      openId: 'a1',
      events: [],
      results: new Map(),
      cwd: '/',
      live: true,
      onSelect: () => {},
      onClose: () => {},
      onStop: () => {},
      sessionId: 's',
      onMessage: () => new Promise<void>(() => {}),
    }),
  )
  expect(toEnd).not.toHaveBeenCalled()
  fireEvent.click(view.getByText('send'))
  expect(toEnd).toHaveBeenCalledOnce()
})
