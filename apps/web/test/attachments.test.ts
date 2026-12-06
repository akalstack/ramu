import { createElement, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { Attachment } from '@ramu/shared/types'

vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState: (initial: unknown) => [typeof initial === 'function' ? initial() : initial, vi.fn()],
  useEffect() {},
  useRef: (initial: unknown) => ({ current: initial }),
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key])),
}))
vi.mock('../src/ipc', () => ({ invoke: vi.fn() }))
vi.mock('../src/workspace/HostProvider', () => ({
  HostProvider: ({ children }: { children: ReactNode }) => children,
  useHost: () => ({ id: 'host', invoke: vi.fn(), isLocal: false }),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError() {} }))
import { ArrivingAttachment, Attachments } from '../src/composer/Attachments'
import { keepAttachmentImage } from '../src/composer/attachmentImages'
import { attachWindowViewer, closeWindowViewer, shownWindowViewer } from '../src/chat/windowViewer'

const file: Attachment = {
  id: 'image',
  path: '/attachments/image',
  name: 'Screenshot.png',
  mimeType: 'image/png',
  size: 1024,
}
it.each(['normal', 'small'] as const)('labels the %s attachment preview and remove actions independently', (size) => {
  const html = renderToStaticMarkup(createElement(Attachments, { files: [file], size, onRemove() {} }))
  expect(html).toContain('aria-label="Preview Screenshot.png"')
  expect(html).toContain('aria-label="Remove attachment Screenshot.png"')
  expect(html).toContain('aria-haspopup="dialog"')
})
it('does not offer removal on a sent attachment', () => {
  const html = renderToStaticMarkup(createElement(Attachments, { files: [file] }))
  expect(html).not.toContain('Remove attachment')
  expect(html).toContain('Preview Screenshot.png')
})
it('removes only the requested file and stops the preview click from bubbling', () => {
  const onRemove = vi.fn()
  const group = Attachments({ files: [file], onRemove })
  const itemElement = group.props.children[0][0]
  const item = itemElement.type(itemElement.props)
  function find(node: ReactNode): Record<string, unknown> | undefined {
    if (Array.isArray(node)) return node.map(find).find(Boolean)
    if (!isValidElement<Record<string, unknown>>(node)) return
    if (String(node.props['aria-label']).startsWith('Remove attachment')) return node.props
    return find(node.props.children as ReactNode)
  }
  const remove = find(item)!
  const stopPropagation = vi.fn()
  ;(remove.onClick as (event: unknown) => void)({ stopPropagation })
  expect(stopPropagation).toHaveBeenCalledOnce()
  expect(onRemove).toHaveBeenCalledExactlyOnceWith('image')
})
it('draws a picture this window already holds at once, before the host sends its preview', () => {
  keepAttachmentImage('host', 'image', 'data:image/png;base64,iVBORw0KGgo=')
  const html = renderToStaticMarkup(createElement(Attachments, { files: [file] }))
  expect(html).toContain('src="data:image/png;base64,iVBORw0KGgo="')
})
it("opens the preview in the window's viewer, which outlives the files it was opened from", () => {
  const detach = attachWindowViewer()
  const group = Attachments({ files: [file] })
  const itemElement = group.props.children[0][0]
  itemElement.props.onPreview({ closest: () => null })
  // The message's files are drawn again as it is sent; the viewer was never theirs, so it is still open.
  expect(shownWindowViewer()).not.toBeNull()
  closeWindowViewer()
  detach()
})
it('shows a placeholder, never an empty image, while a picture waits for its preview from the host', () => {
  const html = renderToStaticMarkup(createElement(Attachments, { files: [{ ...file, id: 'not-kept' }] }))
  expect(html).toContain('data-slot="skeleton"')
  expect(html).not.toContain('<img')
})
it('draws a picture on its way to the host from its own bytes, with a spinner and its name', () => {
  const html = renderToStaticMarkup(
    createElement(ArrivingAttachment, {
      file: { key: 'a', name: 'image.png', isImage: true, preview: 'data:image/png;base64,iVBORw0KGgo=' },
    }),
  )
  expect(html).toContain('data-arriving="uploading"')
  expect(html).toContain('aria-busy="true"')
  expect(html).toContain('src="data:image/png;base64,iVBORw0KGgo="')
  expect(html).toContain('data-slot="spinner"')
  expect(html).toContain('aria-label="Adding image.png…"')
  expect(html).not.toContain('Retry')
})
it.each([undefined, '', 'blob:file:///1234'])(
  'keeps a placeholder rather than an image the window cannot draw (%s)',
  (preview) => {
    const html = renderToStaticMarkup(
      createElement(ArrivingAttachment, { file: { key: 'a', name: 'image.png', isImage: true, preview } }),
    )
    expect(html).not.toContain('<img')
    expect(html).toContain('data-slot="skeleton"')
  },
)
it('says a file did not reach the host and offers Retry and Remove', () => {
  const html = renderToStaticMarkup(
    createElement(ArrivingAttachment, {
      file: { key: 'a', name: 'notes.pdf', isImage: false, error: 'The host is offline' },
      onRetry() {},
      onRemove() {},
    }),
  )
  expect(html).toContain('data-arriving="failed"')
  expect(html).toContain('role="alert"')
  expect(html).toContain('Not attached')
  expect(html).toContain('aria-label="Retry adding notes.pdf"')
  expect(html).toContain('aria-label="Remove attachment notes.pdf"')
  expect(html).not.toContain('data-slot="spinner"')
})
