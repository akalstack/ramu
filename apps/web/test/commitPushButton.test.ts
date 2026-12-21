// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SplitButton } from '../src/components/split-button'
import { CommitPushButton } from '../src/git/CommitPushButton'

const state = vi.hoisted(() => ({ changes: 3, busy: false, support: true, run: vi.fn() }))
vi.mock('../src/ipc', () => ({ bridge: {}, invoke: vi.fn(), ramu: {} }))
vi.mock('../src/commands', () => ({ formatKeys: () => '⌘⌥P' }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke: vi.fn() }) }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ bindings: { t: [{ repoId: 'r' }] } }) }))
vi.mock('../src/git/useGitChangeCount', () => ({ useGitChangeCount: () => state.changes }))
vi.mock('../src/git/gitBusy', () => ({ useAnyGitBusy: () => state.busy }))
vi.mock('../src/git/usePullRequestSupport', () => ({ useAnyPullRequestSupport: () => state.support }))
vi.mock('../src/git/commitShortcut', () => ({ commitAndPush: state.run }))

beforeEach(() => {
  Object.assign(state, { changes: 3, busy: false, support: true })
  state.run.mockReset().mockResolvedValue(undefined)
})
afterEach(cleanup)

const show = () => render(createElement(CommitPushButton, { taskId: 't', summary: true }))
const main = () => screen.getByRole('button', { name: 'Commit & Push' })
const arrow = () => screen.queryByRole('button', { name: 'More commit actions' })

it('is a row whose action fills it, with the arrow a part of its own at the end', () => {
  show()
  expect(main().className).toContain('flex-1')
  expect(main().title).toBe('Commit & Push (⌘⌥P)')
  expect(main().parentElement!.lastElementChild).toBe(arrow())
  fireEvent.click(main())
  expect(state.run).toHaveBeenCalledExactlyOnceWith(expect.anything(), 't', false, expect.anything())
})

it('offers only what differs from the main part in its menu', async () => {
  show()
  fireEvent.click(arrow()!)
  await screen.findByRole('menu')
  const items = screen.getAllByRole('menuitem')
  expect(items.map((item) => item.textContent)).toEqual(['Commit, Push & PR'])
  fireEvent.click(items[0]!)
  expect(state.run).toHaveBeenCalledExactlyOnceWith(expect.anything(), 't', true, expect.anything())
})

it('spins in place while Git works, and neither part can be pressed', () => {
  show()
  const icons = main().querySelectorAll('svg').length
  cleanup()
  state.busy = true
  show()
  expect(main().textContent).toBe('Commit & Push')
  expect(main().querySelectorAll('svg')).toHaveLength(icons)
  expect(main().querySelector('.animate-spin')).not.toBeNull()
  expect(main().hasAttribute('data-disabled')).toBe(true)
  expect(arrow()!.hasAttribute('disabled')).toBe(true)
  fireEvent.click(main())
  expect(state.run).not.toHaveBeenCalled()
})

it('is one plain row without pull request support', () => {
  state.support = false
  show()
  expect(screen.getAllByRole('button')).toEqual([main()])
})

it('is not drawn with nothing to commit', () => {
  state.changes = 0
  show()
  expect(screen.queryByRole('button')).toBeNull()
})

it('keeps the other ways open while only the usual one is unavailable', () => {
  render(
    createElement(SplitButton, {
      disabled: true,
      onClick: vi.fn(),
      menuLabel: 'More ways to start',
      items: [{ key: 'copy', label: 'Copy' }],
      children: 'Start thread',
    }),
  )
  expect(screen.getByRole('button', { name: 'Start thread' }).hasAttribute('disabled')).toBe(true)
  expect(screen.getByRole('button', { name: 'More ways to start' }).hasAttribute('disabled')).toBe(false)
})
