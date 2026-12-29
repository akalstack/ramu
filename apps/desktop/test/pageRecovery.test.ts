import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { OPEN_AGAIN_URL, recoverPage, stopConditions, unexpectedStop } from '../src/main/pageRecovery'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function setup(options: { url?: string } = {}) {
  const listeners: Record<string, (...details: never[]) => void> = {}
  const reload = vi.fn()
  const stop = vi.fn()
  const failed = vi.fn()
  const window = {
    destroyed: false,
    isDestroyed(): boolean {
      return this.destroyed
    },
    webContents: {
      getURL: () => options.url ?? 'file:///app/index.html',
      reload,
      stop,
      on: (event: string, listener: (...details: never[]) => void) => (listeners[event] = listener),
    },
  }
  const load = vi.fn()
  const showStopped = vi.fn()
  recoverPage(window, { load, showStopped, failed })
  const crash = async (reason = 'crashed') => {
    listeners['render-process-gone']!({} as never, { reason } as never)
    await vi.advanceTimersByTimeAsync(1)
  }
  const navigate = (url: string) => {
    const preventDefault = vi.fn()
    listeners['will-navigate']!({ preventDefault } as never, url as never)
    return preventDefault
  }
  const startLoad = (isMainFrame = true) =>
    listeners['did-start-navigation']!({ isMainFrame, isSameDocument: false } as never)
  const shown = () => listeners['did-navigate']!()
  const fail = async (code = -6, isMainFrame = true) => {
    listeners['did-fail-load']!({} as never, code as never, 'ERR' as never, '' as never, isMainFrame as never)
    await vi.advanceTimersByTimeAsync(1)
  }
  return { startLoad, shown, fail, stop, failed, window, load, showStopped, crash, navigate, reload }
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

it('loads a page that could not be loaded again, then lets the person decide', async () => {
  const { fail, load, showStopped, failed } = setup()
  await fail()
  await fail()
  expect(load).toHaveBeenCalledTimes(2)
  expect(failed).toHaveBeenLastCalledWith('A window could not load its page: ERR (-6)')
  await fail()
  expect(load).toHaveBeenCalledTimes(2)
  expect(showStopped).toHaveBeenCalledOnce()
})

it('leaves a load alone that another one replaced, or that was of a frame in the page', async () => {
  const { fail, load, failed } = setup()
  await fail(-3)
  await fail(-6, false)
  expect(load).not.toHaveBeenCalled()
  expect(failed).not.toHaveBeenCalled()
})

it('starts a load over that never begins to show, and no other', async () => {
  const { startLoad, shown, load, stop } = setup()
  startLoad()
  shown()
  startLoad(false)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(load).not.toHaveBeenCalled()
  startLoad()
  await vi.advanceTimersByTimeAsync(20_001)
  expect(stop).toHaveBeenCalledOnce()
  expect(load).toHaveBeenCalledOnce()
})

it('notes what the computer was like, without anything of the person’s', () => {
  const at = { startedMs: 600_000, freeBytes: 1.5 * 1024 ** 3, totalBytes: 16 * 1024 ** 3 }
  expect(stopConditions({ ...at, wokeMs: 120_000 })).toBe(
    'Ramu had been open for 10 min\nThe computer had been awake for 2 min\n1.5 GB of 16.0 GB memory was free',
  )
  expect(stopConditions({ ...at, wokeMs: null })).toContain('had not slept since then')
})

it('keeps an unexpected kill for the problem log, and leaves out one that is part of quitting', async () => {
  let quitting = false
  const asked = () => quitting
  const wait = vi.fn(async () => {})
  expect(await unexpectedStop('killed', asked, wait)).toBe(true)
  expect(wait).toHaveBeenCalledOnce()
  // The page and the app are ended at once, and the app says so a moment after the page is gone.
  expect(await unexpectedStop('killed', asked, async () => void (quitting = true))).toBe(false)
  expect(await unexpectedStop('killed', asked, wait)).toBe(false)
  // A page that crashes as Ramu quits is still a crash.
  expect(await unexpectedStop('crashed', asked, wait)).toBe(true)
  expect(await unexpectedStop('oom', asked, wait)).toBe(true)
  expect(await unexpectedStop('clean-exit', () => false, wait)).toBe(false)
})
