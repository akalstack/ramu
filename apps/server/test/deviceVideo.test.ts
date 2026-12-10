import { describe, expect, it, vi } from 'vitest'
import { DeviceVideoFeed } from '../src/testDevice/deviceVideo'

/** One Simlock stream frame: a 4-byte length (payload + 1), the tag, then the payload. */
const frame = (tag: number, payload: Buffer) => {
  const header = Buffer.alloc(5)
  header.writeUInt32BE(payload.length + 1, 0)
  header[4] = tag
  return Buffer.concat([header, payload])
}
const META = frame(0x05, Buffer.from(JSON.stringify({ width: 1170, height: 2532 })))
const ENDED = frame(0x07, Buffer.alloc(0))

/** A stream that sends its chunks and then closes. */
const stream = (...chunks: Buffer[]) =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk)
        controller.close()
      },
    }),
  )

describe('test device video', () => {
  it('connects again by itself when the stream drops while someone watches', async () => {
    const open = vi.fn(async () => stream(META))
    const feed = new DeviceVideoFeed(open, () => 390, 4000, 20)
    const watching = await feed.subscribe(() => {})
    expect(watching.info).toMatchObject({ width: 1170, height: 2532, scale: 3 })
    await vi.waitFor(() => expect(open.mock.calls.length).toBeGreaterThanOrEqual(2))
    watching.unsubscribe()
    feed.stop()
  })

  it('does not come back for a device that was given back, or once nobody watches', async () => {
    const open = vi.fn(async () => stream(META, ENDED))
    const feed = new DeviceVideoFeed(open, () => 390, 4000, 20)
    const watching = await feed.subscribe(() => {})
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(open).toHaveBeenCalledTimes(1)
    watching.unsubscribe()
    feed.stop()

    const dropped = vi.fn(async () => stream(META))
    const quiet = new DeviceVideoFeed(dropped, () => 390, 4000, 20)
    const left = await quiet.subscribe(() => {})
    left.unsubscribe()
    quiet.stop()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(dropped).toHaveBeenCalledTimes(1)
  })
})
