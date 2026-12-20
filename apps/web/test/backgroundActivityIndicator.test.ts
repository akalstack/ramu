import { cloneElement, createElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { translate } from '@ramu/shared/i18n'
import { BackgroundActivityIndicator } from '../src/chat/BackgroundActivity'

const state = vi.hoisted(() => ({
  buttons: [] as { children?: ReactNode; onClick?: () => void; 'aria-label'?: string }[],
  invoke: vi.fn(async () => {}),
  rejected: false,
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (s: string, values?: Record<string, string | number>) => translate('en', s, values),
}))
vi.mock('../src/ipc', () => ({ ramu: {} }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'host', invoke: state.invoke }) }))
vi.mock('../src/workspace/workspaceLifetime', () => ({ workspaceVisible: () => true, onWorkspaceVisibility: vi.fn() }))
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: vi.fn() }))
vi.mock('../src/workspace/computers', () => ({
  useComputers: () => ({ computers: [{ id: 'host', status: state.rejected ? 'rejected' : 'connected' }] }),
}))
vi.mock('../src/chat/notificationCenter', () => ({ useStatusPanel: () => () => {} }))
vi.mock('../src/components/desktop-button', () => ({
  Button: (props: (typeof state.buttons)[number]) => {
    state.buttons.push(props)
    return createElement('button', { 'aria-label': props['aria-label'], onClick: props.onClick }, props.children)
  },
}))
// Render portal contents on the server so the section labels and existing actions are observable.
vi.mock('../src/components/ui/popover', () => ({
  Popover: ({ children }: { children: ReactNode }) => children,
  PopoverContent: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  PopoverHeader: ({ children }: { children: ReactNode }) => createElement('header', null, children),
  PopoverTitle: ({ children }: { children: ReactNode }) => createElement('h2', null, children),
  PopoverTrigger: ({ render, ...props }: { render: ReactElement }) => cloneElement(render, props),
}))
const job = { id: 'update', label: 'Updating CLI', detail: 'antigravity', cancellable: true }
const render = (items = [job], connected = true, onStop = vi.fn(async () => {})) =>
  renderToStaticMarkup(createElement(BackgroundActivityIndicator, { items, connected, onStop }))
const trigger = (html: string, label: string) =>
  html.match(new RegExp(`<button aria-label="${label}"[^>]*>(.*?)</button>`, 's'))?.[1]
beforeEach(() => {
  state.buttons = []
  state.rejected = false
  vi.clearAllMocks()
})

it('names a single running job and lists it under Running, with no notification list', () => {
  const html = render()
  expect(trigger(html, 'Background activity')).toContain('Updating CLI')
  expect(html).toContain('aria-label="Running"')
  expect(html).not.toContain('Notifications')
  expect(html).not.toContain('Clear all')
})
it('collapses multiple jobs to a count', () => {
  const html = render([job, { ...job, id: 'other' }])
  expect(trigger(html, 'Background activity')).toContain('2 running')
})
it('leaves a downloading app update to its own status-bar button and keeps it in the panel', () => {
  const html = render([{ ...job, id: 'app-update', label: 'Downloading app update' }])
  expect(trigger(html, 'Background activity')).toBeUndefined()
  expect(html).toContain('Downloading app update')
})
it('keeps pinned icons between the running label and the panel trigger', () => {
  const html = renderToStaticMarkup(
    createElement(BackgroundActivityIndicator, { items: [job], pinned: createElement('i', { id: 'pinned' }) }),
  )
  const label = html.indexOf('aria-label="Background activity"')
  const pin = html.indexOf('id="pinned"')
  expect(label).toBeLessThan(pin)
  expect(pin).toBeLessThan(html.indexOf('aria-label="Background tasks"'))
})
it('hides the task trigger while idle and keeps a useful empty state', () => {
  const html = render([])
  expect(trigger(html, 'Background activity')).toBeUndefined()
  expect(html).toContain('You are all caught up')
  expect(html).toContain('Background tasks will appear here.')
})
it('keeps the connection warning visible when the host is unreachable', () => {
  state.rejected = true
  const html = render([job], false)
  expect(html).toContain('Pair again')
  expect(html).not.toContain('Updating CLI')
})
it('offers Stop only for cancellable jobs and routes it to that job', async () => {
  const stop = vi.fn(async () => {})
  render([job, { ...job, id: 'git', label: 'Pushing repository changes', cancellable: false }], true, stop)
  expect(state.buttons.find((b) => b['aria-label'] === 'Stop Pushing repository changes')).toBeUndefined()
  state.buttons.find((b) => b['aria-label'] === 'Stop Updating CLI')!.onClick!()
  expect(stop).toHaveBeenCalledWith('update')
})
