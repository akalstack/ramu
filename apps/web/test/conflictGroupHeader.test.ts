import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { GitStatusEntry } from '@ramu/shared/types'
import { expect, it, vi } from 'vitest'
import { ConflictList } from '../src/sidebar/scm/ConflictList'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  formatCount: String,
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ openView: () => {} }) }))
vi.mock('../src/Menu', () => ({
  Menu: ({ label }: { label: string }) => createElement('i', { 'data-menu': label }),
}))

const entry = (path: string, resolved: boolean): GitStatusEntry =>
  ({ path, staged: 'unmerged', unstaged: 'unmerged', resolved }) as GitStatusEntry

const render = (conflicts: GitStatusEntry[], patch: Partial<ComponentProps<typeof ConflictList>> = {}) =>
  renderToStaticMarkup(
    createElement(ConflictList, {
      taskId: 't',
      repoId: 'r',
      conflicts,
      open: true,
      canResolveWithAi: true,
      busy: false,
      resolving: false,
      onToggle: () => {},
      onResolveWithAi: () => {},
      onChoose: () => {},
      onMarkResolved: () => {},
      ...patch,
    }),
  )

const header = (html: string) => html.slice(0, html.indexOf('change-row'))

it('draws Conflicts as a foldable group heading with one count and icon-only actions', () => {
  const html = header(render([entry('a.ts', false), entry('b.ts', true)]))
  expect(html).toContain('aria-expanded="true"')
  expect(html).toContain('>Conflicts</span>')
  expect(html).not.toContain('Conflicts (')
  // The amber badge carries the count alone; the resolved count lives only in the stage action's label.
  expect(html.match(/data-count-badge="need"[^>]*>(\d+)</g)).toEqual([expect.stringContaining('>2<')])
  expect(html).toContain('aria-label="Ask the agent to resolve"')
  expect(html).toContain('data-menu="Accept a side in every conflicted file"')
  expect(html).toContain('aria-label="Stage resolved (1)"')
  // No text labels in the heading: every action is an icon with its name as its label and tooltip.
  expect(html).not.toMatch(/>(Ask the agent to resolve|Stage resolved[^<]*)</)
})

it('offers only staging once every file is free of markers, without the amber badge', () => {
  const html = header(render([entry('a.ts', true), entry('b.ts', true)]))
  expect(html).toContain('aria-label="Stage resolved (2)"')
  expect(html).not.toContain('Ask the agent to resolve')
  expect(html).not.toContain('data-menu')
  expect(html).not.toContain('data-count-badge="need"')
})

it('hides staging while no file is resolved and leaves AI to the banner during a merge', () => {
  const html = header(render([entry('a.ts', false)], { canResolveWithAi: false }))
  expect(html).not.toContain('Stage resolved')
  expect(html).not.toContain('Ask the agent to resolve')
  expect(html).toContain('data-menu="Accept a side in every conflicted file"')
})

it('folds its rows away', () => {
  const html = render([entry('a.ts', false)], { open: false })
  expect(html).toContain('aria-expanded="false"')
  expect(html).not.toContain('change-row')
})
