import { beforeEach, expect, it, vi } from 'vitest'
import { slide } from '../src/lib/slide'

const state = vi.hoisted(() => ({ reduced: false }))
vi.mock('../src/workspace/panelMotion', () => ({ reducedMotion: () => state.reduced }))

type Frame = Record<string, string | number>
class FakeAnimation {
  onfinish: (() => void) | null = null
  oncancel: (() => void) | null = null
  constructor(
    public frames: Frame[],
    public options: KeyframeAnimationOptions,
  ) {}
  cancel = vi.fn()
}

function section(midway?: { height: string; opacity: string; transform: string }) {
  const animations: FakeAnimation[] = []
  const el = {
    scrollHeight: 120,
    offsetHeight: 120,
    style: { overflow: '', contain: '' },
    getAnimations: () => animations.slice(),
    animate(frames: Frame[], options: KeyframeAnimationOptions) {
      const animation = new FakeAnimation(frames, options)
      animations.splice(0, animations.length, animation)
      return animation
    },
  }
  vi.stubGlobal('getComputedStyle', () => midway ?? { height: '120px', opacity: '1', transform: 'none' })
  return { el: el as unknown as HTMLElement, animations }
}

beforeEach(() => {
  state.reduced = false
})

it('opens from nothing and closes a little faster than it opened', () => {
  const { el, animations } = section()
  slide(el, true)
  expect(animations[0]!.frames[0]).toMatchObject({ height: '0px', opacity: 0 })
  expect(animations[0]!.frames[1]).toMatchObject({ height: '120px', opacity: 1 })
  const opening = animations[0]!.options.duration as number
  slide(el, false)
  expect(animations[0]!.options.duration as number).toBeLessThan(opening)
})

it('turns around from where it is when closed mid-open, instead of jumping', () => {
  const { el, animations } = section({ height: '48px', opacity: '0.4', transform: 'matrix(1, 0, 0, 1, 0, -3)' })
  slide(el, true)
  const first = animations[0]!
  slide(el, false)
  expect(first.cancel).toHaveBeenCalled()
  expect(animations[0]!.frames[0]).toEqual({ height: '48px', opacity: 0.4, transform: 'matrix(1, 0, 0, 1, 0, -3)' })
  expect(animations[0]!.frames[1]).toMatchObject({ height: '0px', opacity: 0 })
})

it('keeps the running slide clipped when the replaced one reports its cancel late', () => {
  const { el, animations } = section({ height: '48px', opacity: '0.4', transform: 'none' })
  const done = vi.fn()
  slide(el, false, done)
  const closing = animations[0]!
  slide(el, true)
  closing.oncancel?.()
  closing.onfinish?.()
  expect(el.style.overflow).toBe('hidden')
  expect(done).not.toHaveBeenCalled()
  animations[0]!.onfinish?.()
  expect(el.style.overflow).toBe('')
})

it('settles at once with reduced motion', () => {
  state.reduced = true
  const { el, animations } = section()
  const done = vi.fn()
  slide(el, false, done)
  expect(done).toHaveBeenCalledOnce()
  expect(animations).toHaveLength(0)
})
