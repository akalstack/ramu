import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const src = join(import.meta.dirname, '../src')
const read = (file: string) => readFileSync(join(src, file), 'utf8')
const [chat, styles] = [read('chat.css'), read('styles.css')]

/** What a rule says, by its whole selector. */
const rule = (css: string, selector: string) => {
  const start = css.indexOf(`\n${selector} {`)
  expect(start, selector).toBeGreaterThan(-1)
  return css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start))
}

const LINE = '.composer-tray .composer-tray-header,\n.composer-tray .row-fill[data-state-line]'

it('fills a line of the message box’s tray from edge to edge without moving its words', () => {
  const line = rule(chat, LINE)
  // What it gains inside it takes back outside, on every side it reaches past.
  for (const side of ['--line-above, 0px', '--tray-gutter', '--line-below, 0px']) {
    expect(/margin: ([^;]+);/.exec(line)?.[1]).toContain(`calc(-1 * var(${side}))`)
    expect(/padding: ([^;]+);/.exec(line)?.[1]).toContain(`var(${side})`)
  }
  expect(rule(chat, '.composer-tray')).toContain('padding: 2px var(--tray-gutter)')
})

it('gives that line the tray’s own corners at the top, shut and open', () => {
  const tray = /border-radius: (\S+) /.exec(rule(chat, '.composer-tray'))?.[1]
  expect(rule(chat, '.composer-tray > :first-child')).toContain(`--line-corner: ${tray}`)
  const corners = 'border-radius: var(--line-corner, 0) var(--line-corner, 0) 0 0'
  expect(rule(chat, LINE)).toContain(corners)
  const open = rule(chat, '.composer-tray-section:has([data-panel-open]) > .composer-tray-header')
  expect(open).toContain(corners)
  // Its own line and content follow, so it reaches under nothing.
  expect(open).toContain('--line-below: 0px')
})

it('straightens the bottom of a card’s head while the card is open', () => {
  const open = rule(styles, ".card-head:is([aria-expanded='true'], :has(> .row-main[aria-expanded='true']))")
  expect(open).toContain('border-bottom-right-radius: 0')
  expect(open).toContain('border-bottom-left-radius: 0')
})

it('leaves a card’s head no corner of its own beside the shared one', () => {
  const heads = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.tsx'))
    .flatMap((file) => read(file).match(/["'`][^"'`]*\bcard-head\b[^"'`]*["'`]/g) ?? [])
  expect(heads.length).toBeGreaterThanOrEqual(5)
  for (const head of heads) expect(head).not.toMatch(/\brounded-/)
})
