import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { screenSlide, SLIDE_LIMIT_MS } = appModule('runtime/screenSlide.ts')
const { openingTimes } = appModule('runtime/openingTimes.ts')

test('work from the host waits for a screen that slides in, then runs at once', async () => {
  let ran = false
  screenSlide.start()
  const work = screenSlide.rest().then(() => (ran = true))
  assert.equal(screenSlide.holds(), true)
  await Promise.resolve()
  assert.equal(ran, false)
  screenSlide.end()
  await work
  assert.equal(ran, true)
  assert.equal(screenSlide.holds(), false)
})

test('nothing waits while no screen slides, nor for a slide that never reports its end', async (t) => {
  await screenSlide.rest()
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let ran = false
  screenSlide.start()
  const work = screenSlide.rest().then(() => (ran = true))
  t.mock.timers.tick(SLIDE_LIMIT_MS)
  await work
  assert.equal(ran, true)
})

test('an opening is timed from the tap until its rows show, with the longest hold-up', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] })
  openingTimes.asked('chat/[id]/index')
  openingTimes.conversation(4200)
  // One jump of 48 ms: the beats in between were held up.
  t.mock.timers.tick(48)
  openingTimes.mark('slide')
  openingTimes.mark('settled', Date.now() + 352)
  openingTimes.shown(Date.now() + 200)
  // What comes later belongs to nothing that is still being timed.
  openingTimes.shown(Date.now() + 9000)
  const [opening] = openingTimes.list()
  assert.deepEqual(
    { ...opening, at: 0 },
    {
      screen: 'chat/[id]/index',
      at: 0,
      held: 32,
      items: 4200,
      slide: 48,
      settled: 400,
      shown: 248,
    },
  )
})

test('only the latest openings are kept', () => {
  for (let n = 0; n < 60; n++) openingTimes.asked(`screen ${n}`)
  assert.equal(openingTimes.list().length, 40)
  assert.equal(openingTimes.list().at(-1).screen, 'screen 59')
  openingTimes.mark('settled')
})
