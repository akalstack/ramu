import { createServer, type Server, type ServerResponse } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BrowserViewerInput, readSettled, watchBrowserFrames } from '@ramu/shared/browserLiveViewer'
import { HostBrowser } from '../src/browser/hostBrowser'

const executable = process.env.RAMU_BROWSER_EXECUTABLE || chromium.executablePath()
const THREAD = 'thread'
const ME = 'local'
const RUN = 'run'

describe.skipIf(!existsSync(executable))('loading pages by hand', () => {
  let root: string
  let browser: HostBrowser
  let server: Server
  let port = 0
  let hits = 0
  let mode: 'plain' | 'hangs' | 'asks' = 'plain'
  const held = new Set<ServerResponse>()
  const start = async () => {
    server = createServer((request, response) => {
      if (request.url === '/never.js' || (mode === 'hangs' && request.url === '/silent')) return void held.add(response)
      if (request.url === '/') hits++
      response.setHeader('Content-Type', 'text/html')
        .end(`<!doctype html><title>${request.url}</title><style>body{margin:0}</style>
        <a href="/linked" style="display:block;height:200px">Link</a><input style="height:200px" oninput="document.title = value">
        ${mode === 'hangs' ? '<script src="/never.js"></script>' : ''}
        ${mode === 'asks' ? '<script>confirm("Sure?")</script>' : ''}`)
    })
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
    port = (server.address() as { port: number }).port
  }
  const stop = async () => {
    held.clear()
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
  const address = (path = '/') => `http://127.0.0.1:${port}${path}`
  const tabOf = (id: string) => browser.list(ME, THREAD).find((tab) => tab.id === id)!
  const reload = (id: string) => browser.history(ME, THREAD, id, 'reload')
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'ramu-reload-'))
    await start()
    browser = new HostBrowser(root, () => {})
    await browser.prepare()
  }, 60_000)
  afterAll(async () => {
    await browser?.close()
    await stop()
    await rm(root, { recursive: true, force: true })
  })
  const open = async () => {
    mode = 'plain'
    return (await browser.open(ME, THREAD, address())).tab.id
  }

  it('keeps the tab when the server is gone, and loads it again once the server is back', async () => {
    const id = await open()
    await stop()
    for (let i = 0; i < 2; i++)
      await expect(reload(id)).rejects.toThrow(`Nothing answers at 127.0.0.1:${port}. Is the server running?`)
    expect(tabOf(id)).toMatchObject({ url: address(), crashed: false })
    await start()
    const { loads } = tabOf(id)
    const before = hits
    await reload(id)
    expect(hits).toBe(before + 1)
    expect(tabOf(id).loads).toBeGreaterThan(loads!)
    expect((await browser.navigate(ME, THREAD, id, address('/two'))).title).toBe('/two')
    await browser.history(ME, THREAD, id, 'back')
    expect(tabOf(id).url).toBe(address())
  }, 30_000)

  it('shows no error to someone watching while a page reloads', async () => {
    const id = await open()
    const errors: string[] = []
    let ready = () => {}
    const shown = new Promise<void>((resolve) => (ready = resolve))
    const stopWatching = watchBrowserFrames({
      next: (after) => browser.nextFrame(ME, THREAD, id, after),
      fallback: () => browser.frame(ME, THREAD, id),
      show: () => ready(),
      ready: () => {},
      error: (message) => message && errors.push(message),
    })
    await shown
    for (let i = 0; i < 20; i++) await reload(id)
    stopWatching()
    expect(errors).toEqual([])
  }, 30_000)

  it('leaves no error behind while the page changes under everything a viewer asks', async () => {
    const id = await open()
    const errors: string[] = []
    const failed = (of: string) => (error: unknown) => void errors.push(`${of}: ${String(error)}`)
    let pictures = 0
    /** A person acts on a page they can see; Chromium drops a click on one it has not drawn yet. */
    const drawn = async () => {
      const before = pictures
      await expect.poll(() => pictures, { timeout: 5000 }).toBeGreaterThan(before)
    }
    const stopWatching = watchBrowserFrames({
      next: (after) => browser.nextFrame(ME, THREAD, id, after),
      fallback: () => browser.frame(ME, THREAD, id),
      show: () => void pictures++,
      ready: () => {},
      error: (message) => message && errors.push(`frame: ${message}`),
    })
    const viewer = new BrowserViewerInput(tabOf(id).generation, {
      send: (generation, input) => browser.input(ME, THREAD, id, generation, input),
      tab: async () => tabOf(id),
      resume: async () => browser.take(ME, THREAD, id),
    })
    let asking = true
    let title = ''
    const ask = async (of: string, call: () => unknown, pause = 10) => {
      while (asking) {
        await Promise.resolve().then(call).catch(failed(of))
        await new Promise((resolve) => setTimeout(resolve, pause))
      }
    }
    const beside = [
      ask('focus', () => browser.focus(ME, THREAD, id)),
      ask('probe', () => browser.probe(ME, THREAD, id, { x: 0.1, y: 0.1 })),
      ask('dialog', () => browser.dialog(ME, THREAD, id)),
      ask('read', async () => {
        title = (await readSettled(() => browser.read(ME, THREAD, id))).title
      }),
      ask('scroll', () => viewer.push({ kind: 'scroll', x: 0, y: 1, at: { x: 0.9, y: 0.9 } }), 150),
    ]
    for (let round = 0; round < 5; round++) {
      await browser.navigate(ME, THREAD, id, address('/start')).catch(failed('open'))
      await drawn()
      await viewer.push({ kind: 'click', x: 0.1, y: 0.05, button: 'left', clickCount: 1 }).catch(failed('click'))
      await expect.poll(() => tabOf(id).url).toBe(address('/linked'))
      for (const [move, path] of [
        ['reload', '/linked'],
        ['back', '/start'],
        ['forward', '/linked'],
      ] as const) {
        await browser.history(ME, THREAD, id, move).catch(failed(move))
        expect(tabOf(id).url).toBe(address(path))
      }
      await drawn()
      await viewer.push({ kind: 'click', x: 0.05, y: 0.4, button: 'left', clickCount: 1 }).catch(failed('focusing'))
      await viewer.push({ kind: 'text', text: 'typed' }).catch(failed('typing'))
      await expect.poll(() => title, { timeout: 5000 }).toBe('typed')
    }
    asking = false
    await Promise.all(beside)
    stopWatching()
    expect(errors).toEqual([])
  }, 40_000)

  it('is done with a page that is up but never finishes loading, and says when none came', async () => {
    const up = await open()
    const silent = await open()
    await browser.navigate(ME, THREAD, silent, address('/silent'))
    mode = 'hangs'
    await Promise.all([
      reload(up),
      expect(reload(silent)).rejects.toThrow('The page took too long to answer. Try again.'),
    ])
    mode = 'plain'
    await reload(silent)
    expect(tabOf(silent).title).toBe('/silent')
  }, 40_000)

  it('does not wait for a page that asks something, which the person can then answer', async () => {
    const id = await open()
    mode = 'asks'
    await reload(id)
    const dialog = browser.dialog(ME, THREAD, id)!
    expect(dialog.message).toBe('Sure?')
    await browser.answerDialog(ME, THREAD, id, dialog.id, true)
    mode = 'plain'
    await reload(id)
  }, 10_000)

  it('says nothing about a load that a later one replaced', async () => {
    const id = await open()
    await Promise.all([
      browser.navigate(ME, THREAD, id, address('/a')),
      browser.navigate(ME, THREAD, id, address('/b')),
    ])
    await expect.poll(() => tabOf(id).url).toBe(address('/b'))
  }, 10_000)

  it('opens a page that stopped working again on Reload, also for one an agent used before', async () => {
    const id = await open()
    browser.release(ME, THREAD, id, RUN)
    browser.take(ME, THREAD, id)
    // The page going away under the tab, as it does when Chromium closes it.
    const { contexts } = (browser as unknown as { factory: { contexts: Map<string, Promise<unknown>> } }).factory
    for (const context of contexts.values())
      for (const page of ((await context) as { pages(): { close(): Promise<void> }[] }).pages()) await page.close()
    await expect.poll(() => browser.list(ME, THREAD).some((tab) => tab.crashed)).toBe(true)
    const click = { kind: 'click', x: 0.5, y: 0.5, button: 'left', clickCount: 1 } as const
    await expect(browser.input(ME, THREAD, id, tabOf(id).generation, click)).rejects.toThrow(
      'This page stopped working. Reload it.',
    )
    await reload(id)
    expect(tabOf(id)).toMatchObject({ url: address(), crashed: false })
    // Someone who watched the page before sees the new one.
    expect(await browser.nextFrame(ME, THREAD, id, 500)).toMatchObject({ mimeType: 'image/jpeg' })
    await browser.input(ME, THREAD, id, tabOf(id).generation, click)
  }, 20_000)
})
