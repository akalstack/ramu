// Recordings become ordinary videos here, and the agent's pictures come back out of them. A device's H.264 is packaged
// as it arrived, never encoded again; browser frames are encoded by the host's own offline browser, as motion exports are.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { Page } from 'playwright-core'
import { ensureInteractiveBrowser } from '../interactive/browser'

const require = createRequire(import.meta.url)
const PAGE_LIMIT_MS = 120_000
/** A picture's longer side: enough to judge layout and motion without filling the agent's context. */
const PICTURE_EDGE = 800
/** How long the last frame stays on screen when nothing follows it. */
const LAST_FRAME_MS = 33
const SPS = 7,
  PPS = 8

/** One frame and when it arrived, in milliseconds from the first. */
export interface TimedFrame {
  at: number
  data: Buffer
}
/** One H.264 access unit, as NAL units without start codes; a key one carries its parameter sets. */
export interface H264Frame {
  at: number
  key: boolean
  nalus: Buffer[]
}
export interface RecordedVideo {
  data: Buffer
  type: 'mp4' | 'webm'
}

const typeOf = (nalu: Buffer) => nalu[0]! & 0x1f
const isParameter = (nalu: Buffer) => typeOf(nalu) === SPS || typeOf(nalu) === PPS

/** A key frame's parameter sets; a change between two frames means the picture's size changed, as when turned. */
export const parametersOf = (nalus: Buffer[]) => nalus.filter(isParameter)

const sized = (bytes: number, nalu: Buffer) => {
  const size = Buffer.alloc(bytes)
  size.writeUIntBE(nalu.length, 0, bytes)
  return Buffer.concat([size, nalu])
}

/** The avcC record MP4 players read the stream's parameters from. */
function avcDescription(parameters: Buffer[]): { codec: string; description: Buffer } {
  const sps = parameters.filter((nalu) => typeOf(nalu) === SPS)
  const pps = parameters.filter((nalu) => typeOf(nalu) === PPS)
  if (!sps.length || !pps.length || sps[0]!.length < 4) throw new Error('The recording has no readable video.')
  const profile = sps[0]!.subarray(1, 4)
  return {
    codec: `avc1.${profile.toString('hex')}`,
    description: Buffer.concat([
      Buffer.from([1, ...profile, 0xff, 0xe0 | sps.length]),
      ...sps.map((nalu) => sized(2, nalu)),
      Buffer.from([pps.length]),
      ...pps.map((nalu) => sized(2, nalu)),
    ]),
  }
}

const lengthOf = (frames: readonly { at: number }[], index: number, endedAt: number) =>
  Math.max(1, (frames[index + 1]?.at ?? Math.max(endedAt, frames[index]!.at + LAST_FRAME_MS)) - frames[index]!.at)

/** Packages a device's frames as MP4, each shown exactly as long as it was. The first must be a key frame. */
export async function h264Video(
  frames: readonly H264Frame[],
  size: { width: number; height: number },
  endedAt: number,
): Promise<RecordedVideo> {
  if (!frames[0]?.key) throw new Error('The recording has no readable video.')
  const { codec, description } = avcDescription(parametersOf(frames[0].nalus))
  // Loaded on first use: Mediabunny costs the service about 20 MB at every start, and only recordings need it.
  const { BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output } = await import('mediabunny')
  const target = new BufferTarget()
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target })
  const source = new EncodedVideoPacketSource('avc')
  output.addVideoTrack(source)
  await output.start()
  for (const [index, frame] of frames.entries())
    await source.add(
      new EncodedPacket(
        Buffer.concat(frame.nalus.filter((nalu) => !isParameter(nalu)).map((nalu) => sized(4, nalu))),
        frame.key ? 'key' : 'delta',
        frame.at / 1000,
        lengthOf(frames, index, endedAt) / 1000,
      ),
      index ? undefined : { decoderConfig: { codec, codedWidth: size.width, codedHeight: size.height, description } },
    )
  await output.finalize()
  return { data: Buffer.from(target.buffer!), type: 'mp4' }
}

type Bunny = typeof import('mediabunny')

/** A blank offline page with Mediabunny. WebCodecs needs a secure address, which the browser answers itself. */
async function withMediaPage<T>(work: (page: Page) => Promise<T>): Promise<T> {
  const executablePath = await ensureInteractiveBrowser()
  const { chromium } = await import('playwright-core')
  const browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: true, timeout: 10_000 })
  const timer = setTimeout(() => void browser.close().catch(() => {}), PAGE_LIMIT_MS)
  try {
    const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false })
    await context.route('**/*', (route) =>
      route.request().isNavigationRequest() && route.request().url() === 'https://ramu-recording.invalid/'
        ? route.fulfill({ body: '<!doctype html><title>recording</title>', contentType: 'text/html' })
        : route.abort('blockedbyclient'),
    )
    const page = await context.newPage()
    await page.goto('https://ramu-recording.invalid/')
    await page.addScriptTag({
      content: `var module={exports:{}};var exports=module.exports;${readFileSync(join(dirname(require.resolve('mediabunny')), 'mediabunny.min.cjs'), 'utf8')}`,
    })
    return await work(page)
  } finally {
    clearTimeout(timer)
    await browser.close().catch(() => {})
  }
}

/** Encodes browser frames (JPEG) as MP4, or WebM where this host's browser has no H.264. */
export function jpegVideo(
  frames: readonly TimedFrame[],
  size: { width: number; height: number },
  endedAt: number,
): Promise<RecordedVideo> {
  if (!frames.length) return Promise.reject(new Error('The recording has no frames.'))
  // Encoders take even sizes only.
  const even = { width: size.width & ~1, height: size.height & ~1 }
  return withMediaPage(async (page) => {
    const type = await page.evaluate(async ({ width, height }) => {
      const bunny = (window as unknown as { Mediabunny: Bunny }).Mediabunny
      const mp4 = await bunny.canEncodeVideo('avc', { width, height })
      const canvas = new OffscreenCanvas(width, height)
      const target = new bunny.BufferTarget()
      const output = new bunny.Output({
        format: mp4 ? new bunny.Mp4OutputFormat({ fastStart: 'in-memory' }) : new bunny.WebMOutputFormat(),
        target,
      })
      const source = new bunny.CanvasSource(canvas, { codec: mp4 ? 'avc' : 'vp9', bitrate: bunny.QUALITY_HIGH })
      output.addVideoTrack(source)
      await output.start()
      Object.assign(window, { recording: { canvas, target, output, source } })
      return mp4 ? ('mp4' as const) : ('webm' as const)
    }, even)
    for (const [index, frame] of frames.entries())
      await page.evaluate(
        async ({ data, at, length }) => {
          const { canvas, source } = (
            window as unknown as {
              recording: { canvas: OffscreenCanvas; source: { add(at: number, length: number): Promise<void> } }
            }
          ).recording
          const bitmap = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${data}`)).blob())
          canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
          bitmap.close()
          await source.add(at, length)
        },
        {
          data: frame.data.toString('base64'),
          at: frame.at / 1000,
          length: lengthOf(frames, index, endedAt) / 1000,
        },
      )
    const encoded = await page.evaluate(async () => {
      const { output, target } = (
        window as unknown as {
          recording: { output: { finalize(): Promise<void> }; target: { buffer: ArrayBuffer | null } }
        }
      ).recording
      await output.finalize()
      const bytes = new Uint8Array(target.buffer!)
      let text = ''
      for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      return btoa(text)
    })
    return { data: Buffer.from(encoded, 'base64'), type }
  })
}

/** The frames on screen at `times` (ms), as JPEG pictures with the time each really began. */
export function videoPictures(video: Buffer, times: readonly number[]): Promise<TimedFrame[]> {
  return withMediaPage(async (page) => {
    const pictures = await page.evaluate(
      async ({ data, times, edge }) => {
        const bunny = (window as unknown as { Mediabunny: Bunny }).Mediabunny
        const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
        const input = new bunny.Input({ formats: bunny.ALL_FORMATS, source: new bunny.BufferSource(bytes) })
        const track = await input.getPrimaryVideoTrack()
        if (!track || !(await track.canDecode())) return null
        const scale = Math.min(1, edge / Math.max(track.displayWidth, track.displayHeight))
        const sink = new bunny.CanvasSink(track, {
          width: Math.round(track.displayWidth * scale),
          height: Math.round(track.displayHeight * scale),
          fit: 'fill',
        })
        const found: { at: number; data: string }[] = []
        for (const time of times) {
          // Just past the frame's start, so rounding in the file never lands on the one before it.
          const frame = await sink.getCanvas((time + 0.5) / 1000)
          if (!frame) continue
          const canvas = frame.canvas as HTMLCanvasElement
          found.push({
            at: Math.round(frame.timestamp * 1000),
            data: canvas.toDataURL('image/jpeg', 0.8).split(',')[1]!,
          })
        }
        return found
      },
      { data: video.toString('base64'), times: [...times], edge: PICTURE_EDGE },
    )
    if (!pictures) throw new Error("This host's browser cannot read the recording's pictures. The video is saved.")
    return pictures.map((picture) => ({ at: picture.at, data: Buffer.from(picture.data, 'base64') }))
  })
}
