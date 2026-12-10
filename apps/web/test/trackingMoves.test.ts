import { createElement, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { GitStatus } from '@ramu/shared/types'
import { expect, it, vi } from 'vitest'
import { Button } from '../src/components/desktop-button'
import { TrackingLine } from '../src/sidebar/scm/BranchSection'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({}) }))
vi.mock('../src/git/GitControls', () => ({ BranchPicker: () => null }))

const status = (patch: Partial<GitStatus>) =>
  ({
    branch: 'main',
    remote: 'origin',
    upstream: 'origin/main',
    ahead: 0,
    behind: 0,
    entries: [],
    ...patch,
  }) as GitStatus

const props = (patch: Partial<GitStatus>, extra: Partial<ComponentProps<typeof TrackingLine>> = {}) => ({
  status: status(patch),
  busy: false,
  running: null,
  onPull: vi.fn(),
  onPush: vi.fn(),
  ...extra,
})

const buttons = (node: ReactNode): ReactElement<Record<string, unknown>>[] => {
  if (!isValidElement<Record<string, unknown>>(node)) return []
  const own = node.type === Button ? [node] : []
  return [...own, ...[node.props.children].flat(Infinity).flatMap((child) => buttons(child as ReactNode))]
}

it('pulls incoming and pushes outgoing commits from their own buttons', () => {
  const input = props({ ahead: 2, behind: 1 })
  const [pull, push] = buttons(TrackingLine(input))
  expect(pull?.props['aria-label']).toBe('Pull 1 commit')
  expect(push?.props['aria-label']).toBe('Push 2 commits')
  ;(pull!.props.onClick as () => void)()
  expect(input.onPull).toHaveBeenCalledOnce()
  expect(input.onPush).not.toHaveBeenCalled()
  ;(push!.props.onClick as () => void)()
  expect(input.onPush).toHaveBeenCalledOnce()
})

it('shows no button for a direction with nothing to move', () => {
  expect(buttons(TrackingLine(props({ ahead: 3 }))).map((b) => b.props['aria-label'])).toEqual(['Push 3 commits'])
  const synced = renderToStaticMarkup(createElement(TrackingLine, props({})))
  expect(synced).toContain('Up to date')
  expect(synced).not.toContain('<button')
})

it('holds both buttons while one runs or other Git work is busy, and says why during a merge', () => {
  for (const extra of [{ running: 'push' as const }, { busy: true }]) {
    for (const button of buttons(TrackingLine(props({ ahead: 1, behind: 1 }, extra))))
      expect(button.props.disabled).toBe(true)
  }
  const running = buttons(TrackingLine(props({ ahead: 1, behind: 1 }, { running: 'push' })))
  expect(running.map((b) => b.props['aria-busy'])).toEqual([undefined, true])
  const merging = buttons(TrackingLine(props({ ahead: 1, behind: 1, operation: 'merge' })))
  expect(merging.every((b) => b.props.disabled && b.props.title === 'Finish the merge in progress first')).toBe(true)
})
