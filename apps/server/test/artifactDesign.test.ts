import { interactiveHtml } from '@ramu/shared/interactive'
import { chromium } from 'playwright-core'
import { expect, it, vi } from 'vitest'
import { designTokenCss, parseArtifactSource } from '@ramu/shared/artifactSource'
import { openDb } from '../src/db'
import { interactiveBrowserPath } from '../src/interactive/browser'
import { InteractiveStore, withDesignTokens } from '../src/interactive/store'
import { renderDesign } from '../src/interactive/design'

const design = (frames: unknown) => parseArtifactSource({ kind: 'design', frames })

it('checks a design’s frames', () => {
  expect(() => design([])).toThrow('A design needs at least one frame')
  expect(() => design([{ name: 'Tiny', width: 100, height: 300, html: '<p>Hi</p>' }])).toThrow()
})

it('draws each frame at its size with styles that reach only that frame', () => {
  const source = design([
    {
      name: 'Pricing (desktop)',
      width: 1440,
      height: 900,
      html: '<h1>Plans</h1>',
      css: 'h1{color:red}</style><script>',
    },
    { name: 'Pricing (phone)', width: 390, height: 844, html: '<h1>Plans</h1>' },
  ])
  if (source.kind !== 'design') throw new Error('not a design')
  const drawn = renderDesign(source, 'Pricing')
  expect(drawn.html).toContain('style="width:1440px;height:900px"')
  expect(drawn.html).toContain('@scope ([data-ramu-frame="0"]) {h1{color:red}<\\/style><script>}')
  expect(drawn.html).not.toContain('</style><script>')
  expect(drawn.html).toContain('data-ramu-fit="Frame Pricing (phone)"')
  expect(JSON.parse(drawn.files[0]!.content).frames).toHaveLength(2)
})

it('turns a design system’s tokens into the frame’s theme variables, and refuses unsafe values', () => {
  expect(
    designTokenCss({ colors: { primary: '#7652d4', background: '#ffffff' }, fontSans: 'Inter, sans-serif', radius: 6 }),
  ).toBe('<style>:root{--primary:#7652d4;--background:#ffffff;--font-sans:Inter, sans-serif;--radius:6px}</style>')
  expect(() =>
    parseArtifactSource({
      kind: 'design',
      frames: [{ name: 'A', width: 400, height: 300, html: '' }],
      tokens: { colors: { primary: 'red;}body{' } },
    }),
  ).toThrow('Give colors as hex')
  expect(() =>
    parseArtifactSource({
      kind: 'design',
      frames: [{ name: 'A', width: 400, height: 300, html: '' }],
      tokens: { fontSans: 'x;}</style>' },
    }),
  ).toThrow('Name fonts as a CSS font list')
})

it('draws decks and dashboards with the host’s design system, and lets a design keep its own tokens', async () => {
  const db = openDb(':memory:')
  db.exec(
    "INSERT INTO projects(id,name,created_at) VALUES('p','P',0); INSERT INTO tasks(id,project_id,title,mode,status,created_at) VALUES('t','p','T','current','idle',0); INSERT INTO agent_sessions(id,task_id,provider,cwd,state,created_at) VALUES('s','t','codex','/tmp','idle',0)",
  )
  const interactive = new InteractiveStore(
    db,
    vi.fn(),
    vi.fn(async () => ({ screenshot: 'data:image/png;base64,AA==', height: 400, checks: [], errors: [] as string[] })),
  )
  interactive.designSystem = () => ({ colors: { primary: '#ff5500' } })
  const deck = await interactive.preview('s', {
    kind: 'slides',
    slides: [{ layout: 'title', title: 'Hello' }],
    title: 'Deck',
    summary: 'D',
    checks: [],
  } as never)
  expect(interactive.get('s', interactive.publish('s', deck.id, 'r1').id, 1).html).toContain('--primary:#ff5500')
  const own = await interactive.preview('s', {
    kind: 'design',
    frames: [{ name: 'A', width: 400, height: 300, html: '<p>x</p>' }],
    tokens: { colors: { primary: '#00aa00' } },
    title: 'System',
    summary: 'S',
    checks: [],
  } as never)
  const html = interactive.get('s', interactive.publish('s', own.id, 'r2').id, 1).html
  expect(html).toContain('--primary:#00aa00')
  expect(html).not.toContain('--primary:#ff5500')
  db.close()
})

it('places a design system’s style inside an app’s head, never before its doctype', () => {
  const style = '<style>:root{--primary:#ff5500}</style>'
  expect(withDesignTokens('<!doctype html><html><head><title>x</title></head><body></body></html>', style)).toBe(
    `<!doctype html><html><head>${style}<title>x</title></head><body></body></html>`,
  )
  expect(withDesignTokens('<div>app</div>', style)).toBe(`${style}<div>app</div>`)
  expect(withDesignTokens('<div>app</div>', '')).toBe('<div>app</div>')
})

it('keeps a design system’s own fonts as data it carries with it, and its spacing unit', () => {
  const font = Buffer.from('wOF2fake').toString('base64')
  const source = parseArtifactSource({
    kind: 'design',
    frames: [{ name: 'Type', width: 400, height: 300, html: '<p>Aa</p>' }],
    tokens: {
      fontSans: 'Brand Sans, sans-serif',
      spacing: 8,
      fonts: [{ family: 'Brand Sans', path: 'brand.woff2', weight: 600 }],
    },
  })
  if (source.kind !== 'design') throw new Error('not a design')
  const drawn = renderDesign(source, 'Brand', [{ path: 'brand.woff2', content: font, encoding: 'base64' }])
  expect(drawn.problems).toEqual([])
  expect(drawn.html).toContain(
    `@font-face{font-family:"Brand Sans";src:url(data:font/woff2;base64,${font});font-weight:600`,
  )
  expect(drawn.html).toContain('--space:8px')
  const stored = JSON.parse(drawn.files[0]!.content) as { tokens: { fonts: { data?: string; path?: string }[] } }
  expect(stored.tokens.fonts[0]).toMatchObject({ data: `data:font/woff2;base64,${font}` })
  expect(stored.tokens.fonts[0]!.path).toBeUndefined()
  expect(renderDesign(source, 'Brand', []).problems).toEqual([
    'brand.woff2 is not a WOFF2, WOFF, TTF or OTF file sent in files with encoding base64.',
  ])
  expect(() =>
    parseArtifactSource({
      kind: 'design',
      frames: [{ name: 'A', width: 400, height: 300, html: '' }],
      tokens: { fonts: [{ family: 'X', data: 'data:font/woff2;base64,AA);}body{' }] },
    }),
  ).toThrow()
})

it.skipIf(!interactiveBrowserPath())(
  'fits frames to a phone without changing their layout, shows one at full size on request, and exports them whole',
  async () => {
    const source = design([
      { name: 'Desktop', width: 1440, height: 900, html: '<h1>Plans</h1>' },
      { name: 'Small', width: 240, height: 200, html: '<p>Hi</p>' },
    ])
    if (source.kind !== 'design') throw new Error('not a design')
    // The stored document, as published before frames fitted.
    const { html } = renderDesign(source, 'Pricing')
    const browser = await chromium.launch({ executablePath: interactiveBrowserPath()!, headless: true })
    try {
      const page = await browser.newPage({ viewport: { width: 330, height: 740 } })
      const measure = () =>
        page.evaluate(() => {
          const canvas = document.querySelector<HTMLElement>('.ramu-canvas')!
          const [wide, small] = [...document.querySelectorAll<HTMLElement>('[data-ramu-frame]')]
          return {
            scrolls: canvas.scrollWidth > canvas.clientWidth + 1,
            room: canvas.clientWidth,
            wide: Math.round(wide!.getBoundingClientRect().width),
            layout: wide!.offsetWidth,
            small: small!.style.transform,
            buttons: [...document.querySelectorAll('button')].map((button) => !button.hidden),
            gap: Math.round(small!.getBoundingClientRect().top - wide!.getBoundingClientRect().bottom),
          }
        })
      await page.setContent(interactiveHtml(html, 'shown'))
      const fitted = await measure()
      expect(fitted).toMatchObject({ scrolls: false, layout: 1440, small: '', buttons: [true, false] })
      expect(fitted.wide).toBe(fitted.room)
      expect(fitted.gap).toBeLessThan(100)
      await page.getByRole('button', { name: '100% · Desktop' }).click()
      expect(await measure()).toMatchObject({ scrolls: true, small: '', buttons: [true, false] })
      await page.getByRole('button', { name: '100% · Desktop' }).click()
      expect(await measure()).toEqual(fitted)
      await page.setViewportSize({ width: 1600, height: 900 })
      await expect.poll(measure).toMatchObject({ scrolls: false, buttons: [false, false] })
      await page.setViewportSize({ width: 330, height: 740 })
      await page.setContent(interactiveHtml(html, 'export'))
      expect(await page.locator('button').count()).toBe(0)
      expect((await page.locator('[data-ramu-frame]').first().boundingBox())!.width).toBeGreaterThanOrEqual(1440)
    } finally {
      await browser.close()
    }
  },
  30_000,
)
