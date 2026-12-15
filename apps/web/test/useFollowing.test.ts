// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { useFollowing } from '../src/lib/useFollowing'

it('follows a value changed elsewhere until the person types something else', () => {
  const view = renderHook(({ saved }) => useFollowing(saved), { initialProps: { saved: 'Ana' } })
  view.rerender({ saved: 'Ana B' })
  expect(view.result.current[0]).toBe('Ana B')
  act(() => view.result.current[1]('Mine'))
  view.rerender({ saved: 'Ana C' })
  expect(view.result.current[0]).toBe('Mine')
  // Once saved, or typed back to what is saved, the field follows again.
  act(() => view.result.current[1]('Ana C '))
  view.rerender({ saved: 'Ana D' })
  expect(view.result.current[0]).toBe('Ana D')
})
