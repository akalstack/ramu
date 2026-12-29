import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { NO_PROJECT } from '@ramu/shared/types'
import { beforeEach, expect, it, vi } from 'vitest'

let kind: string | undefined
vi.mock('../src/navigation/channelKinds', () => ({ useChannelKind: () => kind }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', status: 'connected' }) }))
vi.mock('../src/components/project-icon', () => ({
  ProjectIcon: ({ project, size }: { project: { name: string }; size: number }) => `${project.name} ${size}`,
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

const garden = { id: 'p', name: 'garden' }
const lead = (task: { projectId: string; channel?: object }, repository?: typeof garden) =>
  renderToStaticMarkup(createElement(RowMark, { task: task as never, repository }))

it('leads a thread with its repository’s icon, a project with its board and any other thread with speech bubbles', () => {
  expect(lead({ projectId: 'p' }, garden)).toContain('garden')
  expect(lead({ projectId: NO_PROJECT })).toContain('lucide-messages-square')
  const channel = { id: 'in-app', name: 'Ramu', inApp: true }
  expect(lead({ projectId: NO_PROJECT, channel })).toContain('lucide-square-kanban')
})

it('draws a repository’s tile at 16px and a line glyph smaller, all in one box', () => {
  const tile = lead({ projectId: 'p' }, garden)
  const glyphs = [
    lead({ projectId: NO_PROJECT }),
    lead({ projectId: NO_PROJECT, channel: { id: 'in-app', name: 'Ramu', inApp: true } }),
  ]
  expect(tile).toContain('garden 16')
  for (const glyph of glyphs) expect(glyph).toContain('width="14"')
  const boxes = new Set([tile, ...glyphs].map((html) => /^<span[^>]*>/.exec(html)![0]))
  expect(boxes.size).toBe(1)
  expect([...boxes][0]).toContain('size-4')
})

it('tells a project’s chip from a thread’s', () => {
  const chip = { kind: 'thread', label: 'Plan', title: 'Plan', target: 't' } as const
  expect(renderToStaticMarkup(createElement(ReferenceChipIcon, { chip }))).toContain('lucide-messages-square')
  expect(renderToStaticMarkup(createElement(ReferenceChipIcon, { chip: { ...chip, project: true } }))).toContain(
    'lucide-square-kanban',
  )
})
