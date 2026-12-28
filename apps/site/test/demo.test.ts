import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { PLACES, REST, SCREENS, SPOTS, STEPS, WAITING } from '../src/lib/demo.ts'

const screen = (id: string) => SCREENS.find((each) => each.id === id)

test('the demo plays from the first screen to the merge and leaves it to the visitor', () => {
  const played: string[] = []
  for (let at = SCREENS[0]; at; at = at.then && screen(at.then.to)) {
    assert.ok(!played.includes(at.id), `${at.id} comes twice`)
    played.push(at.id)
  }
  assert.equal(played.at(-1), 'pull')
  for (const id of [REST, WAITING]) assert.ok(played.includes(id))
})

test('pressing what comes next leads from the first screen to the merged pull request', () => {
  const pressed: string[] = []
  let at = SCREENS[0]!.id
  while (at !== 'merged') {
    assert.ok(!pressed.includes(at), `${at} comes twice`)
    pressed.push(at)
    const spot = SPOTS.find((each) => each.next.includes(at))
    at = spot?.to ?? screen(at)!.then!.to
  }
  assert.deepEqual(pressed, ['message', 'started', 'asks', 'question', 'chosen1', 'done', 'pull'])
})

test('every screen has its pictures and one part of the story', () => {
  for (const { id } of SCREENS) {
    assert.equal(STEPS.filter((step) => step.screens.includes(id)).length, 1, id)
    for (const file of [`desktop-${id}-dark`, `desktop-${id}-light`, `phone-${id}-dark`, `phone-${id}-light`])
      assert.ok(existsSync(new URL(`../public/media/demo/${file}.webp`, import.meta.url)), file)
  }
  for (const step of STEPS) assert.ok(step.screens.includes(step.opens))
})

test('every button lies within the desktop screen, and on the phone all but the first do too', () => {
  for (const [index, { at }] of SPOTS.entries())
    for (const device of ['desktop', 'phone'] as const) {
      const place = PLACES[device][at]
      if (device === 'phone' && !index) assert.equal(place, undefined)
      else {
        const [left, top, width, height] = place!
        assert.ok(left! > 0 && top! > 0 && left! + width! < 1 && top! + height! < 1, `${device} ${at}`)
      }
    }
})
