import { EventEmitter } from 'node:events'
import { expect, it } from 'vitest'
import type WebSocket from 'ws'
import { DeviceInput } from '../src/testDevice/deviceInput'
import { androidKeyCode, androidModifiers, hidModifiers, hidUsage } from '../src/testDevice/deviceKeyCodes'

/** A socket that opens at once and keeps what it was sent, as tag byte and JSON body. */
function fakeSocket() {
  const sent: { tag: number; body: Record<string, unknown> }[] = []
  const socket = Object.assign(new EventEmitter(), {
    readyState: 1,
    send: (message: Buffer) => sent.push({ tag: message[0]!, body: JSON.parse(message.subarray(1).toString()) }),
    close: () => {},
    terminate: () => {},
  })
  setImmediate(() => socket.emit('open'))
  return { sent, socket: socket as unknown as WebSocket }
}

it('names the keys a keyboard has, for the iOS Simulator and Android', () => {
  expect(hidUsage('ArrowLeft')).toBe(0x50)
  expect(hidUsage('left')).toBe(0x50)
  expect(hidUsage('Tab')).toBe(0x2b)
  expect(hidUsage('Backspace')).toBe(0x2a)
  expect(hidUsage('PageDown')).toBe(0x4e)
  expect(hidUsage(' ')).toBe(0x2c)
  expect(hidUsage('a')).toBe(0x04)
  expect(hidUsage('Z')).toBe(0x1d)
  expect(hidUsage('1')).toBe(0x1e)
  expect(hidUsage('0')).toBe(0x27)
  expect(hidUsage('F13')).toBeNull()
  expect(hidModifiers(['Meta', 'Shift'])).toEqual([0xe3, 0xe1])

  expect(androidKeyCode('ArrowRight')).toBe(22)
  expect(androidKeyCode('Delete')).toBe(112)
  expect(androidKeyCode('a')).toBe(29)
  expect(androidKeyCode('9')).toBe(16)
  expect(androidKeyCode('Unknown')).toBeNull()
  expect(androidModifiers(['Control'])).toEqual([113])
})

it('presses a shortcut as a keyboard does: modifiers around the key, released in reverse', async () => {
  const { sent, socket } = fakeSocket()
  const input = new DeviceInput('ws://device', 'token', () => socket)
  await input.key(0x04, [0xe3, 0xe1])
  expect(sent.map(({ tag, body }) => [tag, body.type, body.usage])).toEqual([
    [0x06, 'down', 0xe3],
    [0x06, 'down', 0xe1],
    [0x06, 'down', 0x04],
    [0x06, 'up', 0x04],
    [0x06, 'up', 0xe1],
    [0x06, 'up', 0xe3],
  ])
})

it('holds a tap briefly, since switches ignore a touch that ends as it begins', async () => {
  const { sent, socket } = fakeSocket()
  const waits: number[] = []
  const input = new DeviceInput(
    'ws://device',
    'token',
    () => socket,
    async (ms) => {
      waits.push(ms)
      expect(sent.map(({ body }) => body.type)).toEqual(['begin'])
    },
  )
  await input.tap({ x: 0.5, y: 0.5 })
  expect(waits).toEqual([60])
  expect(sent.map(({ body }) => body.type)).toEqual(['begin', 'end'])
})

it('holds a long press for as long as the person held it', async () => {
  const { socket } = fakeSocket()
  const waits: number[] = []
  const input = new DeviceInput(
    'ws://device',
    'token',
    () => socket,
    async (ms) => void waits.push(ms),
  )
  await input.tap({ x: 0.5, y: 0.5 }, 900)
  expect(waits).toEqual([900])
})
