import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { accessLevelIcon } from '../src/chat/AccessLevel'

const lit = (level: 1 | 2 | 3) =>
  [...renderToStaticMarkup(createElement(accessLevelIcon(level))).matchAll(/opacity="([\d.]+)"/g)].map(
    ([, value]) => Number(value) === 1,
  )

it('marks each access mode as a step on one scale: more bars for more done without asking', () => {
  expect(lit(1)).toEqual([true, false, false])
  expect(lit(2)).toEqual([true, true, false])
  expect(lit(3)).toEqual([true, true, true])
})
