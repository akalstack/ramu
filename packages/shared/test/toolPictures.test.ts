import { expect, it } from 'vitest'
import { isToolPicture, parseToolPicture, toolPictureOf, withoutToolPictures } from '../src/chat/toolPictures'
import type { AgentEvent } from '../src/types'

const data = 'A'.repeat(10_000)
const result = (toolUseId = 'call/1', content: unknown[] = [{ type: 'image', mimeType: 'image/png', data }]) =>
  ({ kind: 'tool-result', toolUseId, summary: 'Done', isError: false, content }) as AgentEvent

const referenceOf = (event: AgentEvent, index = 0) => {
  const item = event.kind === 'tool-result' ? event.content?.[index] : undefined
  return item?.type === 'image' ? (item.uri ?? '') : ''
}

it('leaves a large picture out and gives exactly that picture back', () => {
  const event = result('call/1', [
    { type: 'text', text: 'Saved' },
    { type: 'image', mimeType: 'image/png', data },
  ])
  const brief = withoutToolPictures('session', 12, event)
  expect(JSON.stringify(brief).length).toBeLessThan(400)
  const picture = parseToolPicture(referenceOf(brief, 1))!
  expect(picture).toEqual({ sessionId: 'session', seq: 12, index: 1, toolUseId: 'call/1' })
  expect(toolPictureOf(event, picture)).toEqual({ mimeType: 'image/png', data })
  // The event itself is not touched, and leaving them out again changes nothing.
  expect(JSON.stringify(event)).toContain(data)
  expect(withoutToolPictures('session', 12, brief)).toBe(brief)
})

it('keeps small pictures, pictures with an address and everything else as they are', () => {
  for (const event of [
    result('a', [{ type: 'image', mimeType: 'image/png', data: 'AAAA' }]),
    result('a', [{ type: 'image', mimeType: 'image/png', data, uri: 'https://example.com/a.png' }]),
    result('a', [{ type: 'text', text: data }]),
    { kind: 'text', text: data } as AgentEvent,
  ])
    expect(withoutToolPictures('s', 1, event)).toBe(event)
})

it('never gives another picture once a rewind has put another event at that place', () => {
  const picture = parseToolPicture(referenceOf(withoutToolPictures('s', 3, result('old'))))!
  expect(toolPictureOf(result('new'), picture)).toBeNull()
  expect(toolPictureOf({ kind: 'text', text: 'Hi' } as AgentEvent, picture)).toBeNull()
  expect(toolPictureOf(undefined, picture)).toBeNull()
  expect(toolPictureOf(result('old', [{ type: 'text', text: 'No picture' }]), picture)).toBeNull()
})

it('reads only its own references', () => {
  expect(isToolPicture('docs/a.png')).toBe(false)
  for (const uri of [
    'docs/a.png',
    'ramu-picture/s',
    'ramu-picture/s/x/0/call',
    'ramu-picture/s/1/0/call/more',
    'ramu-picture/%/1/0/%',
  ])
    expect(parseToolPicture(uri), uri).toBeNull()
})
