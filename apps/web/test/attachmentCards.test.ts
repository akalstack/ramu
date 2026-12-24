// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Attachment } from '@ramu/shared/types'

vi.mock('../src/ipc', () => ({ invoke: vi.fn(), copyText: vi.fn() }))
vi.mock('../src/workspace/HostProvider', () => ({
  HostProvider: ({ children }: { children: unknown }) => children,
  useHost: () => ({ id: 'host', invoke: () => Promise.resolve(null), isLocal: false }),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError() {} }))
import { ArrivingAttachment, Attachments } from '../src/composer/Attachments'

const LONG = 'Quarterly revenue report for the whole region, reviewed final v12.xlsx'
const file = (name: string, mimeType = 'text/plain'): Attachment => ({
  id: name,
  path: `/attachments/${name}`,
  name,
  mimeType,
  size: 10 * 1024,
})
afterEach(cleanup)

it('keeps the end of a long file name in view, and names the whole file to assistive technology', () => {
  const { container } = render(createElement(Attachments, { files: [file(LONG)], onRemove() {} }))
  const parts = [...container.querySelectorAll('[aria-hidden=true]')].map((part) => part.textContent)
  expect(parts).toContain('al v12.xlsx'.padStart(12, 'n'))
  expect(screen.getByRole('button', { name: `Preview ${LONG}` })).toBeTruthy()
})

it('shows the size of a file quietly beside its name, on one row', () => {
  const { container } = render(createElement(Attachments, { files: [file('Pasted text.txt')], onRemove() {} }))
  const card = container.querySelector('[data-slot=attachment]')!
  expect(card.textContent).toMatch(/Pasted text\.txt10\s?kB/i)
  expect(card.querySelector('[data-slot=attachment-media]')).toBeNull()
})

it('removes the chosen file without opening its preview, and offers nothing to remove once sent', () => {
  const onRemove = vi.fn()
  const files = [file('a.txt'), file('b.txt')]
  const { rerender } = render(createElement(Attachments, { files, onRemove }))
  const remove = screen.getByRole('button', { name: 'Remove attachment b.txt' })
  remove.focus()
  // In the tab order while it waits for the pointer, so the keyboard reaches it.
  expect(document.activeElement).toBe(remove)
  fireEvent.click(remove)
  expect(onRemove).toHaveBeenCalledExactlyOnceWith('b.txt')
  expect(screen.queryByRole('dialog')).toBeNull()
  rerender(createElement(Attachments, { files }))
  expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull()
})

it('draws a picture as a thumbnail, or as a chip with its name where the row is small', () => {
  const files = [file('Screenshot.png', 'image/png')]
  const { container, rerender } = render(createElement(Attachments, { files }))
  expect(container.querySelector('[data-orientation=vertical]')).toBeTruthy()
  rerender(createElement(Attachments, { files, size: 'small' }))
  expect(container.querySelector('[data-orientation=vertical]')).toBeNull()
  expect(container.textContent).toContain('Screenshot.png')
})

it('names a picture that did not arrive, with Retry and Remove in reach', () => {
  const onRetry = vi.fn()
  const onRemove = vi.fn()
  render(
    createElement(ArrivingAttachment, {
      file: { key: 'a', name: 'Screenshot.png', isImage: true, error: 'The host is offline' },
      onRetry,
      onRemove,
    }),
  )
  expect(screen.getByRole('alert').textContent).toContain('Screenshot.pngNot attached')
  fireEvent.click(screen.getByRole('button', { name: 'Retry adding Screenshot.png' }))
  fireEvent.click(screen.getByRole('button', { name: 'Remove attachment Screenshot.png' }))
  expect(onRetry).toHaveBeenCalledOnce()
  expect(onRemove).toHaveBeenCalledOnce()
})
