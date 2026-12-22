import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CHECKS, FIX, FRAME, HOLD, REST_FRAME, STEPS, THREADS, type Phase } from '../src/lib/demo.ts'

const LAST = FRAME.merged
const shown = (phases: Pick<Phase, 'from' | 'until'>[], frame: number) =>
  phases.filter((phase) => frame >= phase.from && frame < (phase.until ?? Infinity)).length

test('once something shows in the demo it has exactly one state in every later frame', () => {
  const tracks = [...THREADS.map((thread) => thread.phases), ...CHECKS.map((check) => check.phases), FIX]
  for (const thread of THREADS) if (thread.pullRequest) tracks.push(thread.pullRequest.phases as Phase[])
  for (const phases of tracks) {
    for (let frame = phases[0]!.from; frame <= LAST; frame++) assert.equal(shown(phases, frame), 1, `frame ${frame}`)
  }
})

test('the demo plays to the merge and leaves it to the visitor', () => {
  for (let frame = 0; frame < FRAME.green; frame++) assert.ok(HOLD[frame], `frame ${frame} has no time`)
  assert.equal(HOLD[FRAME.green], undefined)
  assert.equal(REST_FRAME, FRAME.green)
})

test('each part of the story settles on a frame of its own', () => {
  STEPS.forEach((step, index) => {
    assert.ok(step.settled >= step.from)
    assert.ok(step.settled < (STEPS[index + 1]?.from ?? LAST + 1))
  })
})
