import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Section } from '../src/workspace/summaryParts'

const render = (props: Parameters<typeof Section>[0]) => renderToStaticMarkup(createElement(Section, props))

it('draws a group with a plain label and its rows', () => {
  const html = render({ label: 'Changes', children: createElement('p', null, 'row') })
  expect(html).toContain('<h3')
  expect(html).toContain('>Changes</h3>')
  expect(html).toContain('<p>row</p>')
  expect(html).not.toContain('aria-expanded')
})

it('hides a group whose body holds nothing, so an empty goal leaves no heading behind', () => {
  expect(render({ label: 'Goal' })).toContain('[&amp;:not(:has(.section-body_&gt;_*))]:hidden')
})

it('folds a group by its label and keeps its rows out of sight while folded', () => {
  const open = render({
    label: 'Sources',
    onToggle: () => {},
    collapsed: false,
    children: createElement('p', null, 'row'),
  })
  expect(open).toContain('aria-expanded="true"')
  const folded = render({
    label: 'Sources',
    onToggle: () => {},
    collapsed: true,
    children: createElement('p', null, 'row'),
  })
  expect(folded).toContain('aria-expanded="false"')
  expect(folded).toMatch(/class="[^"]*section-body[^"]*\bhidden\b/)
})
