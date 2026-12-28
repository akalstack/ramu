import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { ACTORS, keyframes, REST, STEPS } from '../src/lib/scene.ts'

/** Where a part stands at a moment, if it stands still; null while it moves. */
const still = (name: string, from: number, until: number) => {
  const { moments } = ACTORS[name]!
  const at = (time: number) => {
    const next = moments.findIndex(([when]) => when >= time)
    if (next === -1) return moments.at(-1)![1]
    if (next === 0 || moments[next]![0] === time) return moments[next]![1]
    const [before, after] = [moments[next - 1]![1], moments[next]![1]]
    return before.every((value, index) => value === after[index]) ? before : null
  }
  const [start, end] = [at(from), at(until)]
  const inside = moments.filter(([when]) => when > from && when < until).map(([, pose]) => pose)
  return start && end && [end, ...inside].every((pose) => pose.every((value, index) => value === start[index]))
}

test('nothing moves while a step rests, so its words and pictures can be read', () => {
  for (const [from, until] of REST)
    for (const name of Object.keys(ACTORS))
      assert.ok(still(name, from, until), `${name} moves between ${from} and ${until}`)
})

test('the times of every part run forward, from the start of the scene to its end', () => {
  for (const [name, { moments }] of Object.entries(ACTORS)) {
    const times = moments.map(([at]) => at)
    assert.deepEqual(
      times,
      times.toSorted((a, b) => a - b),
      name,
    )
    assert.equal(new Set(times).size, times.length, name)
    assert.ok(times[0]! >= 0 && times.at(-1)! <= 100, name)
  }
})

test('each step shows its own words and no other', () => {
  for (const [step, [from, until]] of REST.entries())
    for (const index of STEPS.keys())
      for (const time of [from, until]) {
        const { moments } = ACTORS[`words${index + 1}`]!
        const [, pose] = moments.findLast(([at]) => at <= time) ?? moments[0]!
        assert.equal(pose[3], index === step ? 1 : 0, `words ${index + 1} at ${time}`)
      }
})

test('only transform and opacity are animated', () => {
  const properties = keyframes()
    .match(/[{;]([a-z-]+):/g)!
    .map((each) => each.slice(1, -1))
  assert.deepEqual(new Set(properties), new Set(['transform', 'opacity']))
})

test('every step has its still pictures, dark and light', () => {
  for (const { screens } of STEPS)
    for (const [device, screen] of Object.entries(screens))
      for (const look of ['dark', 'light'])
        assert.ok(existsSync(new URL(`../public/media/scene/${device}-${screen}-${look}.webp`, import.meta.url)))
})
