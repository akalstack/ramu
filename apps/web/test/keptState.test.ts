import { act, createElement } from 'react'
import { expect, it } from 'vitest'
import { useKeptState } from '../src/lib/folds'
import { mountFake } from './fakeDom'

it('keeps what is open while a row goes and comes back, apart for each thing it shows', () => {
  let toggle = () => {}
  let shown: boolean | undefined
  function Row({ name }: { name: string }) {
    const [open, setOpen] = useKeptState(name, false)
    toggle = () => void setOpen((value) => !value)
    shown = open
    return createElement('span')
  }
  const draw = (name: string) => {
    const dom = mountFake()
    dom.render(createElement(Row, { name }))
    return dom
  }
  const first = draw('one')
  expect(shown).toBe(false)
  act(toggle)
  expect(shown).toBe(true)
  first.unmount()
  const other = draw('two')
  expect(shown).toBe(false)
  other.unmount()
  draw('one').unmount()
  expect(shown).toBe(true)
})
