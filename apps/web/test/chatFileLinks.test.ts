import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { FileLinkCheck, FileLinkMatch } from '@ramu/shared/workspace/fileLinkChecks'

const state = vi.hoisted(() => ({
  check: 'pending' as FileLinkCheck,
  choices: [] as FileLinkMatch[],
  menus: [] as { label: string; items: { key: string; label?: ReactNode; onSelect?: () => void }[] }[],
  chips: [] as { title?: string; onOpen?: (event: never) => void }[],
  opened: [] as { href: string; choose?: (matches: FileLinkMatch[]) => void }[],
  openedMatch: [] as FileLinkMatch[],
  below: [] as unknown[],
}))
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  // The chooser's matches arrive on a click; the tests start from the matches a click found.
  return {
    ...react,
    useState: (initial: unknown) => (Array.isArray(initial) ? [state.choices, () => {}] : react.useState(initial)),
  }
})
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values?: Record<string, string>) => text.replace('{0}', values?.['0'] ?? ''),
}))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({}) }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke: vi.fn() }) }))
vi.mock('../src/composer/ComposerInput', () => ({ InlineChip: () => null }))
vi.mock('../src/chat/ChatMarkdown', () => ({ chatMarkdownComponents: {} }))
vi.mock('../src/chat/MarkdownText', () => ({ MarkdownText: () => null }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/workspace/useFileLinkCheck', () => ({ useFileLinkCheck: () => state.check }))
vi.mock('../src/workspace/useOpenFileLink', () => ({
  useOpenFileLink: () => (href: string, choose?: (matches: FileLinkMatch[]) => void) =>
    state.opened.push({ href, choose }),
  useOpenFileMatch: () => (match: FileLinkMatch) => state.openedMatch.push(match),
}))
vi.mock('../src/Menu', () => ({
  useContextMenu: (label: string, items: { key: string; label?: ReactNode; onSelect?: () => void }[]) => {
    state.menus.push({ label, items })
    return { openBelow: (element: unknown) => state.below.push(element), menu: null }
  },
}))
vi.mock('../src/chat/ReferenceChipView', async (original) => {
  const actual = await original<typeof import('../src/chat/ReferenceChipView')>()
  return {
    ...actual,
    ReferenceChipView: (props: Parameters<typeof actual.ReferenceChipView>[0]) => {
      state.chips.push(props)
      return actual.ReferenceChipView(props)
    },
  }
})
import { ChatLink } from '../src/chat/ChatReferences'

const match = (path: string, repoName?: string): FileLinkMatch => ({
  repoId: repoName ?? 'host-files',
  path,
  ...(repoName ? { repoName } : {}),
})
const render = (check: 'code' | 'text' | undefined, href = 'apps/server/src/telemetry/AnalyticsService.ts') =>
  renderToStaticMarkup(
    createElement(ChatLink, { href, taskId: 'task', check, children: check === 'text' ? 'the service' : href }),
  )

beforeEach(() => {
  state.check = 'pending'
  state.choices = []
  state.menus = []
  state.chips = []
  state.opened = []
  state.openedMatch = []
  state.below = []
})

it('shows a path as plain code while the host is asked, and keeps it so when it opens nothing', () => {
  for (const check of ['pending', []] as FileLinkCheck[]) {
    state.check = check
    const html = render('code')
    expect(html).toBe('<code class="whitespace-nowrap">apps/server/src/telemetry/AnalyticsService.ts</code>')
    expect(html).not.toContain('<a')
    expect(html).not.toContain('<svg')
  }
  // A Markdown link to a path that is not there keeps only its words.
  state.check = []
  expect(render('text')).toBe('the service')
})

it('turns a path that resolves into a link with its file icon', () => {
  state.check = [match('apps/web/src/main.tsx', 'ramu')]
  const html = render('code', 'apps/web/src/main.tsx')
  expect(html).toContain('<a href="apps/web/src/main.tsx"')
  expect(html).toContain('<svg')
  expect(html).toContain('title="Open apps/web/src/main.tsx in editor"')
})

it('keeps every path a link when the host cannot check, or the text is not a reply', () => {
  state.check = 'unchecked'
  expect(render('code')).toContain('<a href=')
  state.check = []
  expect(render(undefined)).toContain('<a href=')
})

it('asks which file to open when a path matches more than one place, naming each repository', () => {
  state.check = [match('apps/mobile/README.md', 'ramu'), match('docs/mobile/README.md', 'site')]
  state.choices = [match('apps/mobile/README.md', 'ramu'), match('tmp/README.md')]
  const html = render('code', 'mobile/README.md')
  expect(html).toContain('title="mobile/README.md is in more than one place. Choose which to open."')
  const anchor = { tagName: 'A' }
  state.chips.at(-1)!.onOpen!({ preventDefault() {}, currentTarget: anchor } as never)
  expect(state.opened.at(-1)!.href).toBe('mobile/README.md')
  state.opened.at(-1)!.choose!(state.choices)
  expect(state.below).toEqual([anchor])
  const items = state.menus.at(-1)!.items
  expect(items.map((item) => item.key)).toEqual(['heading', 'ramu:apps/mobile/README.md', 'host-files:tmp/README.md'])
  const labels = items.slice(1).map((item) => renderToStaticMarkup(createElement('div', {}, item.label)))
  expect(labels[0]).toContain('ramu')
  expect(labels[1]).toContain('Outside this thread’s folders')
  items[2]!.onSelect!()
  expect(state.openedMatch).toEqual([match('tmp/README.md')])
})
