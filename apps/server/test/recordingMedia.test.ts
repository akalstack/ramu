import { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } from 'mediabunny'
import { chromium } from 'playwright-core'
import { expect, it } from 'vitest'
import { interactiveBrowserPath } from '../src/interactive/browser'
import { h264Video, jpegVideo, videoPictures, type H264Frame } from '../src/recording/media'
import { avccUnits, parameterSets } from '../src/testDevice/deviceVideo'

const executablePath = await interactiveBrowserPath()
const times = [0, 16, 33, 400, 1200]

/** One plain JPEG per frame, each a lighter grey than the one before. */
async function greys(): Promise<Buffer[]> {
  const browser = await chromium.launch({ executablePath: executablePath!, headless: true })
  try {
    const page = await browser.newPage()
    const made = await page.evaluate(
      (count) =>
        Array.from({ length: count }, (_, index) => {
          const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 128 })
          const context = canvas.getContext('2d')!
          context.fillStyle = `rgb(${index * 50},${index * 50},${index * 50})`
          context.fillRect(0, 0, 64, 128)
          return canvas.toDataURL('image/jpeg').split(',')[1]!
        }),
      times.length,
    )
    return made.map((data) => Buffer.from(data, 'base64'))
  } finally {
    await browser.close()
  }
}

it.skipIf(!executablePath)(
  'makes a video of uneven frames, and gives back the picture and real time of each',
  async () => {
    const images = await greys()
    const frames = images.map((data, index) => ({ at: times[index]!, data }))
    const video = await jpegVideo(frames, { width: 65, height: 129 }, 1500)
    const pictures = await videoPictures(video.data, times)
    expect(pictures.map((picture) => picture.at)).toEqual(times)
    expect(pictures.every((picture) => picture.data.subarray(0, 2).equals(Buffer.from([0xff, 0xd8])))).toBe(true)
    expect(new Set(pictures.map((picture) => picture.data.toString('base64'))).size).toBe(times.length)
    // Between two frames the earlier one is still on screen.
    expect((await videoPictures(video.data, [900])).map((picture) => picture.at)).toEqual([400])
    if (video.type !== 'mp4') return

    // The same frames as a device sends them, packaged without encoding them again.
    const input = new Input({ formats: ALL_FORMATS, source: new BufferSource(video.data) })
    const track = (await input.getPrimaryVideoTrack())!
    const config = (await track.getDecoderConfig())!
    const parameters = parameterSets(new Uint8Array(config.description as Uint8Array))
    const units: H264Frame[] = []
    for await (const packet of new EncodedPacketSink(track).packets()) {
      const key = packet.type === 'key'
      const nalus = avccUnits(packet.data)
      units.push({ at: Math.round(packet.timestamp * 1000), key, nalus: key ? [...parameters, ...nalus] : nalus })
    }
    const packaged = await h264Video(units, { width: 64, height: 128 }, 1500)
    expect(packaged.type).toBe('mp4')
    const again = await videoPictures(packaged.data, times)
    expect(again).toEqual(pictures)
    await expect(h264Video(units.slice(1), { width: 64, height: 128 }, 1500)).rejects.toThrow(/no readable video/)
  },
  60_000,
)
