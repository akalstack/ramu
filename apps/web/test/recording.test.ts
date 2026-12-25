import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { ThreadRecording } from '@ramu/shared/recording'

const invoke = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_match, key: string) => String(values[key])),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke }) }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/composer/Attachments', () => ({
  Attachments: ({ files }: { files: { name: string }[] }) => createElement('video', {}, files[0]!.name),
}))
vi.mock('@/components/desktop-button', () => ({
  Button: (props: { onClick(): void; children: unknown }) => {
    pressed = props.onClick
    return createElement('button', {}, props.children as ReactElement)
  },
}))
let pressed: (() => void) | undefined
const { RecordingCard } = await import('../src/chat/RecordingCard')
const { RecordingNote } = await import('../src/chat/RecordingNote')

const done: ThreadRecording = {
  id: 'r',
  kind: 'device',
  name: 'iPhone 17',
  endedBy: 'agent',
  seconds: 4.2,
  frames: 61,
  averageFps: 14.5,
  peakFps: 60,
  video: { id: 'v', name: 'iPhone 17.mp4', size: 1, mimeType: 'video/mp4', path: '/v' },
}
const card = (recording: ThreadRecording) => renderToStaticMarkup(createElement(RecordingCard, { recording }))

const facts = (html: string) =>
  (/data-row-meta="">(.*?)<\/div>/.exec(html)?.[1] ?? '').replace(/<[^>]+>/g, '').replaceAll('\u00a0', ' ')

it('shows a finished recording with its video and what it really measured', () => {
  const html = card(done)
  expect(html).toContain('Recording of iPhone 17')
  expect(html).toContain('iPhone 17.mp4')
  expect(facts(html)).toBe('Recording · 4.2s · 61 frames · up to 60 frames a second')
  expect(html).not.toContain('You stopped it')
  expect(facts(card({ ...done, endedBy: 'person' }))).toMatch(/up to 60 frames a second · You stopped it$/)
})

it('says why a recording has no video instead of claiming frames it does not have', () => {
  const { video: _video, ...rest } = done
  const html = card({ ...rest, endedBy: 'run', frames: 0, error: 'The recording ended before any picture arrived.' })
  expect(html).toContain('The recording ended before any picture arrived.')
  expect(html).toContain('Stopped when the agent finished')
  expect(html).not.toContain('frames')
})

it('says what is recorded, and stops just that recording, but offers no Stop to a view-only device', () => {
  const recording = { id: 'now', kind: 'browser' as const, name: 'Checkout', startedAt: 1 }
  const note = (readOnly: boolean) =>
    renderToStaticMarkup(createElement(RecordingNote, { taskId: 'task', recording, readOnly }))
  expect(note(true)).toContain('Recording Checkout')
  expect(note(true)).not.toContain('Stop recording')
  expect(note(false)).toContain('Stop recording')
  pressed!()
  expect(invoke).toHaveBeenCalledWith('recordings.stop', 'task', 'now')
})
