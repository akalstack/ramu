import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { OPEN_AGAIN_URL, recoverPage } from '../src/main/pageRecovery'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function setup(options: { url?: string } = {}) {
  const listeners: Record<string, (event: never, detail: never) => void> = {}
  const reload = vi.fn()
  const window = {
    destroyed: false,
    isDestroyed(): boolean {
      return this.destroyed
    },
    webContents: {
      getURL: () => options.url ?? 'file:///app/index.html',
      reload,
      on: (event: string, listener: (event: never, detail: never) => void) => (listeners[event] = listener),
    },
  }
  const load = vi.fn()
  const showStopped = vi.fn()
  recoverPage(window, { load, showStopped })
  const crash = async (reason = 'crashed') => {
    listeners['render-process-gone']!({} as never, { reason } as never)
    await vi.advanceTimersByTimeAsync(1)
  }
  const navigate = (url: string) => {
    const preventDefault = vi.fn()
    listeners['will-navigate']!({ preventDefault } as never, url as never)
    return preventDefault
  }
  return { window, load, showStopped, crash, navigate, reload }
}

it('loads the page again after its process stops, however it stopped', async () => {
  const { crash, reload, showStopped } = setup()
  await crash('crashed')
  await crash('oom')
  expect(reload).toHaveBeenCalledTimes(2)
  expect(showStopped).not.toHaveBeenCalled()
})

it('loads the page from the start when it had no address yet', async () => {
  const { crash, reload, load } = setup({ url: '' })
  await crash()
  expect(load).toHaveBeenCalledOnce()
  expect(reload).not.toHaveBeenCalled()
})

it('leaves a page that ended on purpose, and a window that is closed', async () => {
  const { window, crash, reload } = setup()
  await crash('clean-exit')
  window.destroyed = true
  await crash()
  expect(reload).not.toHaveBeenCalled()
})

it('shows the plain page at the third stop in a short time, and counts anew from there', async () => {
  const { crash, reload, showStopped } = setup()
  for (let i = 0; i < 3; i++) await crash()
  expect(showStopped).toHaveBeenCalledOnce()
  expect(reload).toHaveBeenCalledTimes(2)
  await crash()
  expect(showStopped).toHaveBeenCalledOnce()
  expect(reload).toHaveBeenCalledTimes(3)
})

it('opens the window’s own page from the plain page’s button, and leaves other links alone', () => {
  const { navigate, load } = setup()
  expect(navigate('https://example.com/')).not.toHaveBeenCalled()
  expect(load).not.toHaveBeenCalled()
  expect(navigate(OPEN_AGAIN_URL)).toHaveBeenCalledOnce()
  expect(load).toHaveBeenCalledOnce()
})

it('keeps loading a page whose stops are minutes apart', async () => {
  const { crash, reload, showStopped } = setup()
  for (let i = 0; i < 6; i++) {
    await crash()
    await vi.advanceTimersByTimeAsync(3 * 60_000)
  }
  expect(reload).toHaveBeenCalledTimes(6)
  expect(showStopped).not.toHaveBeenCalled()
})
