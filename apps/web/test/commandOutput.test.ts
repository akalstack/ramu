import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'

const host = vi.hoisted(() => ({
  offline: false,
  read: { output: null, truncated: false, problem: null } as {
    output: string | null
    truncated: boolean
    problem: string | null
  },
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ invoke: vi.fn() }),
  useHostConnection: () => ({ offline: host.offline, name: 'Host' }),
}))
vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage: () => 'en' }))
vi.mock('@ramu/shared/chat/commandRead', async () => ({
  ...(await vi.importActual<typeof import('@ramu/shared/chat/commandRead')>('@ramu/shared/chat/commandRead')),
  get NO_COMMAND_READ() {
    return host.read
  },
}))
import { CommandOutput, CommandThread } from '../src/chat/CommandOutput'

const draw = (running = false, session: string | null = 's') =>
  renderToStaticMarkup(
    createElement(
      CommandThread.Provider,
      { value: session },
      createElement(CommandOutput, { commandId: 'b1', running }),
    ),
  )

beforeEach(() => {
  host.offline = false
  host.read = { output: null, truncated: false, problem: null }
})

it('shows what a command printed, and says when earlier output is left out', () => {
  expect(draw()).toContain('Loading output…')
  host.read = { output: 'one <two>', truncated: true, problem: null }
  const html = draw()
  expect(html).toContain('one &lt;two&gt;')
  expect(html).toContain('Earlier output is left out')
  host.read = { output: '', truncated: false, problem: null }
  expect(draw()).toContain('No output')
  expect(draw(true)).toContain('No output to show yet.')
})

it('says why there is no output, keeps what was read, and offers a retry only when one can help', () => {
  host.read = { output: 'kept', truncated: false, problem: 'failed' }
  expect(draw()).toContain('kept')
  expect(draw()).toContain('Try again')
  host.offline = true
  expect(draw()).toContain('kept')
  expect(draw()).toContain('Reconnect')
  expect(draw()).not.toContain('Try again')
  host.offline = false
  host.read = { output: null, truncated: false, problem: 'unsupported' }
  expect(draw()).toContain('Update Ramu on this host')
  expect(draw()).not.toContain('Try again')
})

it('shows nothing where there is no thread to ask about', () => {
  expect(draw(true, null)).toBe('')
})
