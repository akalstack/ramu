/* global document, window, parent, getComputedStyle, innerWidth */
// One startup check for the built desktop app; no UI workflow suite.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron as electron, chromium } from 'playwright-core'

const root = resolve(import.meta.dirname, '../..')
const output = join(root, 'output/desktop-smoke')

/**
 * How Markdown tables sit in a frame of `width`, laid out by the built styles in the running window: a pull request's
 * text, whose words may break anywhere, holding a table drawn as `ChatMarkdown` draws it.
 */
function tableLayout({ width, rows }) {
  const text = document.createElement('div')
  text.className = 'ramu-prose [overflow-wrap:anywhere]'
  text.dataset.density = 'compact'
  text.style.cssText = `position:fixed;left:0;top:0;width:${width}px`
  text.innerHTML = `<div class="w-fit max-w-full"><div class="overflow-hidden"><div data-slot="table-container" class="relative w-full overflow-x-auto"><table data-slot="table" class="w-auto border-collapse text-control">${rows
    .map(
      (row) =>
        `<tr>${row.map(([words, holds]) => `<td data-slot="table-cell" class="px-3 py-2 whitespace-normal"${holds ? ` data-holds="${holds}"` : ''}><span>${words}</span></td>`).join('')}</tr>`,
    )
    .join('')}</table></div></div></div>`
  document.body.append(text)
  const range = document.createRange()
  // A word on one line has one box; one cut by its column has several.
  const cut = [...text.querySelectorAll('td:not([data-holds="long-word"]) span')].flatMap((span) => {
    const node = span.firstChild
    return [...node.data.matchAll(/\S+/g)]
      .filter((word) => {
        range.setStart(node, word.index)
        range.setEnd(node, word.index + word[0].length)
        return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size > 1
      })
      .map((word) => word[0])
  })
  const frame = text.querySelector('[data-slot="table-container"]')
  const layout = {
    cut,
    scrolls: frame.scrollWidth > frame.clientWidth,
    pageScrolls: text.scrollWidth > text.clientWidth,
    frame: frame.clientWidth,
    table: frame.scrollWidth,
    columns: [...text.querySelectorAll('tr:first-child td')].map((cell) =>
      Math.round(cell.getBoundingClientRect().width),
    ),
  }
  text.remove()
  return layout
}

/**
 * How wide the columns of a pull request's unwrapped diff are drawn, and where its numbers stand once it is scrolled
 * sideways, laid out as `FileDiff` draws it: a line `length` characters long, with a comment above it.
 */
async function diffColumns(length) {
  const frame = document.createElement('div')
  frame.className = '@container overflow-x-auto'
  frame.style.cssText = 'position:fixed;left:0;top:0;width:700px'
  const pinned = (left) => `class="px-2.5 sticky z-2 bg-surface" style="left:${left}px"`
  const line = (text) =>
    `<tr class="line"><td ${pinned(0)}>98</td><td ${pinned(45)}>99</td><td class="pl-3 sticky z-2 bg-surface" style="left:90px">+</td><td class="pr-4 whitespace-pre">${text}</td></tr>`
  frame.innerHTML = `<table class="w-full border-collapse font-mono text-[12px] leading-[20px] min-w-max"><colgroup><col style="width:45px"><col style="width:45px"><col style="width:28px"><col></colgroup><tbody>${line('short')}<tr><td colspan="4" class="p-0"><div class="sticky left-0 w-[100cqw]">A comment</div></td></tr>${line('x'.repeat(length))}</tbody></table>`
  document.body.append(frame)
  const cells = [...frame.querySelector('.line').children].slice(0, 3)
  const widths = cells.map((cell) => Math.round(cell.getBoundingClientRect().width))
  frame.scrollLeft = 30
  await new Promise((next) => window.requestAnimationFrame(next))
  const lefts = cells.map((cell) => Math.round(cell.getBoundingClientRect().left))
  frame.remove()
  return { widths, lefts }
}

/**
 * What stands under the reply of the thread's last turn, as it is laid out: the row that belongs to it, then the reply's
 * buttons. A card and a second line are drawn beside the real line from a copy of it, for the steps between them.
 */
function replyFoot() {
  const turn = [...document.querySelectorAll('.main-chat .turn')].at(-1)
  const foot = turn.querySelector('.turn-foot')
  const line = foot.querySelector('[data-transcript-card]')
  const buttons = foot.querySelector('.message-actions')
  const words = turn.querySelector('.msg.assistant p')
  const box = (element) => element.getBoundingClientRect()
  const icons = (element) => [...element.querySelectorAll('svg')].map(box)
  const middle = (element) => {
    const [icon] = icons(element)
    return icon.top + icon.height / 2
  }
  const left = box(words).left
  const copy = line.cloneNode(true)
  line.after(copy)
  const read = () => ({
    order: [words, line, copy, buttons].map((element) => box(element).top),
    steps: [middle(copy) - middle(line), middle(buttons) - middle(copy)],
    marks: [line, copy, buttons].map((element) => icons(element)[0].left - left),
    words: [box(line.querySelector('[data-row-title]')).left - left, icons(buttons)[1].left - left],
    caret: icons(line).at(-1).left - box(line.querySelector('[data-row-title]')).right,
    under: box(turn.closest('[data-transcript-row]')).bottom - box(buttons).bottom,
  })
  const lines = read()
  copy.dataset.card = ''
  copy.style.border = '1px solid'
  const space = [box(copy).top - box(line).bottom, box(buttons).top - box(copy).bottom]
  const title = line.querySelector('[data-row-title]')
  const said = title.textContent
  title.textContent = 'A title far too long for its row '.repeat(20)
  const cut = { ends: getComputedStyle(title).textOverflow, cut: title.scrollWidth > title.clientWidth }
  title.textContent = said
  copy.remove()
  return { ...lines, space, cut }
}

/**
 * How the copy button of an opened call's command or output (`ToolPart`) sits over its text once `text` stands there
 * scrolled to its end, by the built styles in the running window.
 */
function copyCorner(pre, text) {
  if (text) pre.textContent = text
  pre.scrollLeft = pre.scrollWidth
  const corner = pre.parentElement.querySelector(':scope > span:has(> button)')
  const [box, cover, button] = [pre, corner, corner.firstChild].map((element) => element.getBoundingClientRect())
  const words = document.createRange()
  words.selectNodeContents(pre)
  // What shows behind the part: the first ancestor with a fill.
  let behind = pre
  while (getComputedStyle(behind).backgroundColor === 'rgba(0, 0, 0, 0)') behind = behind.parentElement
  return {
    scrolls: pre.scrollWidth > pre.clientWidth,
    height: box.height,
    opacity: getComputedStyle(corner).opacity,
    fill: getComputedStyle(corner).backgroundColor,
    behind: getComputedStyle(behind).backgroundColor,
    covers:
      cover.left <= button.left && cover.right >= box.right && cover.top <= box.top && cover.bottom >= button.bottom,
    // From the last character to the fade before the button, and from the button to the edges where the bars run.
    room: cover.left - parseFloat(getComputedStyle(corner, '::before').width) - words.getBoundingClientRect().right,
    besideBar: box.right - button.right,
    aboveBar: box.bottom - button.bottom,
  }
}

/**
 * How far each transcript card's border is from its column's edges, and each row's fill from the inside of its card's
 * border (without a card, from its own row's edges), by the built styles: left, right, top, bottom.
 */
function cardFills() {
  const column = document.body.appendChild(document.createElement('div'))
  column.style.cssText = 'position:fixed;left:100px;top:100px;width:600px;z-index:9999'
  const surface = 'my-1 rounded-(--radius-m) border border-(--line)'
  const row = (fill) =>
    `<div data-fill="${fill}" class="agent-task-row row-fill swap-row flex min-w-0 gap-1"><button type="button" class="row-main h-7 flex-1">Row</button></div>`
  const card = (name) =>
    `<section data-transcript-card data-card class="min-w-0 ${surface}"><div data-fill="${name}" class="row-over p-1">Card</div></section>`
  column.innerHTML = [
    `<div data-card class="${surface}">${row('single')}</div>`,
    `<div data-card class="agent-group p-1 ${surface}">${row('several')}</div>`,
    card('card'),
    `<section data-transcript-card><div data-fill="line">Line</div></section>`,
    `<section data-transcript-card data-card-group><div data-fill="groupLine">Group</div>${card('inGroup')}</section>`,
  ]
    .map((held) => `<div data-transcript-row="">${held}</div>`)
    .join('')
  const edges = (inner, outer, border = 0) =>
    [inner.left - outer.left, outer.right - inner.right, inner.top - outer.top, outer.bottom - inner.bottom].map(
      (gap) => Math.round(gap - border),
    )
  const places = [...column.querySelectorAll('[data-fill]')].map((element) => {
    const fill = element.getBoundingClientRect()
    const around = element.closest('[data-card]')?.getBoundingClientRect()
    const page = { ...column.getBoundingClientRect().toJSON(), top: fill.top, bottom: fill.bottom }
    return [
      element.dataset.fill,
      around ? { card: edges(around, page).slice(0, 2), fill: edges(fill, around, 1) } : { fill: edges(fill, page) },
    ]
  })
  column.remove()
  return Object.fromEntries(places)
}

/**
 * What scrolls up and down on screen but holds something wider than itself, with what sticks out: either a second,
 * sideways bar shows or the end of the row is cut off. Code and drawing areas scroll themselves.
 */
function widerThanTheirList() {
  return [...document.querySelectorAll('*')].flatMap((list) => {
    if (list.scrollWidth <= list.clientWidth || !list.checkVisibility()) return []
    if (list.matches('textarea, pre, .monaco-editor *, .xterm *')) return []
    if (!/auto|scroll/.test(getComputedStyle(list).overflowY)) return []
    const edge = list.getBoundingClientRect().left + list.clientLeft + list.clientWidth
    const out = [...list.querySelectorAll('*')].find((one) => one.getBoundingClientRect().right > edge + 0.5)
    return [`${list.className} ${list.scrollWidth}>${list.clientWidth}: ${out?.className ?? ''}`]
  })
}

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

/**
 * The buttons of a row the pointer is on, each with what lies over it: a hidden time or mark can still take the pointer,
 * and the press then opens the row. Looked at in the middle and just inside each edge.
 */
function coveredButtons(row) {
  const shown = [...row.querySelectorAll('button')].filter((button) =>
    button.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
  )
  return {
    shown: shown.map((button) => button.getAttribute('aria-label')),
    covered: shown.flatMap((button) => {
      const { left, right, top, bottom } = button.getBoundingClientRect()
      const [x, y] = [(left + right) / 2, (top + bottom) / 2]
      return [
        [x, y],
        [left + 2, y],
        [right - 2, y],
        [x, top + 2],
        [x, bottom - 2],
      ].flatMap(([px, py]) => {
        const hit = document.elementFromPoint(px, py)
        return button.contains(hit) ? [] : [`${button.getAttribute('aria-label')}: ${hit?.className || hit?.tagName}`]
      })
    }),
  }
}

/**
 * Pages that stopped their process in Electron 45.8.1 and 45.8.2, the second one only with a screen reader on
 * (https://github.com/electron/electron/issues/56405). Ramu's own window uses the same CSS, so an Electron that stops
 * on them must not ship.
 */
const stylePages = {
  plain: `<!doctype html><title>loading</title>
<style>.c { container-type: inline-size; display: inline-block; content-visibility: auto; }</style><body><script>
const all = [0, 1, 2].map(() => {
  const box = document.createElement('span'); box.className = 'c';
  const child = document.createElement('span'); box.append(child); document.body.append(box);
  return child;
});
const read = (one) => [one.checkVisibility(), getComputedStyle(one).width];
all.forEach(read);
document.body.style.fontSize = '14px';
all.forEach(read);
document.title = 'survived';
</script>`,
  screenReader: `<!doctype html><title>loading</title>
<style>.card { container-type: inline-size; content-visibility: auto; }</style><body>
<div style="height: 5000px"></div><div class="card"><span id="child">a</span><p id="text">b</p></div><script>
const frames = () => new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next)));
(async () => {
  document.body.offsetTop;
  await frames();
  child.offsetTop;
  text.firstChild.data = 'updated';
  document.body.offsetTop;
  child.style.color = 'red';
  document.body.style.outlineOffset = '1px';
  getComputedStyle(document.body).outlineOffset;
  document.title = 'survived';
})();
</script>`,
}

/** A browser an artifact can be checked in before it is published, without downloading one for this run. */
const previewBrowser = [
  chromium.executablePath(),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].find((path) => existsSync(path))

/**
 * What a card that covers the window leaves uncovered: points over the title bar, the sidebar, the panel and the card
 * itself, each with the element there when it is not the card, its dim or, with `popup`, something open over them.
 */
function uncovered(popup) {
  const middle = (selector) => {
    const box = [...document.querySelectorAll(selector)]
      .find((element) => element.checkVisibility() && element.offsetWidth)
      .getBoundingClientRect()
    return [box.x + box.width / 2, box.y + box.height / 2]
  }
  const at = (popup ? [popup] : ['.app-titlebar', '.task-header', '#workspace-sidebar', '.workspace-tab-toolbar'])
    .map(middle)
    .concat(
      popup
        ? []
        : [
            [innerWidth - 40, window.innerHeight / 2],
            [40, window.innerHeight / 2],
            [innerWidth / 2, 80],
            [4, 4],
          ],
    )
  return at.flatMap(([x, y]) => {
    const top = document.elementFromPoint(x, y)
    const belongs = popup ? top?.closest(popup) : top && !top.closest('#root')
    return belongs ? [] : [`${Math.round(x)},${Math.round(y)}: ${top?.className ?? 'nothing'}`]
  })
}

/** Runs in the app: loads one page in a hidden window of its own and says how it went. */
async function stylePageResult({ app, BrowserWindow }, { html, screenReader }) {
  if (screenReader)
    app.setAccessibilitySupportFeatures([
      'nativeAPIs',
      'webContents',
      'inlineTextBoxes',
      'extendedProperties',
      'screenReader',
    ])
  // A session of its own, since the app's runs no inline scripts.
  const webPreferences = { backgroundThrottling: false, partition: 'style-pages' }
  const window = new BrowserWindow({ show: false, webPreferences })
  try {
    return await new Promise((done) => {
      window.webContents.on('render-process-gone', (_event, { reason, exitCode }) => done(`${reason} ${exitCode}`))
      window.webContents.on('page-title-updated', (_event, title) => title === 'survived' && done(title))
      setTimeout(() => done('no answer'), 10_000)
      void window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => {})
    })
  } finally {
    window.destroy()
    if (screenReader) app.setAccessibilitySupportFeatures([])
  }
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
    ...(previewBrowser ? { RAMU_INTERACTIVE_BROWSER: previewBrowser } : {}),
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
  // A stand-in keychain: macOS asks for a password before a build signed differently from the installed Ramu may read
  // Ramu's own entry, and the app would wait behind that prompt.
  const args = ['--use-mock-keychain']
  const hostName = 'Named by the person'
  mkdirSync(profile, { recursive: true })
  writeFileSync(join(profile, 'host-name.json'), JSON.stringify({ name: hostName }))
  try {
    app = await electron.launch({
      ...(env.RAMU_PACKAGED_EXECUTABLE
        ? { executablePath: env.RAMU_PACKAGED_EXECUTABLE, args }
        : { args: [join(root, 'apps/desktop'), ...args] }),
      cwd: join(root, 'apps/desktop'),
      env,
      timeout: 30_000,
    })
    // An app without a Dock icon or a window on screen counts as running in the background, and macOS ends it after 30
    // seconds where that is not allowed for this Electron. The icon keeps this run in the foreground, as a person's is.
    await app.evaluate(({ app }) => app.dock?.show())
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
    // What the service says of this computer reaches the window at startup, not with the next read minutes later.
    const { computers } = await page.evaluate(() => window.ramu.invoke('computers.list'))
    const own = computers.find((computer) => computer.local)
    assert.equal(own.ownName, hostName)
    assert.ok(own.hostId, 'This computer has no host id')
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
    // Every control at the top of the window must take a click. Without motion the window is settled after each step: a
    // computer that draws without a graphics card needs seconds for a slide.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const topControlsAreClear = async (where, bar) => {
      await delay(100)
      assert.deepEqual(await page.evaluate(blockedTopControls, bar), [], where)
    }
    const topIsClear = async (where) => {
      await topControlsAreClear(`${where}, sidebar shown`)
      await page.click('.sidebar-toggle')
      await page.waitForSelector('.shell.no-sidebar')
      await page.waitForSelector('#workspace-sidebar', { state: 'hidden' })
      await topControlsAreClear(`${where}, sidebar hidden`)
      await page.click('.sidebar-toggle')
      await page.waitForSelector('.shell:not(.no-sidebar)', { state: 'attached' })
    }
    const checks = ['#412', 'Find closed', 'Merged', 'yesterday', 'Reconnects', 'passing', 'Documentation'].map(
      (words) => [words],
    )
    for (const width of [400, 1100]) {
      const table = await page.evaluate(tableLayout, { width, rows: [checks, checks] })
      assert.deepEqual(table.cut, [], `no word of a table is cut in ${width} px`)
      assert.ok(Math.min(...table.columns) >= 72, `columns in ${width} px: ${table.columns}`)
      assert.equal(table.scrolls, width === 400, `a table scrolls inside ${width} px only when it does not fit`)
      assert.equal(table.pageScrolls, false, `the text around a table stays ${width} px wide`)
    }
    const sentence = 'A longer explanation of what changed and why it matters to the person who reads it. '.repeat(3)
    const pair = await page.evaluate(tableLayout, { width: 700, rows: [[['Cause'], [sentence, 'sentence']]] })
    assert.deepEqual({ cut: pair.cut, table: pair.table }, { cut: [], table: pair.frame }, 'two columns fill the width')
    assert.equal(pair.frame, 700)
    for (const length of [60, 5000])
      assert.deepEqual(
        await page.evaluate(diffColumns, length),
        { widths: [45, 45, 28], lefts: [0, 45, 90] },
        `a diff with a line of ${length} characters keeps its number columns`,
      )
    const hash = await page.evaluate(tableLayout, {
      width: 700,
      rows: [[['Hash'], ['a1b2c3d4'.repeat(25), 'long-word']]],
    })
    assert.deepEqual([hash.scrolls, hash.pageScrolls], [false, false], 'a 200-character hash stays in its cell')
    await page.locator('[data-composer-input]:visible').first().fill('hello')
    await page.keyboard.press('Enter')
    await page.waitForSelector('.task-header', { timeout: 15_000 })
    await topIsClear('a thread')
    // A long line never shows through the copy button of a command or its output, in either appearance.
    await page.locator('.main-chat button[aria-expanded="false"]:visible', { hasText: 'Worked for' }).click()
    await page.locator('.main-chat button[aria-expanded="false"]:visible', { hasText: 'pwd' }).click()
    const texts = await page.locator('.main-chat .tool-card pre').all()
    assert.equal(texts.length, 2, 'an opened call shows its command and its output')
    const appearance = await page.evaluate(() => document.documentElement.dataset.appearance)
    for (const look of ['light', 'dark']) {
      await page.evaluate((name) => (document.documentElement.dataset.appearance = name), look)
      for (const text of texts) {
        await page.mouse.move(700, 5)
        const short = await text.evaluate(copyCorner, 'pwd')
        assert.deepEqual([short.scrolls, short.opacity], [false, '0'], 'the button waits for the pointer')
        const line = 'pnpm test --filter @ramu/web -- '.repeat(20).trim()
        for (const words of [line, Array(6).fill(line).join('\n')]) {
          await text.evaluate(copyCorner, words)
          await text.hover()
          const shown = await text.evaluate(copyCorner)
          const where = `${look}: ${JSON.stringify(shown)}`
          assert.deepEqual([shown.scrolls, shown.opacity, shown.covers], [true, '1', true], where)
          assert.equal(shown.fill, shown.behind, where)
          assert.match(shown.fill, /^rgb\(/, where)
          assert.ok(shown.room >= 0 && shown.besideBar >= 9 && shown.aboveBar >= 7, where)
          if (words === line) assert.equal(shown.height, short.height, 'one line keeps its height')
        }
      }
    }
    await page.evaluate((name) => (document.documentElement.dataset.appearance = name), appearance)
    // Closed again and back at its end, where the checks below expect the thread.
    await page.locator('.main-chat button[aria-expanded="true"]:visible', { hasText: 'Worked for' }).click()
    // A short window is back at the end by itself, and its button is then gone.
    await page.waitForTimeout(500)
    const latest = page.locator('.main-chat button[aria-label="Scroll to latest"]:not([inert]):visible')
    if (await latest.count()) await latest.click()
    // What belongs to a reply comes before its buttons, one step apart and on the reply's own edge, in a wide
    // window and the narrowest one. Only the layout shows it, which no unit test draws.
    await page.locator('[data-composer-input]:visible').first().fill('[remember]')
    await page.keyboard.press('Enter')
    await page.waitForSelector('.main-chat .turn-foot [data-turn-memory] ~ .message-actions', { timeout: 15_000 })
    const windowSize = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getSize())
    const wide = await page.evaluate(() => innerWidth)
    // Linux gives the page its new size only a while after the window took it.
    const resize = async (size, inner) => {
      await app.evaluate(({ BrowserWindow }, to) => BrowserWindow.getAllWindows()[0].setSize(...to), size)
      await page.waitForFunction((width) => Math.abs(innerWidth - width) <= 1, inner)
      await page.waitForTimeout(400)
    }
    for (const size of [windowSize, [900, windowSize[1]]]) {
      await resize(size, wide - windowSize[0] + size[0])
      const foot = await page.evaluate(replyFoot)
      const at = `${size[0]} px: ${JSON.stringify(foot)}`
      assert.deepEqual(
        foot.order,
        foot.order.toSorted((a, b) => a - b),
        at,
      )
      assert.ok(Math.abs(foot.steps[0] - foot.steps[1]) <= 1, at)
      assert.ok(Math.max(...foot.marks) - Math.min(...foot.marks) <= 1 && Math.abs(foot.marks[0]) <= 2, at)
      assert.ok(Math.abs(foot.words[0] - foot.words[1]) <= 2, at)
      assert.ok(foot.caret >= 0 && foot.caret <= 10, at)
      assert.ok(foot.under <= 8, at)
      assert.ok(Math.abs(foot.space[0] - foot.space[1]) <= 2, at)
      assert.deepEqual(foot.cut, { ends: 'ellipsis', cut: true }, at)
    }
    await resize(windowSize, wide)
    // With the panel closed the summary stands beside the conversation, under buttons that keep their places. Its width
    // comes from the layout alone, which no unit test draws.
    const summaryButton = page.locator('[data-summary-button]:visible')
    const buttonAt = await summaryButton.boundingBox()
    await summaryButton.click()
    await page.waitForSelector('.summary-column')
    const beside = await page.evaluate(() => {
      const [chat, column] = ['.main-chat', '.summary-column'].map((part) =>
        document.querySelector(`[data-summary-column] > ${part}`).getBoundingClientRect(),
      )
      return { chat: chat.right, column: column.left, end: innerWidth - column.right }
    })
    assert.deepEqual(beside, { chat: beside.column, column: beside.column, end: 0 }, 'the summary is beside the chat')
    assert.deepEqual(await summaryButton.boundingBox(), buttonAt, "the summary's button keeps its place")
    await topControlsAreClear('the summary beside a thread', '.task-header')
    await summaryButton.click()
    await page.waitForSelector('.summary-column', { state: 'detached' })
    for (const place of ['pulls', 'needs-you']) {
      await page.click(`.sidebar-place[data-place="${place}"]`)
      await page.waitForSelector(`[data-place="${place}"][aria-current="true"]`)
    }
    await topIsClear('a page')
    // A row's buttons take the place of its time and mark, and nothing hidden may lie over them.
    const row = page.locator('nav.app-sidebar [data-task-id]:visible', { hasText: 'hello' }).first()
    const taskId = await row.getAttribute('data-task-id')
    // Its fill under the pointer, and that of its button once the pointer is on it.
    const fill = (locator) => locator.evaluate((element) => getComputedStyle(element).backgroundColor)
    const overRow = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('i'))
      probe.style.background = 'var(--over-row)'
      const color = getComputedStyle(probe).backgroundColor
      probe.remove()
      return color
    })
    const width = (await row.locator('.task-title').boundingBox()).width
    for (const time of [null, '12h 40m']) {
      if (time)
        await row.locator('.task-rest').evaluate((rest, words) => {
          rest.insertAdjacentHTML(
            'beforeend',
            `<svg data-mark width="14" height="14"><title>Working</title></svg>${words}`,
          )
        }, time)
      await page.mouse.move(700, 500)
      if (time)
        assert.ok(
          await row.locator('[data-mark]').evaluate((mark) => {
            const box = mark.getBoundingClientRect()
            return mark.contains(document.elementFromPoint(box.x + 7, box.y + 7))
          }),
          'at rest the mark takes the pointer, for its tooltip',
        )
      const title = await row.locator('.task-title').boundingBox()
      if (!time) assert.equal(title.width, width)
      await page.mouse.move(title.x + 4, title.y + 6)
      const { shown, covered } = await row.evaluate(coveredButtons)
      assert.ok(shown.length >= 2, `a row under the pointer shows its buttons: ${shown}`)
      assert.deepEqual(covered, [], 'nothing lies over the buttons of a row')
      assert.equal((await row.locator('.task-title').boundingBox()).width, title.width, 'nothing moves as they swap')
      for (const button of await row.locator('.task-actions button').all()) {
        await button.hover()
        await page.waitForFunction(
          ([element, color]) => getComputedStyle(element).backgroundColor === color,
          [await button.elementHandle(), overRow],
        )
        assert.notEqual(await fill(row), overRow, "a button's fill is not its row's")
      }
    }
    // The preview card keeps away from the buttons, however long the pointer rests there.
    await delay(900)
    assert.equal(await page.locator('.row-hover-card').count(), 0, "no preview card over a row's buttons")
    // The pages stay mounted behind the thread, and must take nothing from the workspace panel's own top row.
    await page.locator('[data-task-id]:visible', { hasText: 'hello' }).first().click()
    await page.click('.task-header button[aria-label="Show workspace"]')
    await page.waitForSelector('.workspace-tab-toolbar:visible')
    await topIsClear('the workspace panel')
    // An expanded artifact covers everything around the conversation, with the panel open. What is drawn over what
    // depends on every layer of the window, which no unit test draws.
    if (previewBrowser) {
      await page.locator('[data-composer-input]:visible').first().fill('[interactive tool]')
      await page.keyboard.press('Enter')
      const expand = page.locator('.main-chat button[aria-label="Expand"]:visible').last()
      await expand.waitFor({ timeout: 60_000 })
      const card = page.locator('section[aria-label="Deploy health"]')
      const inside = card.frameLocator('iframe')
      await inside.locator('select').selectOption('7d')
      await inside.locator('body').evaluate((body) => (body.dataset.same = 'yes'))
      const place = () =>
        page.evaluate(() => {
          const card = document.querySelector('.main-chat section[aria-label="Deploy health"]')
          let list = card.parentElement
          while (!/auto|scroll/.test(getComputedStyle(list).overflowY)) list = list.parentElement
          const box = card.getBoundingClientRect()
          return {
            top: Math.round(box.top),
            height: Math.round(box.height),
            fromEnd: Math.round(list.scrollHeight - list.scrollTop - list.clientHeight),
            scrolled: Math.round(list.scrollTop),
          }
        })
      // The card has a stand-in height until its document says how tall it is.
      await page.waitForFunction(
        () => document.querySelector('.main-chat section[aria-label="Deploy health"] iframe').offsetHeight !== 360,
      )
      const settled = async () => {
        let was = ''
        for (let same = 0, tries = 0; same < 5 && tries < 100; tries += 1) {
          await delay(100)
          const now = JSON.stringify(await place())
          same = now === was ? same + 1 : 0
          was = now
        }
        return JSON.parse(was)
      }
      let before = await settled()
      const whole = page.locator('[role="dialog"][aria-label="Deploy health"]')
      for (const close of ['Escape', 'Escape in the document', 'backdrop', 'Collapse']) {
        await expand.click()
        await whole.waitFor()
        assert.deepEqual(await page.evaluate(uncovered), [], 'an expanded artifact covers the window')
        for (let press = 0; press < 12; press += 1) {
          await page.keyboard.press('Tab')
          assert.equal(
            await page.evaluate(() => !!document.activeElement.closest('#root')),
            false,
            'the keyboard stays with the expanded artifact',
          )
        }
        if (close === 'Escape') {
          await whole.locator('button[aria-label="Content actions"]').click()
          await page.waitForSelector('[role="menu"]')
          assert.deepEqual(await page.evaluate(uncovered, '[role="menu"]'), [], 'its menu opens over it')
          await page.keyboard.press('Escape')
          await page.waitForSelector('[role="menu"]', { state: 'detached' })
          assert.equal(await whole.count(), 1, 'Escape closes the menu first')
          await page.keyboard.press('Escape')
        } else if (close === 'Escape in the document') {
          await inside.locator('h2').click()
          await page.keyboard.press('Escape')
        } else if (close === 'backdrop') await page.mouse.click(6, 300)
        else await whole.locator('button[aria-label="Collapse"]').click()
        await whole.waitFor({ state: 'detached' })
        assert.equal(await expand.evaluate((button) => button === document.activeElement), true, `${close}: focus`)
        // A slow computer's list may still count the card's stand-in height, 13 px more, until it is opened the first
        // time. The place is compared from then on; the size and the end of the conversation always.
        const after = await settled()
        const both = `${close}: the conversation keeps its place: ${JSON.stringify({ before, after })}`
        assert.deepEqual([after.height, after.fromEnd], [before.height, before.fromEnd], both)
        if (close === 'Escape') before = after
        assert.ok(Math.abs(after.top - before.top) <= 1, both)
      }
      assert.equal(await inside.locator('body').getAttribute('data-same'), 'yes', 'the document was never loaded again')
      // Another page takes over: nothing stays over it.
      await expand.click()
      await whole.waitFor()
      await page.evaluate(() => document.querySelector('.sidebar-place[data-place="pulls"]').click())
      await page.waitForSelector('[data-place="pulls"][aria-current="true"]')
      await whole.waitFor({ state: 'detached' })
      assert.equal(await page.locator('#root[inert]').count(), 0)
      await page.locator('[data-task-id]:visible', { hasText: 'hello' }).first().click()
      await page.waitForSelector('.workspace-tab-toolbar:visible')
    }
    const [{ cwd }] = await page.evaluate((id) => window.ramu.invoke('tasks.bindings', id), taskId)
    const lines = Array.from({ length: 300 }, (_, at) => `line ${at + 1}`)
    writeFileSync(join(cwd, '.notes.mjs'), lines.join('\n'))
    const step = `- [x] **Step.** ${'Words that wrap beside the box, `with code` between them. '.repeat(6)}`
    writeFileSync(join(cwd, 'long.md'), [step, ...lines].join('\n\n'))
    // With no tab open the panel lists what it can open.
    await page.click('[data-start-list] [data-place="files"]')
    // A panel tab keeps its size and its whole name at rest, under the pointer, with keyboard focus and when it is shown.
    await page.click('.workspace-tab-toolbar button[aria-label="Open tab"]')
    await page.locator('[data-panel-plus-menu] [cmdk-item]', { hasText: 'Browser' }).click()
    await page.waitForSelector('.view-tab.active:has-text("Browser")')
    await page.locator('.view-tab', { hasText: 'Files' }).click()
    await page.waitForSelector('.view-tab.active:has-text("Files")')
    const tab = page.locator('.view-tab', { hasText: 'Browser' })
    const tabLook = () =>
      tab.evaluate((element) => {
        const name = element.querySelector('.tab-face')
        const close = element.querySelector('.tab-close').getBoundingClientRect()
        const box = name.getBoundingClientRect()
        const long = name.querySelector('.tab-title')
        return {
          tab: element.getBoundingClientRect().width,
          name: box.width,
          mask: getComputedStyle(name).maskImage,
          clear: box.right <= close.left,
          cut: name.scrollWidth > name.clientWidth || (!!long && long.scrollWidth > long.clientWidth),
        }
      })
    for (const title of ['Browser', 'Browser with a name much longer than any tab has room for on its strip']) {
      if (title !== 'Browser')
        await tab.evaluate((element, words) => {
          const label = document.createElement('span')
          label.className = 'tab-title min-w-0 truncate'
          label.textContent = words
          element.querySelector('.tab-face').append(label)
        }, title)
      await page.mouse.move(700, 500)
      const rest = await tabLook()
      assert.deepEqual([rest.mask, rest.clear, rest.cut], ['none', true, title !== 'Browser'], title)
      await tab.hover()
      assert.deepEqual(await tabLook(), rest, `${title}: pointed at`)
      await page.mouse.move(700, 500)
      await tab.locator('.tab-close').focus()
      assert.deepEqual(await tabLook(), rest, `${title}: with focus`)
      await tab.evaluate((element) => element.classList.add('active'))
      assert.deepEqual(await tabLook(), rest, `${title}: shown`)
      await tab.evaluate((element) => element.classList.remove('active'))
    }
    // A file shows its text over the height of the panel, and a long Markdown preview scrolls inside it.
    for (const [name, area] of [
      ['.notes.mjs', '.file-body > .editor-host'],
      ['long.md', '.md-preview-pane'],
    ]) {
      // In a narrow panel an open file takes the place of the list.
      const list = page.locator('.workspace-tab-toolbar button[aria-label="Show file list"]:visible')
      if (await list.count()) await list.click()
      await page.locator('.tree-row:visible', { hasText: name }).first().click()
      const shown = page.locator('.view[data-shown]')
      await shown.locator(area).filter({ hasText: 'line 1' }).waitFor({ timeout: 15_000 })
      const { view, height, holds } = await shown.evaluate((element, selector) => {
        const box = element.querySelector(selector)
        return { view: element.clientHeight, height: box.clientHeight, holds: box.scrollHeight }
      }, area)
      assert.ok(height > view / 2 && height <= view, `${name} is ${height} px high in a panel of ${view} px`)
      if (name === 'long.md') assert.ok(holds > height, 'a long preview scrolls')
    }
    const file = page.locator('.view[data-shown]')
    const item = await file.locator('li.task-list-item').evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element.querySelector('strong').parentElement)
      const words = [...range.getClientRects()].filter(({ width }) => width > 20)
      const box = element.querySelector('[data-slot="checkbox"]').getBoundingClientRect()
      const first = element.querySelector('strong').getBoundingClientRect()
      const lines = [...new Set(words.map(({ top }) => Math.round(top)))].length
      return {
        lines,
        clear: box.right < first.left,
        beside: Math.abs(box.top + box.height / 2 - (first.top + first.height / 2)),
        left: Math.min(...words.map(({ left }) => left)) - first.left,
      }
    })
    assert.ok(
      item.lines > 1 && item.clear && item.beside <= 2,
      `a checklist's box is on its first line: ${JSON.stringify(item)}`,
    )
    assert.ok(item.left >= -2, "a checklist's wrapped lines start under its text")
    // Each way to read a file reaches its last line.
    for (const [mode, area] of [
      ['Preview', '.md-preview-pane'],
      ['Edit', '.md-preview-pane'],
      ['Source', '.file-body > .editor-host'],
    ]) {
      await file.getByRole('button', { name: mode, exact: true }).click()
      const body = file.locator(area)
      await body.getByText('line 1', { exact: true }).first().waitFor()
      await body.hover()
      const atEnd = () =>
        body.evaluate((element) => {
          // The code editor writes its spaces as ones that do not break.
          const last = [...element.querySelectorAll('p, .view-line')]
            .find((line) => line.textContent.replace(/\s+/g, ' ').trim() === 'line 300')
            ?.getBoundingClientRect()
          const box = element.getBoundingClientRect()
          return !!last && last.top < box.bottom - 4 && last.bottom > box.top + 4
        })
      assert.equal(await atEnd(), false, `${mode} starts away from the end`)
      if (mode === 'Source') {
        // Each turn of the wheel moves the code editor a little, however far it asks for, so its own key goes to the end.
        await body.getByText('line 2', { exact: true }).first().click()
        await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
      }
      for (let turn = 0; turn < 40 && !(await atEnd()); turn += 1) {
        if (mode !== 'Source') await page.mouse.wheel(0, 8000)
        await delay(50)
      }
      assert.ok(await atEnd(), `${mode} scrolls to the end of a long file`)
    }
    await page.click('.workspace-tab-toolbar button[aria-label="Maximize workspace"]')
    await topControlsAreClear('the workspace panel, maximized')
    await page.keyboard.press('ControlOrMeta+,')
    await page.waitForSelector('.settings-page')
    await topControlsAreClear('Settings', '.settings-page-header')
    // The other rows that swap, drawn as list-row.tsx and AgentTaskRow.tsx do: a button over the meta, and one in its cell.
    await page.evaluate(() => {
      const box = document.body.appendChild(document.createElement('div'))
      box.id = 'swap-rows'
      box.style.cssText = 'position:fixed;left:400px;top:300px;width:300px;z-index:9999'
      const button = '<button type="button" aria-label="Act" style="width:24px;height:24px"></button>'
      box.innerHTML = `
        <div class="swap-row relative flex-none"><button type="button" class="flex h-12 w-full items-start py-1.5">
          <span class="min-w-0 flex-1">Row</span><span class="swap-rest min-w-6 text-right">12h 40m</span></button>
          <span class="swap-actions absolute top-[3px] right-2 flex size-6">${button}</span></div>
        <div class="swap-row flex pr-2"><span class="min-w-0 flex-1">Row</span><span class="grid justify-items-end">
          <span class="swap-rest col-start-1 row-start-1">12h 40m</span>
          <span class="swap-actions col-start-1 row-start-1 flex">${button}</span></span></div>`
    })
    for (const other of await page.locator('#swap-rows .swap-row').all()) {
      await other.hover({ position: { x: 5, y: 5 } })
      const { shown, covered } = await other.evaluate(coveredButtons)
      assert.ok(shown.includes('Act'))
      assert.deepEqual(
        covered.filter((line) => line.startsWith('Act')),
        [],
        'nothing lies over the button of a list row',
      )
    }
    await page.evaluate(() => document.getElementById('swap-rows').remove())
    // Rows of a transcript, drawn as TranscriptTurn.tsx, AgentGroup.tsx and TranscriptRow.tsx do: every card's border is
    // on the column's edges, and only a row with no border fills past them.
    assert.deepEqual(await page.evaluate(cardFills), {
      single: { card: [0, 0], fill: [0, 0, 0, 0] },
      several: { card: [0, 0], fill: [4, 4, 4, 4] },
      card: { card: [0, 0], fill: [0, 0, 0, 0] },
      inGroup: { card: [0, 0], fill: [0, 0, 0, 0] },
      line: { fill: [-8, -8, 0, 0] },
      groupLine: { fill: [-8, -8, 0, 0] },
    })
    await page.keyboard.press('Escape')
    // Dialogs, menus and settings pages scroll one way, with long names and paths in the narrowest window.
    for (const name of ['api', 'averylongrepositorynamewithoutabreak'.repeat(3), ...Array(14).keys()]) {
      const path = join(dir, 'a folder with a rather long name of its own', `${name}`)
      mkdirSync(path, { recursive: true })
      execFileSync('git', ['init', '-q', path])
      await page.evaluate((folder) => window.ramu.invoke('projects.addFolder', folder), path)
    }
    const sizeBefore = await app.evaluate(({ BrowserWindow }) => {
      const [window] = BrowserWindow.getAllWindows()
      const was = window.getSize()
      window.setSize(900, 620)
      return was
    })
    // A notice in the corner calls itself a dialog too, and stays.
    const dialog = ':is([role="dialog"], [role="alertdialog"]):not([data-slot="toast"])'
    const send = (name, detail = {}) =>
      page.evaluate(([event, held]) => window.dispatchEvent(new CustomEvent(event, { detail: held })), [name, detail])
    const threadMenu = async () => {
      await row.click({ button: 'right' })
      await page.waitForSelector('[role="menu"]')
    }
    const lists = [
      ['Project context', () => send('ramu:chat-context', { hostId: 'local', taskId }), `${dialog} label`],
      ['Tidy up', () => send('ramu:tidy-up'), dialog],
      ['Archived threads', () => send('ramu:archived-threads'), dialog],
      ['Report a problem', () => send('ramu:report-problem'), dialog],
      ['a thread menu', threadMenu, '[role="menu"]'],
      ['the palette', () => page.keyboard.press('ControlOrMeta+K'), '[cmdk-root]'],
      ...['providers', 'projects', 'threads', 'browser', 'git', 'remote', 'system'].map((section) => [
        `${section} settings`,
        () => send('ramu:settings', { section }),
        '.settings-page-content',
      ]),
    ]
    for (const [name, open, shown] of lists) {
      await open()
      await page.locator(shown).locator('visible=true').first().waitFor()
      await delay(300)
      assert.deepEqual(await page.evaluate(widerThanTheirList), [], `${name} scrolls one way`)
      if (shown === '.settings-page-content') continue
      await page.keyboard.press('Escape')
      await page.locator(shown).locator('visible=true').first().waitFor({ state: 'detached' })
    }
    await app.evaluate(({ BrowserWindow }, was) => BrowserWindow.getAllWindows()[0].setSize(...was), sizeBefore)
    await send('ramu:settings-close')
    // Pressing a row's own button does what it says, and leaves on screen what was there.
    await page.click('.sidebar-place[data-place="pulls"]')
    await page.waitForSelector('[data-place="pulls"][aria-current="true"]')
    await row.hover()
    const settle = row.locator('.task-actions button').last()
    const label = await settle.getAttribute('aria-label')
    const { x, y, width: w, height: h } = await settle.boundingBox()
    await page.mouse.click(x + w / 2, y + h / 2)
    await page.waitForFunction(
      ([id, was]) => {
        const button = document.querySelector(`nav.app-sidebar [data-task-id="${id}"] .task-actions button:last-child`)
        return button?.getAttribute('aria-label') !== was
      },
      [taskId, label],
    )
    assert.equal(await page.locator('[data-place="pulls"][aria-current="true"]').count(), 1, `${label} opens nothing`)
    // A page whose process stops is loaded again in the same window. Playwright lets go of a page that crashed, so
    // the new one is read through the app.
    const processId = () =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getOSProcessId())
    const before = await processId()
    await app.evaluate(({ BrowserWindow }) => {
      setTimeout(() => BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer())
    })
    let reopened = false
    for (const until = Date.now() + 20_000; !reopened && Date.now() < until; await delay(200)) {
      const now = await processId()
      if (!now || now === before) continue
      reopened = await app
        .evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(
            `!!document.querySelector('.shell .sidebar-place')`,
          ),
        )
        // The page is still being replaced.
        .catch(() => false)
    }
    assert.equal(reopened, true, 'A page that crashed opens again')
    for (const [name, html] of Object.entries(stylePages))
      assert.equal(
        await app.evaluate(stylePageResult, { html, screenReader: name === 'screenReader' }),
        'survived',
        `This Electron stops on the ${name} page of electron/electron#56405`,
      )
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
