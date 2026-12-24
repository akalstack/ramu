// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values?: Record<string, string>) => text.replace('{0}', values?.['0'] ?? ''),
}))
globalThis.ResizeObserver ??= class {
  observe() {}
  disconnect() {}
} as unknown as typeof ResizeObserver
import { ImageCanvas, type ImageNavigation } from '../src/chat/ImageCanvas'

let root: ReturnType<typeof createRoot> | undefined
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  document.body.innerHTML = ''
})

const draw = (navigation?: Partial<ImageNavigation>, props: { arrowsNeedFocus?: boolean } = {}) => {
  act(() => root?.unmount())
  const onStep = vi.fn()
  const element = document.createElement('div')
  // As the viewer's dialog does, the canvas's parent keeps arrow keys from bubbling to the window.
  element.addEventListener('keydown', (event) => event.key.startsWith('Arrow') && event.stopPropagation())
  document.body.append(element)
  root = createRoot(element)
  act(() =>
    root!.render(
      createElement(ImageCanvas, {
        src: 'a.png',
        alt: 'A',
        ...props,
        navigation: navigation && {
          index: 0,
          count: 2,
          previousLabel: 'Previous image',
          nextLabel: 'Next image',
          onStep,
          ...navigation,
        },
      }),
    ),
  )
  const toolbar = element.querySelector<HTMLElement>('[role="toolbar"]')!
  const button = (label: string) => toolbar.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  // A titled button stays focusable while disabled, so Base UI marks it rather than setting `disabled`.
  const off = (label: string) => button(label)!.hasAttribute('data-disabled')
  const press = (key: string) =>
    act(() => {
      element.querySelector('[role="region"]')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    })
  return { element, toolbar, button, off, press, onStep }
}

it('leads the zoom toolbar with previous and next side by side, then the position', () => {
  const { toolbar, button, off } = draw({ index: 1, count: 3 })
  const buttons = [...toolbar.querySelectorAll('button')]
  expect(buttons[0]).toBe(button('Previous image'))
  expect(buttons[1]).toBe(button('Next image'))
  expect(button('Next image')!.nextElementSibling!.textContent).toBe('2 / 3')
  expect(off('Previous image')).toBe(false)
  expect(off('Next image')).toBe(false)
})

it('steps by click and arrow key, and disables the arrow at each end', () => {
  const first = draw({ index: 0, count: 2 })
  expect(first.off('Previous image')).toBe(true)
  act(() => first.button('Next image')!.click())
  expect(first.onStep).toHaveBeenLastCalledWith(1)
  first.press('ArrowLeft')
  expect(first.onStep).toHaveBeenLastCalledWith(-1)

  const last = draw({ index: 1, count: 2 })
  expect(last.off('Next image')).toBe(true)
  act(() => last.button('Previous image')!.click())
  expect(last.onStep).toHaveBeenLastCalledWith(-1)
})

it('shows no arrows for a lone picture', () => {
  expect(draw().button('Previous image')).toBeNull()
  expect(draw({ count: 1 }).button('Next image')).toBeNull()
})

it('pans a zoomed picture with the arrow keys instead of stepping', () => {
  // A frame with a size, measured as soon as it is watched, so the picture has something to be zoomed in.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private measure: () => void) {}
      observe() {
        this.measure()
      }
      disconnect() {}
    },
  )
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300)
  const { element, press, onStep } = draw({ index: 1, count: 3 })
  const image = element.querySelector('img')!
  Object.defineProperties(image, { naturalWidth: { value: 1600 }, naturalHeight: { value: 1200 } })
  act(() => {
    image.dispatchEvent(new Event('load'))
  })
  press('1')
  const before = image.style.transform
  press('ArrowRight')
  expect(onStep).not.toHaveBeenCalled()
  expect(image.style.transform).not.toBe(before)
  press('0')
  press('ArrowRight')
  expect(onStep).toHaveBeenCalledWith(1)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('takes the arrow keys only with the focus in it when it shares the window', () => {
  const { element, onStep } = draw({ index: 0, count: 2 }, { arrowsNeedFocus: true })
  const press = (target: Element) =>
    act(() => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
  const tree = document.body.appendChild(document.createElement('button'))
  press(tree)
  expect(onStep).not.toHaveBeenCalled()
  press(element.querySelector('[role="region"]')!)
  expect(onStep).toHaveBeenCalledWith(1)
})
