import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { EncodedPacketSink } from 'mediabunny'

const run = promisify(execFile)
export const SPEECH_RATE = 16_000
const CONVERT_MS = 60_000

export type SpeechProblem = 'too-long' | 'no-speech' | 'format' | 'engine'
export class SpeechError extends Error {
  constructor(
    readonly problem: SpeechProblem,
    options?: ErrorOptions,
  ) {
    super(problem, options)
  }
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

/** Sound at another rate, low-passed first so what the lower rate cannot carry does not fold back into speech. */
export function resample(input: Float32Array, from: number, to = SPEECH_RATE): Float32Array {
  if (from === to) return input
  const part = gcd(from, to)
  const [step, phases] = [from / part, to / part]
  const cutoff = Math.min(1, to / from)
  const half = Math.ceil(12 / cutoff)
  const kernels = Array.from({ length: phases }, (_, phase) => {
    const taps = Float32Array.from({ length: half * 2 }, (_, i) => {
      const x = i - half + 1 - phase / phases
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * x * cutoff) / (Math.PI * x * cutoff)
      return Math.abs(x) >= half ? 0 : sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / half))
    })
    const sum = taps.reduce((total, tap) => total + tap, 0)
    return taps.map((tap) => tap / sum)
  })
  const out = new Float32Array(Math.floor((input.length * to) / from))
  for (let i = 0; i < out.length; i++) {
    const at = i * step
    const start = Math.floor(at / phases) - half + 1
    const taps = kernels[at % phases]!
    let value = 0
    for (let tap = 0; tap < taps.length; tap++) value += (input[start + tap] ?? 0) * taps[tap]!
    out[i] = value
  }
  return out
}

/** Channels as one, in pieces as they are decoded. */
class Mono {
  private readonly parts: Float32Array[] = []
  length = 0
  add(channels: Float32Array[], samples: number) {
    const part = new Float32Array(samples)
    for (const channel of channels) for (let i = 0; i < samples; i++) part[i]! += channel[i]! / channels.length
    this.parts.push(part)
    this.length += samples
  }
  whole(skip = 0): Float32Array {
    const all = new Float32Array(this.length)
    let at = 0
    for (const part of this.parts) {
      all.set(part, at)
      at += part.length
    }
    return all.subarray(Math.min(skip, all.length))
  }
}

async function decodeOpus(sink: EncodedPacketSink, channels: number, limit: number): Promise<Float32Array> {
  const { OpusDecoder } = await import('opus-decoder')
  const decoder = new OpusDecoder({ channels: channels === 2 ? 2 : 1 })
  await decoder.ready
  try {
    const mono = new Mono()
    for await (const packet of sink.packets()) {
      const { channelData, samplesDecoded } = decoder.decodeFrame(packet.data)
      mono.add(channelData, samplesDecoded)
      if (mono.length > limit * 48_000) throw new SpeechError('too-long')
    }
    return resample(mono.whole(), 48_000)
  } finally {
    decoder.free()
  }
}

async function decodeMp3(bytes: Uint8Array, limit: number): Promise<Float32Array> {
  const { MPEGDecoder } = await import('mpg123-decoder')
  const decoder = new MPEGDecoder()
  await decoder.ready
  try {
    const mono = new Mono()
    let rate = 0
    for (let at = 0; at < bytes.length; at += 64 * 1024) {
      const { channelData, samplesDecoded, sampleRate } = decoder.decode(bytes.subarray(at, at + 64 * 1024))
      if (!samplesDecoded) continue
      rate ||= sampleRate
      mono.add(channelData, samplesDecoded)
      if (mono.length > limit * rate) throw new SpeechError('too-long')
    }
    if (!rate) throw new SpeechError('format')
    return resample(mono.whole(), rate)
  } finally {
    decoder.free()
  }
}

const fromPcm16 = (bytes: Uint8Array): Float32Array => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return Float32Array.from({ length: bytes.byteLength >> 1 }, (_, i) => view.getInt16(i * 2, true) / 32768)
}

/**
 * What only the system can decode, such as the AAC in an iPhone recording or a Slack clip: macOS does it itself, and
 * elsewhere ffmpeg does when it is installed.
 */
async function decodeBySystem(path: string, limit: number): Promise<Float32Array> {
  if (process.platform === 'darwin') {
    const folder = await mkdtemp(join(tmpdir(), 'ramu-voice-'))
    try {
      const file = join(folder, 'sound.wav')
      await run('/usr/bin/afconvert', ['-f', 'WAVE', '-d', `LEI16@${SPEECH_RATE}`, '-c', '1', path, file], {
        timeout: CONVERT_MS,
      })
      const wav = await readFile(file)
      const data = wav.indexOf('data', 12, 'latin1')
      if (data < 0) throw new SpeechError('format')
      return fromPcm16(wav.subarray(data + 8))
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  }
  const { stdout } = await run(
    'ffmpeg',
    // Only this file is read, whatever it refers to.
    // prettier-ignore
    ['-nostdin', '-v', 'error', '-protocol_whitelist', 'file,pipe', '-i', `file:${path}`, '-t', String(limit + 1), '-vn', '-ac', '1', '-ar', String(SPEECH_RATE), '-f', 's16le', 'pipe:1'],
    { timeout: CONVERT_MS, maxBuffer: (limit + 2) * SPEECH_RATE * 2, encoding: 'buffer', windowsHide: true },
  )
  return fromPcm16(stdout)
}

/** An audio file as speech engines take it: one channel at 16 kHz, no longer than `limit` seconds. */
export async function decodeAudio(path: string, limit: number): Promise<Float32Array> {
  const bytes = new Uint8Array(await readFile(path))
  const { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } = await import('mediabunny')
  let sound: Float32Array | null = null
  try {
    const input = new Input({ formats: ALL_FORMATS, source: new BufferSource(bytes) })
    const track = await input.getPrimaryAudioTrack()
    if (track) {
      // What the file says is only a first check; the sound itself is counted too.
      if ((await track.computeDuration()) > limit + 1) throw new SpeechError('too-long')
      if (track.codec === 'opus') sound = await decodeOpus(new EncodedPacketSink(track), track.numberOfChannels, limit)
      else if (track.codec === 'mp3') sound = await decodeMp3(bytes, limit)
    }
  } catch (error) {
    if (error instanceof SpeechError) throw error
    // Another reader may still know the file.
  }
  try {
    sound ??= await decodeBySystem(path, limit)
  } catch (error) {
    throw error instanceof SpeechError ? error : new SpeechError('format', { cause: error })
  }
  if (sound.length > (limit + 1) * SPEECH_RATE) throw new SpeechError('too-long')
  return sound
}

/** Whether any half second is louder than a quiet room: an engine invents words for silence. */
export function hasSound(sound: Float32Array): boolean {
  const window = SPEECH_RATE / 2
  for (let at = 0; at < sound.length; at += window) {
    const part = sound.subarray(at, at + window)
    let power = 0
    for (const value of part) power += value * value
    if (Math.sqrt(power / part.length) > 0.003) return true
  }
  return false
}
