import { existsSync } from 'node:fs'
import { chromium, type Page } from 'playwright-core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { browserPickComponentScript, browserPickScript, type PickPoll } from '@ramu/shared/browserPick'

const executable = process.env.RAMU_BROWSER_EXECUTABLE || chromium.executablePath()
const available = existsSync(executable)

const PAGE = `<!doctype html><html><head><title>Shop</title><style>
  .toolbar { display: flex; gap: 8px; padding: 6px 10px; }
  .primary { color: rgb(255, 255, 255); background-color: rgb(20, 90, 200); font-size: 15px; border-radius: 6px; padding: 4px 12px; border: 1px solid rgb(0, 0, 0); }
</style></head><body>
  <header class="toolbar" data-testid="toolbar">
    <button class="btn">Back</button>
    <button class="primary css-1x2y3z">Checkout</button>
  </header>
  <main><ul class="items"><li><span class="name">Tea</span></li><li><span class="name">Cake</span></li></ul>
  <input type="password" name="pin" value="1234"></main>
</body></html>`

let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
let page: Page
beforeAll(async () => {
  if (!available) return
  browser = await chromium.launch({ executablePath: executable })
  page = await browser.newPage({ viewport: { width: 800, height: 600 } })
}, 30_000)
afterAll(async () => {
  await browser?.close()
})

/** Picks the element under `selector` as a person would: start the picker, hover, click, then read the result. */
async function pick(selector: string) {
  expect(await page.evaluate(browserPickScript('start'))).toEqual({ status: 'picking' })
  const box = (await page.locator(selector).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  const highlighted = await page.evaluate(() => !!document.querySelector('ramu-pick'))
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  const result = (await page.evaluate(browserPickScript('poll'))) as PickPoll
  if (result.status !== 'picked') throw new Error(`not picked: ${result.status}`)
  return { ...result, highlighted }
}

it.skipIf(!available)('captures markup, a stable selector, styles, the box model and the box', async () => {
  await page.setContent(PAGE)
  let clicked = false
  await page.exposeFunction('clicked', () => (clicked = true))
  await page.evaluate(() =>
    document
      .querySelector('.primary')!
      .addEventListener('click', () => (window as unknown as { clicked(): void }).clicked()),
  )
  const { element, marker, highlighted } = await pick('.primary')
  expect(highlighted).toBe(true)
  // The click picks; the page never sees it, and the picker is gone afterwards.
  expect(clicked).toBe(false)
  expect(await page.evaluate(() => document.querySelector('ramu-pick'))).toBeNull()
  expect(marker).toMatch(/^[a-z0-9]+$/)
  expect(element).toMatchObject({
    url: 'about:blank',
    title: 'Shop',
    tag: 'button',
    label: '<button.primary>',
    // Unique and short, without the generated class.
    selector: 'button.primary',
    html: '<button class="primary css-1x2y3z">Checkout</button>',
    text: 'Checkout',
    styles: {
      // A flex item is laid out as a block.
      display: 'block',
      color: 'rgb(255, 255, 255)',
      'background-color': 'rgb(20, 90, 200)',
      'font-size': '15px',
      'border-radius': '6px',
      padding: '4px 12px',
    },
    spacing: { margin: [0, 0, 0, 0], border: [1, 1, 1, 1], padding: [4, 12, 4, 12] },
  })
  expect(element.box.width).toBeGreaterThan(40)
  expect(element.box.height).toBeGreaterThan(10)
  expect(Object.keys(element.styles)).not.toContain('opacity')
})

it.skipIf(!available)('finds the same element after the page changes around it', async () => {
  await page.setContent(PAGE)
  const { element } = await pick('li:nth-of-type(2) .name')
  expect(await page.locator(element.selector).textContent()).toBe('Cake')
  // New items above and a new class on the list must not move the selector to another element.
  await page.evaluate(() => {
    document
      .querySelector('header')!
      .insertAdjacentHTML('beforebegin', '<div class="banner"><span class="name">Sale</span></div>')
    document.querySelector('.items')!.classList.add('loaded')
  })
  expect(await page.locator(element.selector).count()).toBe(1)
  expect(await page.locator(element.selector).textContent()).toBe('Cake')

  const { element: button } = await pick('.primary')
  await page.evaluate(() => {
    const header = document.querySelector('header')!
    header.insertAdjacentHTML('afterbegin', '<button class="btn">Menu</button>')
  })
  expect(await page.locator(button.selector).textContent()).toBe('Checkout')
})

it.skipIf(!available)('never sends a password field’s value', async () => {
  await page.setContent(PAGE)
  const { element } = await pick('input[name="pin"]')
  expect(element.selector).toBe('input[name="pin"]')
  expect(element.html).not.toContain('1234')
})

it.skipIf(!available)('stops on Escape without picking', async () => {
  await page.setContent(PAGE)
  await page.evaluate(browserPickScript('start'))
  await page.keyboard.press('Escape')
  expect(await page.evaluate(browserPickScript('poll'))).toEqual({ status: 'cancelled' })
  await page.evaluate(browserPickScript('stop'))
  expect(await page.evaluate(browserPickScript('poll'))).toEqual({ status: 'idle' })
})

it.skipIf(!available)('names the React component and the file its markup was written in', async () => {
  await page.setContent(PAGE)
  // What a React 18 development build leaves on its elements.
  await page.evaluate(() => {
    function Toolbar() {}
    const parent = { type: Toolbar, return: null, _debugSource: { fileName: '/app/src/Toolbar.tsx', lineNumber: 3 } }
    const host = { type: 'button', return: parent, _debugSource: { fileName: '/app/src/Toolbar.tsx', lineNumber: 9 } }
    Object.assign(document.querySelector('.primary')!, { __reactFiber$abc: host })
  })
  const { marker } = await pick('.primary')
  expect(await page.evaluate(browserPickComponentScript(marker))).toEqual({
    name: 'Toolbar',
    source: '/app/src/Toolbar.tsx:9',
  })
  // The mark is gone once read.
  expect(await page.evaluate(() => document.querySelector('[data-ramu-picked]'))).toBeNull()

  // React 19 keeps where an element was created in a stack instead.
  await page.setContent(PAGE)
  await page.evaluate(() => {
    const stack =
      'Error: react-stack-top-frame\n    at exports.jsxDEV (http://localhost:5173/node_modules/.vite/deps/react_jsx-dev-runtime.js?v=1:250:30)\n    at Header (http://localhost:5173/src/Header.tsx?t=17:21:7)'
    const header = { type: { displayName: 'Header' }, return: null }
    const host = { type: 'button', return: header, _debugStack: { stack } }
    Object.assign(document.querySelector('.primary')!, { __reactFiber$xyz: host })
  })
  const second = await pick('.primary')
  expect(await page.evaluate(browserPickComponentScript(second.marker))).toEqual({
    name: 'Header',
    source: '/src/Header.tsx:21',
  })
})
