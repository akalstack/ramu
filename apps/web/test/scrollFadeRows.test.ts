import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mountFake } from './fakeDom'

vi.mock('../src/i18n', () => ({ useLanguage() {} }))
const { useScrollFade } = await import('../src/views/agent/hooks/useScrollFade')

/** The hook watches the area's size, its lines and its rows' folds; each is fired by hand here. */
const watchers = { sizes: [] as (() => void)[], folds: [] as ((changes: unknown[]) => void)[] }
beforeEach(() => {
  watchers.sizes = []
  watchers.folds = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(run: () => void) {
        watchers.sizes.push(run)
      }
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(private readonly run: (changes: unknown[]) => void) {}
      observe(_: unknown, options: { attributes?: boolean }) {
        if (options.attributes) watchers.folds.push(this.run)
      }
      disconnect() {}
    },
  )
})
afterEach(() => vi.unstubAllGlobals())

const settled = () => new Promise((done) => setTimeout(done))

/** A 100px area of 20px rows, one of which opens to be 200px taller. */
function area(rows: number) {
  let top = 0
  let open: number | null = null
  const el = {
    clientHeight: 100,
    children: [],
    get scrollHeight() {
      return rows * 20 + (open === null ? 0 : 200)
    },
    get scrollTop() {
      return top
    },
    set scrollTop(value: number) {
      top = Math.max(0, Math.min(value, el.scrollHeight - el.clientHeight))
    },
    getAnimations: () => [],
    toggleAttribute() {},
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => (open === null ? null : {}),
    getBoundingClientRect: () => ({ top: 0, bottom: 100 }),
  }
  const row = (index: number) => ({
    hasAttribute: () => open === index,
    getBoundingClientRect: () => ({
      top: index * 20 - top,
      bottom: index * 20 - top + 20 + (open === index ? 200 : 0),
    }),
  })
  const resized = async () => {
    watchers.sizes.forEach((run) => run())
    await settled()
  }
  return {
    el,
    /** Where a row starts in the area. */
    at: (index: number) => index * 20 - top,
    async fold(index: number, opens: boolean) {
      open = opens ? index : null
      el.scrollTop = top
      watchers.folds.forEach((run) => run([{ target: row(index) }]))
      await resized()
    },
    async add() {
      rows += 1
      await resized()
    },
  }
}

async function show(box: ReturnType<typeof area>, stick: boolean) {
  const dom = mountFake()
  function Area() {
    const ref = useScrollFade<HTMLElement>({ stick, rows: true })
    ref.current = box.el as unknown as HTMLElement
    return null
  }
  dom.render(createElement(Area))
  await settled()
  return dom
}

it.each([5, 7, 9])(
  'shows a row opened in a live group (row %i of 10) from its start and leaves it there',
  async (n) => {
    const box = area(10)
    const dom = await show(box, true)
    expect(box.el.scrollTop).toBe(100)
    await box.fold(n, true)
    expect(box.at(n)).toBe(0)
    await box.add()
    expect(box.at(n)).toBe(0)
    dom.unmount()
  },
)

it('follows new calls again once the opened row is closed at the end', async () => {
  const box = area(10)
  const dom = await show(box, true)
  await box.fold(9, true)
  await box.fold(9, false)
  await box.add()
  expect(box.el.scrollTop).toBe(120)
  dom.unmount()
})

it('shows the last row of a settled group from its start when it opens', async () => {
  const box = area(5)
  const dom = await show(box, false)
  await box.fold(4, true)
  expect(box.at(4)).toBe(0)
  dom.unmount()
})
