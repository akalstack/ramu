import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'

let kind: string | undefined
vi.mock('../src/navigation/channelKinds', () => ({ useChannelKind: () => kind }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', status: 'connected' }) }))
vi.mock('../src/components/brand-icon', () => ({ BrandIcon: ({ brand }: { brand: string }) => brand }))
const { ProjectMark } = await import('../src/components/project-mark')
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

it('tells a project’s chip from a thread’s', () => {
  const chip = { kind: 'thread', label: 'Plan', title: 'Plan', target: 't' } as const
  expect(renderToStaticMarkup(createElement(ReferenceChipIcon, { chip }))).toContain('lucide-messages-square')
  expect(renderToStaticMarkup(createElement(ReferenceChipIcon, { chip: { ...chip, project: true } }))).toContain(
    'lucide-square-kanban',
  )
})
