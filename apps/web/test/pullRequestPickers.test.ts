import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { PullRequestCandidates } from '@ramu/shared/types'
import { PullRequestPickerField } from '../src/git/PullRequestPickers'

const state = vi.hoisted(() => ({ buttons: [] as ComponentProps<'button'>[] }))
vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  t: (text: string, values: Record<string, string> = {}) => text.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? ''),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'host', invoke: vi.fn() }) }))
vi.mock('../src/git/CommentAvatar', () => ({ CommentAvatar: () => null }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => vi.fn() }))
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: undefined }), useQueryClient: () => ({}) }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/dataQueries', () => ({ ipcQueryKeyOn: (...key: unknown[]) => key }))
vi.mock('@/components/desktop-button', () => ({
  Button: ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<'button'> & { variant?: string; size?: string }) => {
    state.buttons.push(props)
    return createElement('button', props)
  },
}))

beforeEach(() => {
  state.buttons = []
})

const candidates: PullRequestCandidates = {
  reviewers: [{ login: 'ana', name: 'Ana Lima' }],
  assignees: [],
  labels: [{ name: 'bug', color: 'd73a4a' }],
  milestones: [{ id: '3', title: 'v1.2' }],
  current: { reviewers: [], assignees: [], labels: [], milestone: null },
}

/** The chips' remove buttons, leaving out the field's own Change button. */
const removals = () => state.buttons.filter((button) => String(button['aria-label']).startsWith('Remove'))

const render = (kind: 'labels' | 'reviewers' | 'milestone', chosen: string[], onChange = vi.fn(), disabled = false) =>
  renderToStaticMarkup(
    createElement(PullRequestPickerField, {
      source: { taskId: 't', repoId: 'r', url: null },
      kind,
      candidates,
      chosen,
      disabled,
      open: false,
      onOpenChange: () => {},
      onChange,
    }),
  )

it('shows each choice as a chip in its colour that removes just that choice', () => {
  const onChange = vi.fn()
  const html = render('labels', ['bug', 'wip'], onChange)
  expect(html).toContain('background-color:#d73a4a')
  expect(html).toContain('wip')
  expect(removals().map((button) => button['aria-label'])).toEqual(['Remove bug', 'Remove wip'])
  removals()[1]!.onClick!({} as never)
  expect(onChange).toHaveBeenCalledWith(['bug'])
})

it('names a milestone by its title, says when nothing is chosen, and offers no removal when it cannot change', () => {
  expect(render('milestone', ['3'], vi.fn(), true)).toContain('v1.2')
  expect(removals()).toEqual([])
  expect(render('reviewers', [])).toContain('No reviewers')
})
