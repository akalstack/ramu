import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { pullRequestChipSource, threadChipSource } from '@ramu/shared/chat/linkChips'

type ChipProps = {
  chip: { kind: string; label: string }
  label?: unknown
  href?: string
  external?: boolean
  onOpen?: (event: { preventDefault(): void }) => void
}
const state = vi.hoisted(() => ({
  chips: [] as ChipProps[],
  tasks: new Set<string>(),
  opened: [] as string[],
  errors: [] as string[],
}))
vi.mock('../src/chat/ReferenceChipView', () => ({
  ReferenceChipView: (props: ChipProps) => {
    state.chips.push(props)
    return createElement('a', { href: props.href }, String(props.label ?? props.chip.label))
  },
}))
vi.mock('../src/composer/ComposerInput', () => ({ InlineChip: () => null }))
vi.mock('../src/chat/ChatMarkdown', () => ({ chatMarkdownComponents: {} }))
vi.mock('../src/chat/MarkdownText', async () => {
  const { default: Markdown } = await import('react-markdown')
  return { MarkdownText: ({ className: _class, ...props }: Record<string, unknown>) => createElement(Markdown, props) }
})
vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage() {} }))
vi.mock('../src/workspace/useOpenFileLink', () => ({ useOpenFileLink: () => vi.fn(), useOpenFileMatch: () => vi.fn() }))
vi.mock('../src/workspace/useFileLinkCheck', () => ({ useFileLinkCheck: () => 'unchecked' }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ task: (id: string) => (state.tasks.has(id) ? { id, title: 'Fix login' } : undefined) }),
}))
vi.mock('../src/navigation/openThread', () => ({ openThread: (_ws: unknown, id: string) => state.opened.push(id) }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: (text: string) => state.errors.push(text) }))
import { ChatLink, ReferenceText } from '../src/chat/ChatReferences'

beforeEach(() => {
  state.chips = []
  state.tasks = new Set(['task-1'])
  state.opened = []
  state.errors = []
})

const thread = threadChipSource('Fix login', 'task-1')
const pull = pullRequestChipSource({ number: 12, title: 'Add login', url: 'https://github.com/acme/app/pull/12' })

it('draws a thread and a pull request in a sent message as chips that open them', () => {
  const html = renderToStaticMarkup(createElement(ReferenceText, { text: `See ${thread} and ${pull} today` }))
  expect(html).toContain('today')
  expect(html).not.toContain('ramu-thread:task-1)')
  const [threadChip, pullChip] = state.chips
  expect(threadChip).toMatchObject({ chip: { kind: 'thread', label: 'Fix login' }, href: 'ramu-thread:task-1' })
  // A pull request opens as any clicked web link does, in Ramu's own view when the host lists it.
  expect(pullChip).toMatchObject({
    chip: { kind: 'pull-request', label: '#12 Add login' },
    href: 'https://github.com/acme/app/pull/12',
    external: true,
  })
  const preventDefault = vi.fn()
  threadChip!.onOpen!({ preventDefault })
  expect(preventDefault).toHaveBeenCalled()
  expect(state.opened).toEqual(['task-1'])
})

it('says a thread that is gone cannot open, and opens a whole-thread link an agent wrote', () => {
  renderToStaticMarkup(createElement(ChatLink, { href: 'ramu-thread:gone', children: 'Old work' }))
  state.chips[0]!.onOpen!({ preventDefault() {} })
  expect(state.opened).toEqual([])
  expect(state.errors).toEqual(['This thread is no longer available.'])
  renderToStaticMarkup(createElement(ChatLink, { href: 'ramu-thread:task-1', children: 'Fix login' }))
  expect(state.chips[1]).toMatchObject({ chip: { kind: 'thread' }, label: 'Fix login' })
  state.chips[1]!.onOpen!({ preventDefault() {} })
  expect(state.opened).toEqual(['task-1'])
})
