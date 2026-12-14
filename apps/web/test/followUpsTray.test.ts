import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { FollowUpsSection } from '../src/ramu/FollowUps'

vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage: () => 'en' }))
vi.mock('@/components/desktop-button', () => ({
  Button: ({ variant: _variant, ...props }: ComponentProps<'button'> & { variant?: string }) =>
    createElement('button', props),
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({
    tasks: [{ id: 'a', title: 'A long thread name that must not be cut short', status: 'running' }],
  }),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke: vi.fn() }) }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/Menu', () => ({ Dialog: () => null }))

it('names the tray once and says where each awaited thread stands, keeping the note behind the label', () => {
  const note = 'Once it reports, check the fix on both hosts.'
  const html = renderToStaticMarkup(
    createElement(FollowUpsSection, {
      followUps: [{ id: 'f', note, label: 'Check the fix', threadIds: ['a', 'b'], reported: ['b'], createdAt: 1 }],
      done: [],
      readOnly: false,
    }),
  )
  expect(html.match(/Follow-ups<span/g)).toHaveLength(1)
  expect(html).toContain('A long thread name that must not be cut short: Working')
  expect(html).toContain('a thread: Reported')
  expect(html).toContain('aria-expanded="false" title="Show note"')
  expect(html).not.toContain(note)
  // Several threads at work must not spin: each has a still mark and says Working in the running colour.
  expect(html).not.toContain('animate-spin')
  expect(html).toMatch(/text-\(--run\)">· (<!-- -->)?Working/)
  // Cancel is always drawn, not only under the pointer.
  expect(html.match(/<button[^>]*aria-label="Cancel follow-up"[^>]*>/)?.[0]).not.toContain('opacity-0')
})
