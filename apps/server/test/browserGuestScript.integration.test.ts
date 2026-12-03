import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { expect, it } from 'vitest'
import type { BrowserPageSnapshot, BrowserScreenshot } from '@ramu/shared/browserBridge'
import { HostBrowser } from '../src/browser/hostBrowser'

const executable = process.env.RAMU_BROWSER_EXECUTABLE || chromium.executablePath()

it.skipIf(!existsSync(executable))(
  'drives real SPAs across continuous DOM mutations, inner scrollers, shadow DOM, iframes, rich text, and large viewports',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'ramu-guest-script-'))
    const server = createServer((request, response) => {
      response.setHeader('Content-Type', 'text/html')
      if (request.url === '/frame') {
        response.end(`<body>
          <button id="frame-btn" onclick="document.getElementById('fout').textContent='frame-clicked'">Inside Frame</button>
          <span id="fout">frame-idle</span>
        </body>`)
        return
      }
      response.end(`<html style="height:100%;overflow:hidden"><body style="margin:0;height:100%;overflow:hidden">
        <div id="ticks" data-tick="0">tick-0</div>
        <div tabindex="-1" id="nonfocus">Card Only</div>
        <div id="scroller" style="height:120px;overflow:auto;position:relative">
          <div style="height:900px;padding-top:10px">
            <button id="act" onclick="out.textContent='acted'">Action</button>
            <button id="detach" onclick="this.remove()">Detach Me</button>
            <button id="coverable">Target</button>
            <button id="overlay-toggle" onclick="cover.style.display='block'">Show Cover</button>
            <button id="dis" disabled>Disabled Btn</button>
            <input id="chk" type="checkbox" checked aria-label="Agree Checkbox">
            <details open><summary>Details Summary</summary></details>
            <input id="num" type="number" aria-label="Quantity">
            <input id="pwd" type="password" value="s3cr3t" aria-label="Password Box">
            <button id="focus-pwd" onclick="pwd.focus()">Focus Pwd</button>
            <div id="rich" contenteditable="true" aria-label="Rich Editor" style="min-height:24px;border:1px solid #999">old</div>
            <div id="host"></div>
            <iframe id="fr" src="/frame" style="width:300px;height:60px;border:0"></iframe>
            <div id="cover" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,0.4);z-index:99"></div>
            <div id="out">idle</div>
          </div>
        </div>
        <script>
          const shadow = host.attachShadow({ mode: 'open' })
          shadow.innerHTML = '<button id="sbtn">Shadow Hit</button>'
          shadow.getElementById('sbtn').addEventListener('click', () => { out.textContent = 'shadow-clicked' })
          let n = 0
          setInterval(() => {
            n++
            ticks.setAttribute('data-tick', String(n))
            ticks.textContent = 'tick-' + n
          }, 20)
        </script>
      </body></html>`)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const browser = new HostBrowser(root, () => {})
    const req = <T = unknown>(command: Parameters<HostBrowser['request']>[2]) =>
      browser.request('thread', 'run', command) as Promise<T>
    try {
      await browser.prepare()
      const port = (server.address() as { port: number }).port
      const { tab } = (await req<{ tab: { id: string } }>({ kind: 'open', url: `http://127.0.0.1:${port}` }))!
      const tabId = tab.id

      // 1. Page scroll works immediately without snapshot and scrolls the inner SPA container.
      const scrolled = await req<{ ok: boolean; scroll?: { y: number; maxY: number } }>({
        kind: 'scroll',
        tabId,
        x: 0,
        y: 250,
      })
      expect(scrolled.ok).toBe(true)
      expect(scrolled.scroll?.y).toBeGreaterThan(0)
      expect(scrolled.scroll?.maxY).toBeGreaterThan(500)

      // 2. Scroll back up and inspect; verify [tabindex=-1] omitted, secret value absent, ARIA/states, shadow & iframe.
      await req({ kind: 'scroll', tabId, x: 0, y: -300 })
      const snap = await req<BrowserPageSnapshot>({ kind: 'snapshot', tabId })
      expect(snap.elements.some((el) => el.name.includes('Card Only'))).toBe(false)
      expect(JSON.stringify(snap)).not.toContain('s3cr3t')
      const refOf = (label: string) => snap.elements.find((el) => el.name.includes(label))!
      expect(refOf('Disabled Btn').disabled).toBe(true)
      expect(refOf('Agree Checkbox').checked).toBe(true)
      expect(refOf('Details Summary').expanded).toBe(true)
      expect(refOf('Shadow Hit')).toBeDefined()
      expect(refOf('Inside Frame')).toBeDefined()

      // Wait long enough for several DOM mutation ticks before acting with the SAME snapshot.
      await new Promise((resolve) => setTimeout(resolve, 90))

      // 3. Act across shadow DOM, same-origin iframe, number input, contenteditable, and viewer read using same snapshot!
      expect(await req({ kind: 'click', tabId, snapshot: snap.snapshot, ref: refOf('Action').ref })).toEqual({
        ok: true,
      })
      expect((await browser.read('local', 'thread', tabId)).text).toContain('acted')

      expect(await req({ kind: 'click', tabId, snapshot: snap.snapshot, ref: refOf('Shadow Hit').ref })).toEqual({
        ok: true,
      })
      expect((await browser.read('local', 'thread', tabId)).text).toContain('shadow-clicked')

      expect(await req({ kind: 'click', tabId, snapshot: snap.snapshot, ref: refOf('Inside Frame').ref })).toEqual({
        ok: true,
      })
      expect((await browser.read('local', 'thread', tabId)).text).toContain('frame-clicked')

      expect(
        await req({
          kind: 'type',
          tabId,
          snapshot: snap.snapshot,
          ref: refOf('Quantity').ref,
          text: '42',
          submit: false,
        }),
      ).toEqual({ ok: true })
      expect(
        await req({
          kind: 'type',
          tabId,
          snapshot: snap.snapshot,
          ref: refOf('Quantity').ref,
          text: '5',
          submit: false,
          clear: false,
        }),
      ).toEqual({ ok: true })

      // Focused press without ref works on non-password input; refuses when password input has focus (or with ref).
      expect(await req({ kind: 'press', tabId, key: 'Escape', shift: false })).toEqual({ ok: true })
      expect(await req({ kind: 'click', tabId, snapshot: snap.snapshot, ref: refOf('Focus Pwd').ref })).toEqual({
        ok: true,
      })
      expect(await req({ kind: 'press', tabId, key: 'Enter', shift: false })).toMatchObject({
        ok: false,
        reason: expect.stringMatching(/password/),
      })
      expect(
        await req({
          kind: 'type',
          tabId,
          snapshot: snap.snapshot,
          ref: refOf('Password Box').ref,
          text: 'x',
          submit: false,
        }),
      ).toMatchObject({ ok: false, reason: expect.stringMatching(/password/) })
      expect(
        await req({
          kind: 'press',
          tabId,
          snapshot: snap.snapshot,
          ref: refOf('Password Box').ref,
          key: 'Enter',
          shift: false,
        }),
      ).toMatchObject({ ok: false, reason: expect.stringMatching(/password/) })

      // Rich contenteditable typing replaces by default and appends with clear=false.
      expect(
        await req({
          kind: 'type',
          tabId,
          snapshot: snap.snapshot,
          ref: refOf('Rich Editor').ref,
          text: 'hello',
          submit: false,
        }),
      ).toEqual({ ok: true })
      expect(
        await req({
          kind: 'type',
          tabId,
          snapshot: snap.snapshot,
          ref: refOf('Rich Editor').ref,
          text: ' world',
          submit: false,
          clear: false,
        }),
      ).toEqual({ ok: true })
      expect((await browser.read('local', 'thread', tabId)).text).toContain('hello world')

      // Disabled, detached, and covered element guards still enforce safety.
      expect(
        await req({ kind: 'click', tabId, snapshot: snap.snapshot, ref: refOf('Disabled Btn').ref }),
      ).toMatchObject({ ok: false, reason: expect.stringMatching(/disabled/) })
      expect(await req({ kind: 'click', tabId, snapshot: snap.snapshot, ref: refOf('Detach Me').ref })).toEqual({
        ok: true,
      })
      expect(await req({ kind: 'click', tabId, snapshot: snap.snapshot, ref: refOf('Detach Me').ref })).toMatchObject({
        ok: false,
        reason: expect.stringMatching(/no longer visible/),
      })
      await req({ kind: 'click', tabId, snapshot: snap.snapshot, ref: refOf('Show Cover').ref })
      expect(await req({ kind: 'click', tabId, snapshot: snap.snapshot, ref: refOf('Target').ref })).toMatchObject({
        ok: false,
        reason: expect.stringMatching(/covers/),
      })

      // 4. Screenshots handle viewports larger than 1920 cleanly.
      await req({ kind: 'resize', tabId, viewport: { width: 2400, height: 1600, mobile: false } })
      const shot = await req<BrowserScreenshot>({ kind: 'screenshot', tabId })
      expect(shot.width).toBeLessThanOrEqual(1920)
      expect(shot.height).toBeLessThanOrEqual(1920)
      expect(shot.data.length).toBeLessThanOrEqual(180_000)
    } finally {
      await browser.close()
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
      await rm(root, { recursive: true, force: true })
    }
  },
  60_000,
)
