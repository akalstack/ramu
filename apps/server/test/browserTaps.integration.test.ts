import { createServer, type Server } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserHumanInput, BrowserLiveFrame } from '@ramu/shared/browserBridge'
import { HostBrowser } from '../src/browser/hostBrowser'

const executable = process.env.RAMU_BROWSER_EXECUTABLE || chromium.executablePath()
const THREAD = 'thread'
const PHONE = 'phone'
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Numbered targets that flow, so another page width puts most of them somewhere else. Each has a colour of its own. */
const COUNT = 343
const STEP = 36
const colour = (n: number) => [n % 7, Math.floor(n / 7) % 7, Math.floor(n / 49)].map((part) => 20 + part * STEP)
const GRID = `<!doctype html><title>Grid</title><style>
  body{margin:0;display:flex;flex-wrap:wrap;align-content:flex-start}
  input{width:100%;height:40px;box-sizing:border-box;border:0;background:#fff}
  button{flex:1 0 65px;height:44px;border:0;padding:0;margin:0;border-radius:0}
</style><input>${Array.from({ length: COUNT }, (_, n) => `<button style="background:rgb(${colour(n)})" data-n="${n}"></button>`).join('')}
<script>
  let moves = 0
  addEventListener('mousemove', () => moves++, true)
  addEventListener('click', (event) => {
    const n = event.target.dataset.n ?? event.target.tagName
    navigator.sendBeacon('/hit', JSON.stringify({ n, x: event.clientX, y: event.clientY, touch: event.pointerType }))
  }, true)
</script>`

type Hit = { n: string; x: number; y: number; touch: string }

describe.skipIf(!existsSync(executable))('taps on a real page', () => {
  let root: string
  let server: Server
  let browser: HostBrowser
  let url: string
  let eyes: Browser
  let canvas: Page
  let hits: Hit[] = []
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'ramu-taps-'))
    server = createServer((request, response) => {
      if (request.url !== '/hit') return response.setHeader('Content-Type', 'text/html').end(GRID)
      let body = ''
      request
        .on('data', (part) => (body += part))
        .on('end', () => {
          hits.push(JSON.parse(body) as Hit)
          response.end()
        })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    browser = new HostBrowser(root, () => {})
    await browser.prepare()
    browser.grant(PHONE, THREAD)
    eyes = await chromium.launch({ executablePath: executable })
    canvas = await eyes.newPage()
  }, 60_000)
  afterAll(async () => {
    await eyes?.close()
    await browser?.close()
    await new Promise((resolve) => server.close(resolve))
    await rm(root, { recursive: true, force: true })
  })

  /** A phone's viewer: it keeps the newest picture, as the person sees it. */
  class Viewer {
    frame!: BrowserLiveFrame
    generation = 0
    private stopped = false
    private watching: Promise<void>
    constructor(readonly tab: string) {
      this.watching = this.watch()
    }
    private async watch() {
      let after = 0
      while (!this.stopped) {
        const frame = await browser.nextFrame(PHONE, THREAD, this.tab, after).catch(() => null)
        if (frame) [this.frame, after] = [frame, frame.sequence]
        await pause(20)
      }
    }
    async shows(width: number, height: number) {
      await vi.waitFor(() => expect([this.frame?.width, this.frame?.height]).toEqual([width, height]), 5000)
      // The newest picture of that layout, painted to the end.
      await pause(250)
    }
    fit(width: number, height: number) {
      return browser.fit(PHONE, THREAD, this.tab, { width, height })
    }
    /** The number of the target drawn at a point of the picture, read from its pixels. */
    async drawnAt(x: number, y: number, frame = this.frame) {
      const [r, g, b] = await canvas.evaluate(
        async ([data, x, y]) => {
          const image = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${data}`)).blob())
          const surface = new OffscreenCanvas(image.width, image.height).getContext('2d')!
          surface.drawImage(image, 0, 0)
          return [...surface.getImageData(Math.floor(x * image.width), Math.floor(y * image.height), 1, 1).data]
        },
        [frame.data, x, y] as const,
      )
      const part = (value: number) => Math.round((value - 20) / STEP)
      return String(part(r!) + part(g!) * 7 + part(b!) * 49)
    }
    async tap(
      x: number,
      y: number,
      extra: Partial<Extract<BrowserHumanInput, { kind: 'click' }>> = {},
      frame = this.frame,
    ) {
      const drawn = await this.drawnAt(x, y, frame)
      hits = []
      this.generation = browser.list(PHONE, THREAD).find((tab) => tab.id === this.tab)!.generation
      await browser.input(PHONE, THREAD, this.tab, this.generation, {
        kind: 'click',
        x,
        y,
        button: 'left',
        clickCount: 1,
        ...(frame.page ? { on: frame.page } : {}),
        ...extra,
      })
      await pause(150)
      const [hit] = hits
      if (hit && process.env.RAMU_TAP_REPORT)
        console.info(
          `${expect.getState().currentTestName}: drawn ${drawn}, hit ${hit.n}, off by ${Math.round(hit.x - x * frame.width)}, ${Math.round(hit.y - y * frame.height)}`,
        )
      return { drawn, hit: hit?.n, touch: hit?.touch }
    }
    async close() {
      this.stopped = true
      browser.closeTab(PHONE, THREAD, this.tab)
      await this.watching
    }
  }
  /** Across the picture: the left, the middle and the right edge, where a wrong scale shows most. */
  const PLACES = [
    [0.08, 0.3],
    [0.46, 0.5],
    [0.72, 0.6],
    [0.95, 0.9],
  ] as const
  const allHit = async (viewer: Viewer, extra?: Partial<Extract<BrowserHumanInput, { kind: 'click' }>>) => {
    for (const [x, y] of PLACES) {
      const { drawn, hit } = await viewer.tap(x, y, extra)
      expect(hit, `at ${x}, ${y}`).toBe(drawn)
    }
  }
  const open = async () => {
    const { tab } = await browser.open(PHONE, THREAD, url)
    const viewer = new Viewer(tab.id)
    viewer.generation = tab.generation
    await viewer.shows(1024, 768)
    return viewer
  }
  let viewer: Viewer
  beforeEach(async () => {
    viewer = await open()
    return () => viewer.close()
  })

  it('hits what is drawn under the finger in the phone layout, with touch', async () => {
    await viewer.fit(390, 700)
    await viewer.shows(390, 700)
    await allHit(viewer, { touch: true })
    expect((await viewer.tap(0.5, 0.5, { touch: true })).touch).toBe('touch')
    expect((await viewer.tap(0.5, 0.5)).touch).toBe('mouse')
  })
  it('hits it in Desktop layout', () => allHit(viewer))
  it('hits it at another page zoom', async () => {
    await viewer.fit(390, 700)
    await browser.adjust(PHONE, THREAD, viewer.tab, { zoom: 1.5 })
    await viewer.shows(260, 467)
    await allHit(viewer, { touch: true })
    await browser.adjust(PHONE, THREAD, viewer.tab, { zoom: 0.75 })
    await viewer.shows(520, 933)
    await allHit(viewer, { touch: true })
  })
  it('fills the viewer and hits it as the keyboard opens and closes and the phone turns', async () => {
    for (const [width, height] of [
      [390, 700],
      [390, 388],
      [390, 700],
      [760, 330],
      [390, 700],
    ] as const) {
      await viewer.fit(width, height)
      await viewer.shows(width, height)
      await allHit(viewer, { touch: true })
    }
  })
  it('hits the target seen, or nothing, when the page is laid out again under the finger', async () => {
    let landed = 0
    const sizes = [
      [390, 700],
      [760, 330],
      [390, 388],
    ] as const
    for (const [width, height] of sizes)
      for (const [x, y] of PLACES) {
        await viewer.fit(1000, 700)
        await viewer.shows(1000, 700)
        const seen = viewer.frame
        const fitting = viewer.fit(width, height)
        await pause(landed % 3 === 0 ? 0 : 15)
        const { drawn, hit } = await viewer.tap(x, y, { touch: true }, seen)
        await fitting
        expect([drawn, undefined], `at ${x}, ${y} into ${width}x${height}`).toContain(hit)
        if (hit) landed++
      }
    expect(landed).toBeGreaterThan(0)
  }, 60_000)
  it('lays a free page out before its first tap, and gives it back when the phone goes', async () => {
    browser.release(PHONE, THREAD, viewer.tab)
    await vi.waitFor(() => expect(browser.list(PHONE, THREAD).find((tab) => tab.id === viewer.tab)?.free).toBe(true), {
      timeout: 20_000,
      interval: 200,
    })
    expect(await viewer.fit(390, 700)).toEqual({ fitted: true })
    await viewer.shows(390, 700)
    expect(browser.list(PHONE, THREAD).find((tab) => tab.id === viewer.tab)).toMatchObject({ free: true, fitted: true })
    await allHit(viewer, { touch: true })
    browser.disconnect(PHONE)
    await viewer.shows(1024, 768)
  }, 40_000)
  it('lays the page out inside the first tap when nothing did before, and presses what was seen', async () => {
    const seen = viewer.frame
    // The first targets stay near the top at any width; the last ones of the page do not.
    const { drawn, hit } = await viewer.tap(0.1, 0.09, { touch: true, fit: { width: 390, height: 700 } }, seen)
    expect(hit).toBe(drawn)
    await viewer.shows(390, 700)
    await allHit(viewer, { touch: true })
  })
  it('takes a still picture of the same layout the live one shows', async () => {
    await viewer.fit(390, 700)
    const still = await browser.frame(PHONE, THREAD, viewer.tab)
    expect(still).toMatchObject({ width: 390, height: 700, page: { width: 390, height: 700 } })
    expect(await viewer.drawnAt(0.46, 0.5, { ...still, sequence: 0 })).toBe('44')
  })
  it('hits a small target a finger only just missed, and leaves no pointer on the page', async () => {
    await viewer.fit(390, 700)
    await viewer.shows(390, 700)
    // In the field above the first target, by less than a fingertip: a field is a target of its own, so it wins.
    expect((await viewer.tap(0.5, 20 / 700, { touch: true })).hit).toBe('INPUT')
    expect(await browser.focus(PHONE, THREAD, viewer.tab)).toMatchObject({
      editable: true,
      kind: 'text',
      box: { x: 0, y: 0, width: 1 },
    })
  })
  it('says what a finger is about to press without pressing it', async () => {
    await viewer.fit(390, 700)
    await viewer.shows(390, 700)
    hits = []
    const on = viewer.frame.page!
    expect(await browser.probe(PHONE, THREAD, viewer.tab, { x: 0.5, y: 20 / 700, on })).toEqual({
      editable: true,
      kind: 'text',
    })
    expect(await browser.probe(PHONE, THREAD, viewer.tab, { x: 0.5, y: 0.5, on })).toEqual({ editable: false })
    expect(hits).toEqual([])
    expect(await browser.focus(PHONE, THREAD, viewer.tab)).toEqual({ editable: false })
  })
})
