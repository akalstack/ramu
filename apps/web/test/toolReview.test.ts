// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

const world = vi.hoisted(() => ({ activeHost: 'server', select: vi.fn(), open: vi.fn() }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => world }))
vi.mock('../src/connectors/openToolSettings', () => ({ openToolSettings: world.open }))
import { useToolReview } from '../src/connectors/useToolReview'

it('reviews this computer’s tools on this computer, though another host was on screen', () => {
  const { result, rerender } = renderHook(() => useToolReview())
  act(() => result.current('local', 'skills'))
  expect(world.select).toHaveBeenCalledWith('local', { kind: 'host' })
  expect(world.open).not.toHaveBeenCalled()
  world.activeHost = 'local'
  rerender()
  expect(world.open).toHaveBeenCalledExactlyOnceWith('skills')
  rerender()
  expect(world.open).toHaveBeenCalledOnce()
})
