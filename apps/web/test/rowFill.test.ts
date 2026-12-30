import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { expect, it, vi } from 'vitest'
import { SectionFrame } from '../src/components/stacked-sections'
import { TrayRow } from '../src/composer/ComposerTraySection'

const src = join(import.meta.dirname, '../src')
const css = readFileSync(join(src, 'styles.css'), 'utf8')

/** What a rule says, by its whole selector. */
const rule = (selector: string) => {
  const start = css.indexOf(`\n${selector} {`)
  expect(start, selector).toBeGreaterThan(-1)
  return css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start))
}

/** The strengths of a fill, dark theme first. Every one is the theme's ink, so an installed theme keeps the steps. */
const strengths = (token: string) =>
  [...css.matchAll(new RegExp(`--${token}: rgb\\(var\\(--ink\\) / ([\\d.]+)\\)`, 'g'))].map((match) => Number(match[1]))

/** Two see-through fills of one ink, one over the other. */
const over = (under: number, top: number) => under + top * (1 - under)

it('fills the whole row, whose button and presses reach as far', () => {
  expect(rule('.row-fill')).toContain('position: relative')
  expect(
    rule(".row-fill:is(:hover, [data-menu-open], :has(:focus-visible), :has([aria-haspopup][aria-expanded='true']))"),
  ).toContain('background: var(--row-lit, var(--hover))')
  const main = rule(".row-fill .row-main,\n.row-fill .row-main:is(:hover, :active, [aria-expanded='true'])")
  // A position or a moved box on the button would hold its reach to the button itself.
  for (const line of ['position: static', 'translate: none', 'background: transparent']) expect(main).toContain(line)
  // What stands beside it stays above that reach, or its own press would open the row.
  expect(rule('.row-fill > :not(.row-main)')).toContain('z-index: 1')
  expect(rule('.row-fill .row-main::after')).toMatch(/position: absolute;\s+inset: 0;/)
})

it('lights only the pressed button, not its row', () => {
  expect(rule('.row-fill:has(.row-main:active)')).toContain('var(--pressed)')
  expect(css).not.toContain('.row-fill:active')
})

it('keeps a row, a chosen row and a button on either apart, in dark and light', () => {
  const [hover, button] = [strengths('hover'), strengths('over-row')]
  expect(hover).toHaveLength(2)
  for (const [rest, lit] of [
    [strengths('selected'), strengths('selected-hover')],
    [strengths('row-selected'), strengths('row-selected-hover')],
  ] as const)
    for (const theme of [0, 1]) {
      expect(lit[theme]! - rest[theme]!).toBeGreaterThanOrEqual(0.03 - 1e-9)
      expect(over(lit[theme]!, button[theme]!) - lit[theme]!).toBeGreaterThan(0.08)
      expect(over(hover[theme]!, button[theme]!) - hover[theme]!).toBeGreaterThan(0.08)
    }
})

it('lets the pointer through whichever of a row’s time and buttons is hidden', () => {
  const shown = ':hover, :focus-visible, :has(:focus-visible), [data-menu-open]'
  expect(rule(`.swap-row:not(${shown}) .swap-actions,\n.swap-row:is(${shown}) .swap-rest`)).toMatch(
    /opacity: 0;\s+pointer-events: none;/,
  )
})

/** The classes of every element in the markup that has one of its own words. */
const classed = (html: string, word: string) =>
  [...html.matchAll(/<(\w+)[^>]*class="([^"]*)"/g)].filter((match) => match[2]!.split(' ').includes(word))

it('puts a heading’s own buttons beside the one that folds it', () => {
  const html = renderToStaticMarkup(
    createElement(SectionFrame, {
      label: 'All files',
      actions: createElement('button', { 'aria-label': 'Refresh' }),
      children: 'files',
    }),
  )
  expect(classed(html, 'row-fill')).toHaveLength(1)
  expect(classed(html, 'row-main').map((match) => match[1])).toEqual(['button'])
  const main = html.slice(html.indexOf('row-main'))
  expect(main.indexOf('</button>')).toBeLessThan(main.indexOf('aria-label="Refresh"'))
})

const find = (
  node: ReactNode,
  match: (element: ReactElement<Record<string, unknown>>) => boolean,
): ReactElement<Record<string, unknown>> | undefined => {
  if (Array.isArray(node)) {
    for (const child of node as ReactNode[]) {
      const found = find(child, match)
      if (found) return found
    }
    return undefined
  }
  if (!isValidElement<Record<string, unknown>>(node)) return undefined
  return match(node) ? node : find(node.props.children as ReactNode, match)
}

it('a press on a list row’s button does only what the button says', () => {
  const [open, stop] = [vi.fn(), vi.fn()]
  const row = TrayRow({
    lead: null,
    title: 'pnpm dev',
    onClick: open,
    actions: createElement('button', { onClick: stop }),
  })
  const main = find(row, (element) => String(element.props.className).includes('row-main'))!
  const button = find(row, (element) => element.type === 'button')!
  // The row itself has no press of its own, so nothing a button does can reach it.
  expect((row.props as { onClick?: unknown }).onClick).toBeUndefined()
  ;(button.props.onClick as () => void)()
  expect([open.mock.calls.length, stop.mock.calls.length]).toEqual([0, 1])
  ;(main.props.onClick as () => void)()
  expect([open.mock.calls.length, stop.mock.calls.length]).toEqual([1, 1])
})

it('a row that opens nothing has no fill', () => {
  const html = (onClick?: () => void) =>
    renderToStaticMarkup(createElement(TrayRow, { lead: null, title: 'Done', onClick }))
  expect(classed(html(), 'row-fill')).toHaveLength(0)
  expect(
    classed(
      html(() => {}),
      'row-fill',
    ),
  ).toHaveLength(1)
})

it('every row with a fill says which button is the row’s', () => {
  const missing = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.tsx'))
    .filter((file) => {
      const text = readFileSync(join(src, file), 'utf8')
      const words = new Set<string>()
      const visit = (node: ts.Node) => {
        if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node))
          for (const word of node.text.split(/\s+/)) words.add(word)
        ts.forEachChild(node, visit)
      }
      if (/row-(fill|main)/.test(text))
        visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX))
      return words.has('row-fill') !== words.has('row-main')
    })
  expect(missing).toEqual([])
})
