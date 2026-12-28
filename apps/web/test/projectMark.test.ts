import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { NO_PROJECT } from '@ramu/shared/types'
import { beforeEach, expect, it, vi } from 'vitest'

let kind: string | undefined
vi.mock('../src/navigation/channelKinds', () => ({ useChannelKind: () => kind }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', status: 'connected' }) }))
vi.mock('../src/components/project-icon', () => ({
  ProjectIcon: ({ project }: { project: { name: string } }) => project.name,
}))
vi.mock('../src/components/brand-icon', () => ({ BrandIcon: ({ brand }: { brand: string }) => brand }))
const { ProjectMark, RowMark } = await import('../src/components/project-mark')
const { ReferenceChipIcon } = await import('../src/chat/ReferenceChipView')

const mark = (channel: { id: string; name: string; inApp?: true }) =>
  renderToStaticMarkup(createElement(ProjectMark, { task: { channel }, size: 14 }))

beforeEach(() => (kind = undefined))

it('marks a project with the board, and a chat app’s conversation with that app’s logo', () => {
  expect(mark({ id: 'in-app', name: 'Ramu', inApp: true })).toContain('lucide-square-kanban')
  const whatsapp = { id: 'w', name: 'WhatsApp' }
  // Before its app is known it reads as a conversation, not as a project.
  expect(mark(whatsapp)).toContain('lucide-messages-square')
  kind = 'whatsapp'
  expect(mark(whatsapp)).toBe('whatsapp')
})

it('leads a thread with its repository’s icon, a project with its board and any other thread with speech bubbles', () => {
  const lead = (task: { projectId: string; channel?: object }, repository?: { id: string; name: string }) =>
    renderToStaticMarkup(createElement(RowMark, { task: task as never, repository }))
  expect(lead({ projectId: 'p' }, { id: 'p', name: 'garden' })).toBe('garden')
  expect(lead({ projectId: NO_PROJECT })).toContain('lucide-messages-square')
  const channel = { id: 'in-app', name: 'Ramu', inApp: true }
  expect(lead({ projectId: NO_PROJECT, channel })).toContain('lucide-square-kanban')
})

it('tells a project’s chip from a thread’s', () => {
  const chip = { kind: 'thread', label: 'Plan', title: 'Plan', target: 't' } as const
  expect(renderToStaticMarkup(createElement(ReferenceChipIcon, { chip }))).toContain('lucide-messages-square')
  expect(renderToStaticMarkup(createElement(ReferenceChipIcon, { chip: { ...chip, project: true } }))).toContain(
    'lucide-square-kanban',
  )
})
