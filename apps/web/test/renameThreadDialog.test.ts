import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { NO_PROJECT } from '@ramu/shared/types'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/Menu', () => ({
  Dialog: ({ title, footerLeading, children }: { title: string; footerLeading?: ReactNode; children?: ReactNode }) =>
    createElement('div', { 'data-title': title }, footerLeading, children),
}))
vi.mock('@/components/desktop-button', () => ({
  Button: ({ children, disabled }: { children?: ReactNode; disabled?: boolean }) =>
    createElement('button', { disabled }, children),
}))
vi.mock('@/components/desktop-input', () => ({ Input: () => createElement('input') }))
const { RenameThreadDialog } = await import('../src/chat/RenameThreadDialog')

const render = (props: Partial<Parameters<typeof RenameThreadDialog>[0]>) =>
  renderToStaticMarkup(
    createElement(RenameThreadDialog, {
      task: { title: 'Fix login', titleSource: 'ai', projectId: 'project' },
      online: true,
      onSave: async () => {},
      onClose() {},
      ...props,
    }),
  )

it('offers Suggest a name inside Rename, where this window can name the thread', () => {
  const markup = render({ onSuggest: async () => 'Named' })
  expect(markup).toContain('Suggest a name')
  expect(markup).toContain('Named by Ramu. Rename it to keep your own title.')
  expect(render({})).not.toContain('Suggest a name')
})

it('shows naming in progress and holds Suggest a name while the host names it', () => {
  const markup = render({
    task: { title: 'Fix login', titleGenerationState: 'pending', projectId: 'project' },
    onSuggest: async () => 'Named',
  })
  expect(markup).toContain('Naming thread')
  expect(markup).toMatch(/<button disabled="">/)
})

it('calls a chat a chat while it is renamed', () => {
  const markup = render({
    task: {
      title: 'Plans',
      titleGenerationState: 'pending',
      projectId: NO_PROJECT,
      channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true },
    },
    online: false,
    onSuggest: async () => 'Named',
  })
  expect(markup).toContain('Naming project')
  expect(markup).toContain('Connect to this host to rename the project.')
  expect(markup).not.toMatch(/thread/i)
})
