import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { TranscriptRow } from '../src/chat/TranscriptRow'

const draw = (props: object) => {
  const html = renderToStaticMarkup(createElement(TranscriptRow, { label: 'Tidy up', title: 'Tidy up', ...props }))
  const classes = (mark: string) => {
    const tag = html.match(new RegExp(`<[^>]*${mark}[^>]*>`))![0]
    return tag.match(/class="([^"]*)"/)![1]!.split(' ')
  }
  return { surface: classes('data-transcript-card'), block: classes('data-row-block') }
}

it("fills a card up to its border with the card's own corners, and leaves a plain row its own fill", () => {
  const card = draw({ card: true, onPress: () => {} })
  expect(card.block).toEqual(expect.arrayContaining(['hover:bg-hover', 'rounded-[calc(var(--radius-m)-1px)]', 'p-1']))
  // Room on the card itself would show as a gap between its border and the fill.
  expect(card.surface).toContain('rounded-(--radius-m)')
  expect(card.surface.filter((name) => /^p[xytrbl]?-/.test(name))).toEqual([])
  // One that opens nothing takes no fill.
  expect(draw({ asks: true }).block).not.toContain('hover:bg-hover')

  const plain = draw({ onPress: () => {} })
  expect(plain.block).toEqual(expect.arrayContaining(['hover:bg-hover', 'rounded-(--radius-row)']))
  expect(plain.block).not.toContain('p-1')
})

it('gives what a card asks its whole width, and leads its second line with the state', () => {
  const render = (props: object) =>
    renderToStaticMarkup(
      createElement(TranscriptRow, {
        label: 'Tidy up',
        title: 'Tidy up',
        state: { text: 'Needs you', tone: 'warn' },
        meta: ['Thread', 'ramu'],
        below: createElement('form'),
        ...props,
      }),
    )
  const room = (html: string) => html.match(/<div class="([^"]*)"><form>/)![1]!.split(' ')
  const asks = render({ asks: true, card: true })
  expect(room(asks)).toContain('px-3')
  expect(room(asks)).not.toContain('pl-8')
  expect(asks.indexOf('Needs you')).toBeGreaterThan(asks.indexOf('data-row-meta'))
  expect(asks.indexOf('Needs you')).toBeLessThan(asks.indexOf('Thread'))
  const quiet = render({ card: true })
  expect(room(quiet)).toContain('pl-8')
  expect(quiet.indexOf('Needs you')).toBeLessThan(quiet.indexOf('data-row-meta'))
})

it('cuts what a card asks at two whole lines, with the room under it outside the cut', () => {
  const html = renderToStaticMarkup(
    createElement(TranscriptRow, {
      label: 'Tidy up',
      title: 'Tidy up',
      asks: true,
      line: { text: 'Which branch?', tone: 'warn' },
    }),
  )
  const [, line, cut] = html.match(/<p class="([^"]*)"[^>]*data-row-line=""[^>]*><span class="([^"]*)">/)!
  expect(cut!.split(' ')).toContain('line-clamp-2')
  expect(cut!.split(' ').filter((name) => /^p[xytrbl]?-/.test(name))).toEqual([])
  expect(line).not.toContain('line-clamp')
})
