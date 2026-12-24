import test from 'node:test'
import assert from 'node:assert/strict'
import { indonesian } from '../../../packages/shared/src/locales/id.ts'
import { NOTHING_CASES, SEARCH_CASES } from '../../../packages/shared/test/settingsSearchQueries.ts'
import { searchSettings } from '../src/runtime/settingsModel.ts'

// The desktop's query list, for the rows this phone has.
const rows = (query, say) => searchSettings(query, null, say).filter((hit) => !hit.page)
const onPhone = new Set(
  [...new Set(SEARCH_CASES.flatMap((item) => item.expect))].filter((title) =>
    rows(title).some((hit) => hit.title === title),
  ),
)

test('the phone shows the row each realistic query is after first', () => {
  const misses = []
  let asked = 0
  for (const { query, expect, id } of SEARCH_CASES) {
    const wanted = expect.filter((title) => onPhone.has(title))
    if (!wanted.length) continue
    asked++
    const first = rows(query, id ? (text) => indonesian[text] ?? text : undefined)[0]
    if (!wanted.includes(first?.title)) misses.push(`${id ? '[id] ' : ''}${query} → ${first?.title ?? '(nothing)'}`)
  }
  assert.ok(asked > 60, `${asked} queries reach rows on the phone`)
  assert.deepEqual(misses, [])
  for (const query of NOTHING_CASES) assert.deepEqual(searchSettings(query, null), [], query)
})

test('matched text is marked in the title, or in the help where only that matched', () => {
  const [byTitle] = rows('quiet')
  assert.equal(byTitle.hits.map((i) => byTitle.title[i]).join(''), 'Quiet')
  const byHelp = rows('sooner').find((hit) => hit.excerpt)
  assert.equal(byHelp.excerpt.hits.map((i) => byHelp.excerpt.text[i]).join(''), 'sooner')
})

test('typing Cursor still finds the Grok Build row on Providers', () => {
  const hits = searchSettings('cursor', null).map((hit) => `${hit.section}: ${hit.title}`)
  assert.ok(hits.includes('providers: Grok Build'), hits.join(', '))
})
