/* global document, window, parent, getComputedStyle, innerWidth */
// One startup check for the built desktop app; no UI workflow suite.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron as electron } from 'playwright-core'

const root = resolve(import.meta.dirname, '../..')
const output = join(root, 'output/desktop-smoke')

/**
 * The controls in the window's top rows, or in `bar` alone, that a mouse cannot press. Electron builds one drag
 * shape from every mounted element in document order, by place on screen: a later `drag` area takes a control's clicks
 * whatever its z-index, also from a view that is hidden but still mounted. Clicks sent by the test skip drag areas, so
 * they can't tell.
 */
function blockedTopControls(bar) {
  // The title bar, and the panel's row that stands under it while the panel is maximized.
  const TOP_ROWS = 88
  const regions = [...document.querySelectorAll('*')].flatMap((element) => {
    const style = getComputedStyle(element)
    const region = element.hasAttribute('data-window-drag') ? 'drag' : style.getPropertyValue('app-region')
    if ((region !== 'drag' && region !== 'no-drag') || style.visibility !== 'visible') return []
    const box = element.getBoundingClientRect()
    return box.width && box.height ? [{ region, box }] : []
  })
  if (!regions.some(({ region }) => region === 'drag')) return ['no drag area found']
  const within = bar ? document.querySelector(bar) : document
  if (!within) return [`${bar} is not on screen`]
  return [...within.querySelectorAll('button, a, input, [role="tab"], [role="button"]')].flatMap((control) => {
    if (!control.checkVisibility({ visibilityProperty: true })) return []
    const box = control.getBoundingClientRect()
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    if (box.top < 0 || box.top >= TOP_ROWS || x <= 0 || x >= innerWidth) return []
    const drags = [box.top + 2, y, box.bottom - 2].some((at) => {
      const last = regions.findLast(({ box: b }) => b.left <= x && b.right > x && b.top <= at && b.bottom > at)
      return last?.region === 'drag'
    })
    const top = document.elementFromPoint(x, y)
    const why = drags
      ? 'under a drag area'
      : control.closest('[inert]')
        ? 'inert'
        : getComputedStyle(control).pointerEvents === 'none' && !control.disabled
          ? 'ignores the pointer'
          : top && !control.contains(top) && !top.contains(control)
            ? 'covered'
            : ''
    return why ? [`${control.getAttribute('aria-label') ?? control.textContent}: ${why}`] : []
  })
}

test('desktop shell starts without fatal errors', async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-smoke-')))
  const profile = join(dir, 'profile')
  const socketPath = join(
    tmpdir(),
    `ramu-${process.getuid()}-${createHash('sha256').update(profile).digest('hex').slice(0, 20)}.sock`,
  )
  const env = {
    ...process.env,
    RAMU_USER_DATA: profile,
    RAMU_WORKTREES: join(dir, 'worktrees'),
    RAMU_FAKE_AGENT: '1',
    RAMU_E2E_HEADLESS: '1',
    // The service ends with this run, even if the app outlives it.
    RAMU_EXIT_WITH_PID: String(process.pid),
  }
  delete env.ELECTRON_RENDERER_URL
  delete env.ELECTRON_RUN_AS_NODE
  const errors = []
  let app
  let page
  let logs = ''
  rmSync(output, { recursive: true, force: true })
  try {
    app = await electron.launch({
      ...(env.RAMU_PACKAGED_EXECUTABLE
        ? { executablePath: env.RAMU_PACKAGED_EXECUTABLE, args: [] }
        : { args: [join(root, 'apps/desktop')] }),
      cwd: join(root, 'apps/desktop'),
      env,
      timeout: 30_000,
    })
    for (const stream of [app.process().stdout, app.process().stderr]) {
      stream?.on('data', (chunk) => (logs += chunk.toString()))
    }
    app.on('window', (window) => window.on('pageerror', (error) => errors.push(error.message)))
    page = await app.firstWindow({ timeout: 15_000 })
    await page.waitForSelector('.shell', { state: 'attached', timeout: 15_000 })
    // The one sidebar: its places and the hosts footer draw from the first frame, whatever place is on screen.
    await page.waitForSelector('nav.app-sidebar .sidebar-place[data-place="needs-you"]', { timeout: 15_000 })
    await page.waitForSelector('nav.app-sidebar .hosts-pill', { timeout: 15_000 })
    await delay(8_000)
    // The built local preview must boot its own editor/worker realm without a workspace bridge.
    await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const frame = document.createElement('iframe')
          frame.name = 'theme-startup-preview'
          frame.sandbox = 'allow-scripts allow-same-origin'
          frame.style.cssText = 'position:fixed;inset:0;width:800px;height:240px'
          frame.src = 'ramu-theme://preview/theme-editor.html#startup-check'
          const roles = [
            'window',
            'canvas',
            'raised',
            'subtle',
            'bubble',
            'codeBackground',
            'text',
            'textBody',
            'soft',
            'muted',
            'placeholder',
            'primary',
            'primaryHover',
            'primaryInk',
            'accent',
            'ok',
            'warn',
            'bad',
          ]
          const variant = {
            overlay: 'black',
            colors: {
              ...Object.fromEntries(roles.map((role) => [role, '#445566'])),
              canvas: '#fafafa',
              textBody: '#222222',
            },
          }
          const send = (view, request) =>
            frame.contentWindow.postMessage(
              {
                ramuThemePreview: 1,
                instance: 'startup-check',
                type: 'update',
                request,
                appearance: 'light',
                view,
                split: true,
                variant,
              },
              '*',
            )
          const timeout = setTimeout(() => {
            window.removeEventListener('message', receive)
            reject(new Error('Local theme editor did not start'))
          }, 20000)
          function receive(event) {
            if (event.source !== frame.contentWindow || event.data?.instance !== 'startup-check') return
            if (event.data.type === 'ready') send('code', 1)
            if (event.data.type === 'error') {
              clearTimeout(timeout)
              window.removeEventListener('message', receive)
              reject(new Error('Local theme editor failed'))
            }
            if (event.data.type === 'applied' && event.data.request === 1) send('diff', 2)
            if (event.data.type === 'applied' && event.data.request === 2) {
              clearTimeout(timeout)
              window.removeEventListener('message', receive)
              resolve()
            }
          }
          frame.onload = () => send('code', 1)
          window.addEventListener('message', receive)
          document.body.append(frame)
        }),
    )
    const preview = page.frame({ name: 'theme-startup-preview' })
    assert.ok(preview, 'Local theme preview frame is missing')
    await preview.waitForSelector('.monaco-diff-editor .char-insert', { state: 'attached', timeout: 10000 })
    assert.deepEqual(
      await preview.evaluate(() => {
        let parentAccess = false
        try {
          parentAccess = Boolean(parent.ramu)
        } catch {}
        return { bridge: typeof window.ramu, parentAccess }
      }),
      { bridge: 'undefined', parentAccess: false },
    )
    await page.locator('iframe[name="theme-startup-preview"]').evaluate((frame) => frame.remove())
    // Every control at the top of the window must take a click, sidebar shown or hidden.
    const topControlsAreClear = async (where, bar) => {
      // What slides in or out has arrived, however slow the computer is. Scroll-driven animations, and
      // those in a hidden view, never end.
      await page.waitForFunction(() =>
        document
          .getAnimations()
          .every(
            ({ playState, effect, timeline }) =>
              playState !== 'running' ||
              timeline !== document.timeline ||
              effect.getTiming().iterations === Infinity ||
              !effect.target.checkVisibility(),
          ),
      )
      await delay(200)
      assert.deepEqual(await page.evaluate(blockedTopControls, bar), [], where)
    }
    const topIsClear = async (where) => {
      await topControlsAreClear(`${where}, sidebar shown`)
      await page.click('.sidebar-toggle')
      await page.waitForSelector('.shell.no-sidebar')
      // Its rows stay drawn, and take no clicks, until it has slid away.
      await page.waitForSelector('#workspace-sidebar', { state: 'hidden' })
      await topControlsAreClear(`${where}, sidebar hidden`)
      await page.click('.sidebar-toggle')
      await page.waitForSelector('.shell:not(.no-sidebar)', { state: 'attached' })
    }
    await page.locator('[data-composer-input]:visible').first().fill('hello')
    await page.keyboard.press('Enter')
    await page.waitForSelector('.task-header', { timeout: 15_000 })
    await topIsClear('a thread')
    for (const place of ['pulls', 'needs-you']) {
      await page.click(`.sidebar-place[data-place="${place}"]`)
      await page.waitForSelector(`[data-place="${place}"][aria-current="true"]`)
    }
    await topIsClear('a page')
    // The pages stay mounted behind the thread, and must take nothing from the workspace panel's own top row.
    await page.locator('[data-task-id]:visible', { hasText: 'hello' }).first().click()
    await page.click('.task-header button[aria-label="Show workspace"]')
    await page.waitForSelector('.workspace-tab-toolbar:visible')
    await topIsClear('the workspace panel')
    await page.click('.workspace-tab-toolbar button[aria-label="Maximize workspace"]')
    await topIsClear('the workspace panel, maximized')
    await page.keyboard.press('ControlOrMeta+,')
    await page.waitForSelector('.settings-page')
    await topControlsAreClear('Settings', '.settings-page-header')
    assert.equal(app.process().exitCode, null, 'Electron exited during startup')
    assert.equal(page.isClosed(), false, 'The desktop window closed during startup')
    assert.deepEqual(errors, [], 'Renderer errors during startup')
    assert.doesNotMatch(
      logs,
      /Cannot find module|MODULE_NOT_FOUND|Refused to execute|Uncaught (?:Error|TypeError|ReferenceError)/,
    )
  } catch (error) {
    mkdirSync(output, { recursive: true })
    await page?.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
    try {
      logs += '\nBackground service:\n' + readFileSync(join(profile, 'background.log'), 'utf8')
    } catch {}
    writeFileSync(join(output, 'startup.log'), `${error.stack}\n${errors.join('\n')}\n${logs}`)
    throw error
  } finally {
    if (app) {
      const forced = setTimeout(() => app.process().kill('SIGKILL'), 5_000)
      try {
        // On Linux, Electron's helper processes can hold its output open after it exits, so close() may never settle.
        await Promise.race([app.close().catch(() => {}), delay(8_000)])
      } finally {
        clearTimeout(forced)
      }
    }
    // Closing the desktop leaves its service running; stop only this disposable profile's service.
    // The service speaks only its WebSocket: ask it to stop with one call, then leave.
    await new Promise((done) => {
      const WebSocket = createRequire(join(root, 'packages/client-runtime/package.json'))('ws')
      const ws = new WebSocket(`ws+unix://${socketPath}:/socket`)
      const give = setTimeout(() => (ws.terminate(), done()), 3_000)
      const finish = () => (clearTimeout(give), done())
      ws.on('error', finish)
      ws.on('close', finish)
      ws.on('message', (data) => {
        const frame = JSON.parse(data.toString())
        if (frame.t === 'ready') ws.send(JSON.stringify({ t: 'invoke', id: 1, method: 'background.stop', args: [] }))
        else if (frame.t === 'result' || frame.t === 'error') ws.close()
      })
    })
    await delay(300)
    rmSync(dir, { recursive: true, force: true })
  }
})
