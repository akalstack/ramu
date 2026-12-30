import { expect, it } from 'vitest'
import { WAIT_SHOW_DELAY_MS } from '../src/chat/delayedStatus'
import { hostAway, sendMarkDelay, sendNeedsPerson, waitingSends } from '../src/chat/waitingSend'

it('counts sends from the oldest, and asks for the person when any of them does', () => {
  expect(waitingSends([])).toBeNull()
  expect(
    waitingSends([
      { sentAt: 20, attention: false },
      { sentAt: 10, attention: true },
    ]),
  ).toEqual({ count: 2, attention: true, since: 10 })
})

it('needs the person only for a refusal or a send that will not go again', () => {
  expect(sendNeedsPerson({ refused: false, goesAgain: true })).toBe(false)
  expect(sendNeedsPerson({ refused: false, goesAgain: false })).toBe(true)
  expect(sendNeedsPerson({ refused: true, goesAgain: true })).toBe(true)
})

it('takes a host that reconnects, or is not known yet, as there on the desktop and the phone', () => {
  for (const status of [null, undefined, 'connected', 'online', 'connecting']) expect(hostAway(status)).toBe(false)
  for (const status of ['offline', 'paused', 'rejected', 'revoked', 'hostOutdated', 'keyMissing'])
    expect(hostAway(status)).toBe(true)
})

it('keeps quiet from when the message was sent, and says at once what cannot go', () => {
  const going = { attention: false, since: 1000 }
  expect(sendMarkDelay(going, 'online', 1000)).toBe(WAIT_SHOW_DELAY_MS)
  expect(sendMarkDelay(going, 'connecting', 2000)).toBe(WAIT_SHOW_DELAY_MS - 1000)
  expect(sendMarkDelay(going, 'connected', 60_000)).toBe(0)
  expect(sendMarkDelay(going, 'offline', 1000)).toBe(0)
  expect(sendMarkDelay({ ...going, attention: true }, 'online', 1000)).toBe(0)
})
