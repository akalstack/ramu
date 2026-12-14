import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Input, Textarea } from '../src/components/desktop-input'
import { SearchField } from '../src/components/search-field'

const classesOf = (html: string) => html.match(/class="([^"]*)"/)![1]!.split(' ')

it('sizes a field to line up with the buttons beside it, and lets an inline rename keep its row', () => {
  const field = classesOf(renderToStaticMarkup(createElement(Input, { 'aria-label': 'Name' })))
  // A field has the control corner like the buttons beside it; only the search field is a capsule.
  expect(field).toEqual(
    expect.arrayContaining(['h-8!', 'min-h-8!', 'px-2.5', 'rounded-(--radius-control)!', 'bg-(--field)']),
  )
  expect(field.some((name) => name.includes('radius-full'))).toBe(false)
  const small = classesOf(renderToStaticMarkup(createElement(Input, { size: 'sm', 'aria-label': 'Filter' })))
  expect(small).toEqual(expect.arrayContaining(['h-7!', 'min-h-7!', 'rounded-(--radius-control)!']))
  const inline = renderToStaticMarkup(createElement(Input, { size: 'inline', 'aria-label': 'Rename' }))
  expect(inline).toContain('data-size="inline"')
  expect(classesOf(inline).some((name) => /^(min-)?h-.*!$/.test(name))).toBe(false)
  // A rename inside a row and a field of several lines keep the 8px corner.
  expect(classesOf(inline)).toContain('rounded-(--radius-s)')
  const notes = classesOf(renderToStaticMarkup(createElement(Textarea, { 'aria-label': 'Notes' })))
  expect(notes).toContain('rounded-(--radius-s)')
  expect(notes.some((name) => name.includes('radius-full'))).toBe(false)
})

it('marks focus with the neutral edge and an invalid field with the error edge, without a glow', () => {
  for (const html of [
    renderToStaticMarkup(createElement(Input, { 'aria-label': 'Name', 'aria-invalid': true })),
    renderToStaticMarkup(createElement(Textarea, { 'aria-label': 'Notes' })),
  ]) {
    const list = classesOf(html)
    expect(list).toEqual(
      expect.arrayContaining([
        'focus-visible:border-line-2',
        'focus-visible:ring-0',
        'aria-invalid:border-bad',
        'aria-invalid:ring-0',
        'placeholder:text-text-3',
        'disabled:opacity-40',
      ]),
    )
    expect(list).not.toContain('focus-visible:ring-3')
  }
})

it('draws the toolbar search field as a capsule among chips, and a form search field with the fields corner', () => {
  const field = (size: 'sm' | 'default') => {
    const html = renderToStaticMarkup(
      createElement(SearchField, { size, label: 'Search', value: '', onChange: () => {} }),
    )
    return classesOf(html.slice(html.indexOf('<input')))
  }
  expect(field('sm')).toContain('rounded-(--radius-full)!')
  expect(field('sm')).not.toContain('rounded-(--radius-control)!')
  expect(field('default')).toContain('rounded-(--radius-control)!')
  expect(field('default')).not.toContain('rounded-(--radius-full)!')
})
