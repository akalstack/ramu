import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { decodeAudio, hasSound, resample, SPEECH_RATE, SpeechError } from '../src/voice/decodeAudio'
import { installedSpeech, installSpeech } from '../src/voice/speechInstall'
import { runSpeech, type SpeechJob } from '../src/voice/speechProcess'
import { speechRelease, type SpeechRelease } from '../src/voice/speechRelease'
import { VoiceNotes, type VoiceNotesParts } from '../src/voice/voiceNotes'

// One second of a 440 Hz tone, made for this test, as voice notes are sent: Opus in Ogg.
const TONE =
  'T2dnUwACAAAAAAAAAAAVmD2nAAAAALHuHn0BE09wdXNIZWFkAQE4AYC7AAAAAABPZ2dTAAAAAAAAAAAAABWYPacBAAAAS86OgAE+T3B1c1RhZ3MNAAAATGF2ZjYzLjE2LjEwMAEAAAAdAAAAZW5jb2Rlcj1MYXZjNjMuMjQuMTAwIGxpYm9wdXNPZ2dTAACAuwAAAAAAABWYPacCAAAAYlAVUzIXGhQSEhEREhcQFRISExMTFBITEA8ODhUSDBIREBALEQ0QEA8QDRAPEBENEA8PEg4QEQiC4jRFRViat+CIYZ6h6NaH6eEDslqgCKNBHn7A96fz4E5piRx/sA7Hpg6/qhz21WAInV+u/AZGQ2MB9K45IdbLGoK0KAidX7B3MqpcS+4TKXEqFLEwWAidX7B3MqpeUpCYoS7roIrg4AidX7B3L0d6tVAyPUPgUFg/CJ1fsHcyqla+uQp4keoBCcsInQdFo9v9P47YPmAHl4w+LC4InJAr405aeE0Cx966MtNstWX3UPurXgickCvjTlp6/J4vrItLNGAInJd44IdWfMWVgl19FGwVDgnKE4AInJAr405aeBF/xxHUtLP/hgwInJAr405aegVQbehk5AyCe1gInJArWHDOaQzxF/wtXSAoMuDMCJyQK+NOWnrmp/PNDhMAr9EcUAicl3jgh1Z9J08oX9QSRJKYVMIInJArWHKuaNQejUWVK+ubvrOa2gickCvjTlp65KPOyTabZLgSWAickCtYcM5pDPByVSwN+4TL9oAInJAr405aevsIgBsczYa8CJyXeOCHVn0nTrSswQarCJyQK1hyrmjUHre5UGwInJd44IdWfSPfX8p1mAid0Aj3GOkRkO37hxZL7Or5E7pbgAieqA78AjMYNsVzcuohp3mxQAiesmSx5bMg7W4IwAiesmSxuwKQhrMFulGtrseLUAiesmSx5bMg7YPC7vKUC5naCJ6yZLHlsyDtbnk/XCtJyQieqA78AjMYNsWs6Gw2epwIOCL1njEwaULfxwg4H7ainmrsUmFHbthsvzYiCDgi9Z4xMFhsp6wTsgg4IvWeMTEGDftCkpN3rPAIOCL1ni8yDSr0kaXt0ADACDgi9Z4xOWXiRFaEQ8jACDgftqKedoCj373O/SJ+egg4IvWeMTia/Cg1RoAIOCL1njExEYv55OFFPUTACDgi9Z4vMdAqwcDUItYiCDgi9Z4xOXVGAzyvvPU3+wg4H7ainktfU9wMUcDh+PEhCDgi9Z4xOLrD6lrQIAg4IvWeMTDXAYPtP+bpkIAIOCL1ni8x0fsAjhEsScAIOCL1njE5aYBqGDXrU5gIOB+2op5LX1Pp+WoB1L7E9kAIOCL1njEwhaND9hHPkAg4IvWeMTED/FmCOLIKYYAIOCL1ni8yk/WpIqshnGojIk9nZ1MABLi8AAAAAAAAFZg9pwMAAAD9mWWYARIIBibqwjevBKq8XgxwBIA5Iqw='

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-voice-notes-'))
})
afterEach(() => {
  vi.restoreAllMocks()
  rmSync(dir, { recursive: true, force: true })
})

const RELEASE = {
  id: 'one',
  bytes: 1000,
  model: { url: '', algorithm: 'sha256', digest: '', encoding: 'hex' },
  engine: { url: '', algorithm: 'sha512', digest: '', encoding: 'base64' },
} satisfies SpeechRelease
const FILES = { model: 'model.bin', engine: 'index.node' }

function notes(parts: Partial<VoiceNotesParts> = {}, state = new Map<string, unknown>()) {
  const jobs: SpeechJob[] = []
  const installs: AbortSignal[] = []
  const service = new VoiceNotes(
    join(dir, 'voice'),
    (key, fallback) => (state.has(key) ? state.get(key) : fallback) as typeof fallback,
    (key, value) => void state.set(key, value),
    () => {},
    {
      release: RELEASE,
      install: async (_dir, _release, signal) => (installs.push(signal), FILES),
      run: async (job) => (jobs.push(job), { text: 'hello', seconds: 2 }),
      memoryLow: async () => false,
      waitMs: 20,
      lookMs: 5,
      ...parts,
    },
  )
  const ready = async () => {
    await service.set({ on: true })
    await vi.waitFor(() => expect(service.status().state).toBe('ready'))
  }
  return { service, state, jobs, installs, ready }
}

describe('turning voice notes on', () => {
  it('downloads nothing until the person turns it on, also when it was on and the files are gone', async () => {
    const first = notes()
    await first.service.loaded
    expect(first.service.status()).toMatchObject({ on: false, state: 'missing' })
    expect(first.installs).toHaveLength(0)
    await first.ready()
    // Another version of Ramu, which pins other files.
    const next = notes({}, first.state)
    await next.service.loaded
    expect(next.service.status()).toMatchObject({ on: true, state: 'missing' })
    expect(next.installs).toHaveLength(0)
    await expect(next.service.write('a.ogg')).rejects.toMatchObject({ reason: 'missing' })
  })

  it('checks that the engine starts, says why it does not, and tries again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let starts = false
    const { service } = notes({
      run: async () => {
        if (!starts) throw new SpeechError('engine')
        return { text: '', seconds: 0 }
      },
    })
    await service.set({ on: true })
    await vi.waitFor(() => expect(service.status().error).toBe('The speech engine does not start on this host.'))
    expect(service.status().state).toBe('missing')
    starts = true
    await service.set({ on: true })
    await vi.waitFor(() => expect(service.status().state).toBe('ready'))
    expect(service.status().error).toBeUndefined()
  })

  it('stops the download when turned off, and says nothing went wrong', async () => {
    const { service } = notes({
      install: (_dir, _release, signal, received) => {
        received(400)
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
      },
    })
    await service.set({ on: true })
    expect(service.status()).toMatchObject({ on: true, state: 'downloading', total: 1000 })
    await service.set({ on: false })
    await vi.waitFor(() => expect(service.status().state).toBe('missing'))
    expect(service.status()).toMatchObject({ on: false })
    expect(service.status().error).toBeUndefined()
  })

  it('deletes everything it downloaded when removed', async () => {
    const { service, ready } = notes()
    await ready()
    mkdirSync(join(dir, 'voice', 'one'), { recursive: true })
    writeFileSync(join(dir, 'voice', 'one', 'model.bin'), 'x')
    expect(await service.remove()).toMatchObject({ on: false, state: 'missing' })
    expect(readdirSync(join(dir, 'voice'))).toEqual([])
  })

  it('offers nothing on a host no engine is published for', async () => {
    const { service } = notes({ release: null })
    expect(service.status()).toMatchObject({ on: false, state: 'unsupported' })
    await expect(service.set({ on: true })).rejects.toThrow('this host')
    expect(speechRelease('freebsd', 'x64')).toBeNull()
    for (const target of ['darwin-arm64', 'linux-x64', 'win32-x64']) {
      const [platform, arch] = target.split('-') as [string, string]
      const { engine, model } = speechRelease(platform, arch)!
      expect(engine.url).toContain(target)
      expect(Buffer.from(engine.digest, 'base64')).toHaveLength(64)
      expect(model.digest).toMatch(/^[0-9a-f]{64}$/)
    }
  })
})

describe('writing one down', () => {
  it('takes one at a time, in order, in the chosen language', async () => {
    let running = 0
    let most = 0
    const order: string[] = []
    const { service, ready } = notes({
      run: async (job) => {
        if (!job.audio) return { text: '', seconds: 0 }
        most = Math.max(most, ++running)
        await new Promise((resolve) => setTimeout(resolve, 2))
        running--
        order.push(`${job.audio.path} ${job.audio.language}`)
        if (job.audio.path === 'b') throw new SpeechError('no-speech')
        return { text: job.audio.path, seconds: 1 }
      },
    })
    await ready()
    await service.set({ language: 'id' })
    await expect(service.set({ language: 'xx' })).rejects.toThrow('language')
    const all = await Promise.allSettled(['a', 'b', 'c'].map((path) => service.write(path)))
    expect(all.map((one) => (one.status === 'fulfilled' ? one.value.text : one.reason.reason))).toEqual([
      'a',
      'no-speech',
      'c',
    ])
    expect(most).toBe(1)
    expect(order).toEqual(['a id', 'b id', 'c id'])
  })

  it('refuses a long one before opening it, and waits for memory only so long', async () => {
    let low = true
    const { service, ready, jobs } = notes({ memoryLow: async () => low })
    await ready()
    jobs.length = 0
    await expect(service.write('a', 601)).rejects.toMatchObject({ reason: 'too-long' })
    await expect(service.write('a', 5)).rejects.toMatchObject({ reason: 'memory' })
    expect(jobs).toEqual([])
    const waiting = service.write('a', 5)
    low = false
    expect((await waiting).text).toBe('hello')
  })

  it('does not write down one that waited while it was turned off', async () => {
    const { service, ready } = notes()
    await ready()
    await service.set({ on: false })
    await expect(service.write('a')).rejects.toMatchObject({ reason: 'missing' })
  })
})

describe('the download', () => {
  let server: Server
  let base: string
  const served: Record<string, Buffer> = {}
  beforeEach(async () => {
    server = createServer((req, res) => {
      const body = served[req.url!]
      const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0)
      if (!body) return void res.writeHead(404).end()
      res.writeHead(from ? 206 : 200, { 'content-length': body.length - from }).end(body.subarray(from))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const source = join(dir, 'source', 'package')
    mkdirSync(source, { recursive: true })
    writeFileSync(join(source, 'index.node'), 'engine')
    writeFileSync(join(source, 'postinstall.js'), 'never kept')
    execFileSync('tar', ['-czf', join(dir, 'engine.tgz'), '-C', join(dir, 'source'), 'package'])
    served['/engine'] = readFileSync(join(dir, 'engine.tgz'))
    served['/model'] = Buffer.from('the model')
  })
  afterEach(() => new Promise((resolve) => server.close(resolve)))

  const release = (): SpeechRelease => ({
    id: 'one',
    bytes: 100_000,
    model: {
      url: `${base}/model`,
      algorithm: 'sha256',
      digest: createHash('sha256').update('the model').digest('hex'),
      encoding: 'hex',
    },
    engine: {
      url: `${base}/engine`,
      algorithm: 'sha512',
      digest: createHash('sha512').update(served['/engine']!).digest('base64'),
      encoding: 'base64',
    },
  })
  const install = (wanted: SpeechRelease) =>
    installSpeech(join(dir, 'voice'), wanted, new AbortController().signal, () => {}, {
      attempts: 1,
      retryDelayMs: 1,
    })

  it('keeps only the checked add-on and model, and finds them again', async () => {
    const files = await install(release())
    expect(readFileSync(files.engine, 'utf8')).toBe('engine')
    expect(readFileSync(files.model, 'utf8')).toBe('the model')
    expect(readdirSync(join(files.engine, '..'))).toEqual(['index.node'])
    expect(await installedSpeech(join(dir, 'voice'), release())).toEqual(files)
    expect(await installedSpeech(join(dir, 'voice'), { ...release(), id: 'two' })).toBeNull()
  })

  it('goes on where a download was cut off', async () => {
    mkdirSync(join(dir, 'voice', 'one'), { recursive: true })
    writeFileSync(join(dir, 'voice', 'one', 'model.part'), 'the m')
    expect(readFileSync((await install(release())).model, 'utf8')).toBe('the model')
  })

  it.each(['engine', 'model'] as const)('deletes a changed %s and never uses it', async (which) => {
    const wanted = release()
    served[`/${which}`] = Buffer.from('something else')
    await expect(install(wanted)).rejects.toThrow('not what this version of Ramu expects')
    expect(await installedSpeech(join(dir, 'voice'), wanted)).toBeNull()
    expect(readdirSync(join(dir, 'voice', 'one'))).not.toContain(`${which}.part`)
  })
})

describe('the sound and the engine’s process', () => {
  it('opens a voice note as one channel at 16 kHz, and refuses what is longer or no sound', async () => {
    const file = join(dir, 'tone.ogg')
    writeFileSync(file, Buffer.from(TONE, 'base64'))
    const sound = await decodeAudio(file, 5)
    expect(sound.length / SPEECH_RATE).toBeCloseTo(1, 1)
    expect(hasSound(sound)).toBe(true)
    // 440 Hz crosses zero 880 times in a second.
    let crossings = 0
    for (let i = 1; i < sound.length; i++) if (sound[i - 1]! < 0 !== sound[i]! < 0) crossings++
    expect(crossings).toBeGreaterThan(840)
    expect(crossings).toBeLessThan(960)
    await expect(decodeAudio(file, -0.5)).rejects.toMatchObject({ problem: 'too-long' })
    writeFileSync(file, 'not audio at all')
    await expect(decodeAudio(file, 5)).rejects.toMatchObject({ problem: 'format' })
  })

  it('hears silence as silence, and keeps speech while dropping what is above it', () => {
    expect(hasSound(new Float32Array(SPEECH_RATE))).toBe(false)
    const tone = (hertz: number, rate: number) =>
      Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * hertz * i) / rate))
    const loudness = (sound: Float32Array) =>
      Math.sqrt(sound.subarray(1000, -1000).reduce((sum, value) => sum + value * value, 0) / (sound.length - 2000))
    for (const rate of [44_100, 48_000]) {
      expect(resample(tone(1000, rate), rate)).toHaveLength(SPEECH_RATE)
      expect(loudness(resample(tone(1000, rate), rate))).toBeCloseTo(0.707, 1)
      expect(loudness(resample(tone(12_000, rate), rate))).toBeLessThan(0.02)
    }
  })

  it('gives the engine a process of its own without the host’s environment, and ends one that hangs', async () => {
    const entry = join(dir, 'engine.mjs')
    writeFileSync(
      entry,
      `process.once('message', (job) => {
        if (job.engine === 'hang') return setInterval(() => {}, 1000)
        if (job.engine === 'crash') return process.exit(3)
        if (job.engine === 'silent') return process.send({ problem: 'no-speech' })
        process.send({ text: String(process.env.RAMU_TEST_TOKEN), seconds: 1 }, () => process.exit(0))
      })`,
    )
    vi.stubEnv('RAMU_TEST_TOKEN', 'private')
    try {
      expect(await runSpeech({ engine: 'env' }, 10_000, entry)).toEqual({ text: 'undefined', seconds: 1 })
      await expect(runSpeech({ engine: 'silent' }, 10_000, entry)).rejects.toMatchObject({ problem: 'no-speech' })
      await expect(runSpeech({ engine: 'crash' }, 10_000, entry)).rejects.toMatchObject({ problem: 'engine' })
      await expect(runSpeech({ engine: 'hang' }, 300, entry)).rejects.toMatchObject({ problem: 'too-long' })
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
