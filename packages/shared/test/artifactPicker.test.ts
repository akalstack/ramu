import { expect, it } from 'vitest'
import { PICK_CHANGE_LIMIT, pickRequest, readPickReport, type ArtifactPick } from '../src/artifactPicker'
import { interactiveHtml } from '../src/interactive'

const pick: ArtifactPick = {
  kind: 'Button',
  selector: 'body > div:nth-of-type(2) > button',
  path: 'div.card > button.save',
  text: 'Save "now"',
  html: '<button class="save">Save "now"</button>',
  box: { x: 1, y: 2, width: 30, height: 20 },
  wider: true,
  narrower: false,
}

it('asks for the change first, then names the element in ways that agree', () => {
  const { prompt, selector } = pickRequest('  Make it blue ', pick)
  expect(prompt.startsWith('Make it blue\n')).toBe(true)
  for (const part of ['(button)', pick.selector, pick.path, JSON.stringify(pick.text), pick.html])
    expect(prompt).toContain(part)
  expect(selector).toBe(pick.selector)
})

it('keeps the request within what the host takes, whatever was chosen', () => {
  const long = { ...pick, selector: 'div > '.repeat(160), path: 'p'.repeat(400), text: '"'.repeat(300) }
  const { prompt, selector } = pickRequest('x'.repeat(PICK_CHANGE_LIMIT + 500), { ...long, html: 'h'.repeat(1_200) })
  expect(prompt.length).toBeLessThanOrEqual(4_000)
  expect(prompt).toContain(long.selector)
  // Too long for its picture, so the request goes without one instead of being refused.
  expect(selector).toBeUndefined()
})

it('reads only well-formed reports, since the artifact itself can post anything', () => {
  expect(readPickReport({ picked: pick })).toEqual({ picked: pick })
  expect(readPickReport({ picked: { ...pick, text: 'x'.repeat(9_000) } })).toMatchObject({
    picked: { text: 'x'.repeat(300) },
  })
  expect(readPickReport({ box: pick.box })).toEqual({ box: pick.box })
  expect(readPickReport({ cleared: true })).toEqual({ cleared: true })
  expect(readPickReport({ off: true })).toEqual({ off: true })
  for (const bad of [
    null,
    'x',
    {},
    { picked: { ...pick, kind: 'Script' } },
    { picked: { ...pick, selector: 3 } },
    { box: { x: NaN } },
  ])
    expect(readPickReport(bad)).toBeNull()
})

it('is in the frame a person looks at and never in an export', () => {
  expect(interactiveHtml('<p>x</p>', 'page:1')).toContain('ramu-pick')
  expect(interactiveHtml('<p>x</p>', 'export')).not.toContain('ramu-pick')
})
