import { readFileSync } from 'node:fs'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { threadRowPlace } from '@ramu/shared/chat/threadRowFact'

vi.mock('../src/i18n', async (original) => ({
  ...(await original<typeof import('../src/i18n')>()),
  useLanguage: () => 'en',
}))
vi.mock('@/components/project-icon', () => ({ ProjectIcon: () => createElement('i', { 'data-icon': '' }) }))

const { ProjectFolderHead } = await import('../src/navigation/ProjectFolderHead')

const find = (
  node: ReactNode,
  match: (element: ReactElement<Record<string, unknown>>) => boolean,
): ReactElement<Record<string, unknown>> | null => {
  if (!isValidElement(node)) return null
  const element = node as ReactElement<Record<string, unknown>>
  if (match(element)) return element
  const children = [element.props.children ?? []].flat() as ReactNode[]
  for (const child of children) {
    const hit = find(child, match)
    if (hit) return hit
  }
  return null
}

const head = (own: Partial<Parameters<typeof ProjectFolderHead>[0]> = {}) =>
  ProjectFolderHead({
    name: 'geometry',
    project: { id: 'p1', name: 'geometry' },
    shown: true,
    onToggle() {},
    onNewThread() {},
    ...own,
  })

it('starts a thread in the group’s project from a labelled + that does not fold the group', () => {
  const folds = vi.fn()
  const starts = vi.fn()
  const tree = head({ onToggle: folds, onNewThread: starts })
  const plus = find(tree, (element) => element.props['aria-label'] === 'New thread in geometry')!
  expect(plus.props.title).toBe('New thread in geometry')
  ;(plus.props.onClick as () => void)()
  expect(starts).toHaveBeenCalledTimes(1)
  expect(folds).not.toHaveBeenCalled()
  // The + is not inside the fold button, so its press never reaches it.
  const fold = find(tree, (element) => element.props['aria-expanded'] === true)!
  expect(find(fold, (element) => element.props['aria-label'] === 'New thread in geometry')).toBeNull()
})

it('opens the project’s menu from a ⋯ beside the + and from a right-click, without folding the group', () => {
  const folds = vi.fn()
  const menu = { open: false, onContextMenu: vi.fn(), onKeyDown: vi.fn(), openBelow: vi.fn() }
  const tree = head({ onToggle: folds, menu })
  const dots = find(tree, (element) => element.props['aria-label'] === 'Actions for geometry')!
  const button = {}
  ;(dots.props.onClick as (event: unknown) => void)({ currentTarget: button })
  expect(menu.openBelow).toHaveBeenCalledWith(button)
  expect(folds).not.toHaveBeenCalled()
  const fold = find(tree, (element) => element.props['aria-expanded'] === true)!
  expect(find(fold, (element) => element.props['aria-label'] === 'Actions for geometry')).toBeNull()
  // Right-click, the context-menu key and Shift+F10 anywhere on the heading reach it.
  expect(tree.props).toMatchObject({ onContextMenu: menu.onContextMenu, onKeyDown: menu.onKeyDown })
})

it('draws the shared project menu everywhere a project has one', () => {
  const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
  expect(source('navigation/SidebarThreads.tsx')).toContain('<ProjectMenuAt project={')
  expect(source('settings/ProjectSettings.tsx')).toContain('useProjectMenu(project, { leave })')
  // The title bar's ⋯ and the sidebar's both draw `useProjectMenu(project)`, with nothing added.
  expect(source('workspace/ProjectActions.tsx').match(/= useProjectMenu\(project\)/g)).toHaveLength(2)
})

it('leaves the + out for a group with no project to start in, and keeps aria-expanded right', () => {
  const html = renderToStaticMarkup(head({ project: undefined, onNewThread: undefined, shown: false }))
  expect(html).not.toContain('New thread in')
  expect(html).toContain('aria-expanded="false"')
  expect(renderToStaticMarkup(head())).toContain('aria-expanded="true"')
})

it('leads with the project’s icon and folds with a chevron', () => {
  const html = renderToStaticMarkup(head())
  expect(html).toContain('data-icon')
  expect(html).toContain('lucide-chevron-right')
})

it('names the project on rows outside a project group, and not on rows inside one', () => {
  const row = { project: 'geometry' }
  expect(threadRowPlace({ ...row, inProject: true })).toBeUndefined()
  // Pinned, hand-sorted and chat-nested rows are not listed under a project group.
  expect(threadRowPlace(row)).toBe('geometry')
})
