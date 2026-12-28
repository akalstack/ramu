import { expect, it } from 'vitest'
import { occurrencesIn, readMarkdown, readNeedle } from '../src/chat/readText'

const read = (source: string) => readMarkdown(source).text.trim()

it('reads Markdown as it is drawn', () => {
  expect(read('Some **bold** and _quiet_ ~~old~~ words')).toBe('some bold and quiet old words')
  expect(read('See [the **guide**](https://x.test/a_(b) "Guide") now')).toBe('see the guide now')
  expect(read('![a shot](x.png)After')).toBe('after')
  expect(read('Run `pnpm *test*` and snake_case_name, 2 * 3')).toBe('run pnpm *test* and snake_case_name, 2 * 3')
  expect(read('# Title\n\n- one\n- [x] two\n1. three\n> said')).toBe('title one two three said')
  expect(read('```ts\nconst a = **b**\n```\nend')).toBe('const a = **b** end')
  expect(read('| A | B |\n|---|:--|\n| one | `two` |')).toBe('a b one two')
  expect(read('\\*not bold\\* and <https://x.test/y>')).toBe('*not bold* and https://x.test/y')
})

it('finds words across bold text, links and line ends, and says where they stand in the source', () => {
  const source = 'The **send** [button](https://x.test) waits\nfor files'
  const { text, at } = readMarkdown(source)
  const [found] = occurrencesIn(text, readNeedle('Send  button waits for'))
  expect(source.slice(at[found!], at[found!]! + 4)).toBe('send')
  expect(occurrencesIn(readMarkdown('[x](https://x.test/button)').text, 'button')).toEqual([])
  expect(occurrencesIn('aaaa', 'aa')).toEqual([0, 2])
  expect(occurrencesIn('abc', '')).toEqual([])
})
