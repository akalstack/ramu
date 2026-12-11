import { expect, it } from 'vitest'
import { layoutBatch } from '../src/lib/layoutBatch'

/** A batch whose frame and microtask run only when the test says, logging every read and write in order. */
const setup = () => {
  const frames: (() => void)[] = []
  const microtasks: (() => void)[] = []
  const batch = layoutBatch(
    (run) => frames.push(run),
    (run) => microtasks.push(run),
  )
  const log: string[] = []
  const area = (name: string) => () => {
    log.push(`read ${name}`)
    return () => log.push(`write ${name}`)
  }
  const run = (queue: (() => void)[]) => queue.splice(0).forEach((task) => task())
  return { batch, log, area, frame: () => run(frames), microtask: () => run(microtasks), frames, microtasks }
}

it('reads every area before writing any, so the window lays out once', () => {
  const { batch, log, area, frame, frames } = setup()
  batch.queue(area('a'))
  batch.queue(area('b'))
  batch.queue(area('c'))
  expect(frames).toHaveLength(1)
  frame()
  expect(log).toEqual(['read a', 'read b', 'read c', 'write a', 'write b', 'write c'])
})

it('measures an area queued twice once', () => {
  const { batch, log, area, frame } = setup()
  const read = area('a')
  batch.queue(read)
  batch.queue(read)
  frame()
  expect(log).toEqual(['read a', 'write a'])
})

it('flushes before paint when asked, and the frame finds nothing left', () => {
  const { batch, log, area, frame, microtask } = setup()
  batch.queue(area('a'))
  batch.queue(area('b'), true)
  microtask()
  expect(log).toEqual(['read a', 'read b', 'write a', 'write b'])
  frame()
  expect(log).toHaveLength(4)
})

it('drops an area that unmounted before its turn', () => {
  const { batch, log, area, frame } = setup()
  const read = area('a')
  batch.queue(read)
  batch.queue(area('b'))
  batch.cancel(read)
  frame()
  expect(log).toEqual(['read b', 'write b'])
})

it('queues again for a write that asks to wait', () => {
  const { batch, log, frame, frames } = setup()
  let easing = true
  const read = () => {
    log.push('read')
    return easing ? () => batch.queue(read) : () => log.push('write')
  }
  batch.queue(read)
  frame()
  expect(frames).toHaveLength(1)
  easing = false
  frame()
  expect(log).toEqual(['read', 'read', 'write'])
})
