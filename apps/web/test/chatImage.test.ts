// @vitest-environment jsdom
import { fireEvent } from '@testing-library/dom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

vi.mock('../src/ipc', () => ({ invoke: vi.fn() }))
vi.mock('../src/chat/ImageCanvas', () => ({ ImageCanvas: () => null }))
vi.mock('../src/chat/ViewerDialog', () => ({ ViewerAction: () => null, ViewerDialog: () => null }))
import { ChatMarkdownImage, conversationImages } from '../src/chat/ChatImage'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values?: Record<string, string>) => text.replace('{0}', values?.['0'] ?? ''),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke: vi.fn(() => new Promise(() => {})) }) }))

const render = (src: string, taskId?: string) =>
  renderToStaticMarkup(createElement(ChatMarkdownImage, { src, alt: 'Home page', taskId }))

it('draws a web image at once as a control that opens it larger', () => {
  const html = render('https://example.com/home.png')
  expect(html).toContain('src="https://example.com/home.png"')
  expect(html).toContain('aria-label="Open Home page larger"')
})

it('waits for a workspace image from the host instead of pointing the page at a path it cannot read', () => {
  const html = render('screens/home.png', 'task')
  expect(html).not.toContain('<img')
  expect(html).toContain('Home page')
})

it('holds the frame of a picture while it loads, so the text under it does not move down when it arrives', () => {
  // Loading in the page: the image box is already as tall as the picture will settle.
  expect(render('https://example.com/home.png')).toMatch(/<img[^>]*class="[^"]*\bh-80\b[^"]*aspect-\[8\/5\]/)
  // Fetching from the host: the same frame, named for assistive technology.
  const waiting = render('screens/home.png', 'task')
  expect(waiting).toMatch(/role="img"[^>]*aria-label="Home page"[^>]*class="[^"]*\bh-80\b/)
  // A thumbnail sized by its caller keeps its own size from the start.
  const thumb = renderToStaticMarkup(
    createElement(ChatMarkdownImage, { src: 'https://example.com/a.png', alt: 'A', className: 'size-16' }),
  )
  expect(thumb).toContain('class="size-16"')
})

it('never points the page at a workspace path outside a thread', () => {
  expect(render('screens/home.png')).not.toContain('<img')
})

it('steps through the pictures of the same conversation in reading order, and leaves a lone picture alone', () => {
  const picture = (src: string, alt: string) => ({ currentSrc: src, src, alt }) as unknown as HTMLImageElement
  const images = [picture('a.png', 'First'), picture('b.png', 'Second'), picture('c.png', 'Third')]
  const region = { querySelectorAll: () => images }
  const row = { closest: (selector: string) => (selector === '[role="region"]' ? region : null) }
  const opener = {
    closest: (selector: string) => (selector === '[data-transcript-row]' ? row : null),
    contains: (node: unknown) => node === images[1],
  } as unknown as HTMLElement
  expect(conversationImages(opener, { src: 'b.png', alt: 'Second' })).toEqual({
    images: [
      { src: 'a.png', alt: 'First' },
      { src: 'b.png', alt: 'Second' },
      { src: 'c.png', alt: 'Third' },
    ],
    index: 1,
  })
  const alone = { closest: () => null, contains: () => false } as unknown as HTMLElement
  expect(conversationImages(alone, { src: 'x.png', alt: 'Only' })).toEqual({
    images: [{ src: 'x.png', alt: 'Only' }],
    index: 0,
  })
})

it('lays a picture seen before out at its own size from the first frame, so reopening a thread does not jump', () => {
  const src = 'https://example.com/small.png'
  const view = document.createElement('div')
  const open = () => {
    const root = createRoot(view)
    act(() => root.render(createElement(ChatMarkdownImage, { src, alt: 'Small' })))
    return { root, img: view.querySelector('img')! }
  }
  const first = open()
  Object.defineProperties(first.img, { naturalWidth: { value: 120 }, naturalHeight: { value: 80 } })
  act(() => void fireEvent.load(first.img))
  act(() => first.root.unmount())
  const again = open()
  expect(again.img.className).not.toMatch(/(^| )h-80/)
  expect(again.img.style.width).toBe('120px')
  expect(again.img.style.aspectRatio).toBe('120 / 80')
  act(() => again.root.unmount())
})
