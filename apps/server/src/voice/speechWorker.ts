import { createRequire } from 'node:module'
import { decodeAudio, hasSound, SpeechError } from './decodeAudio'
import type { SpeechAnswer, SpeechJob } from './speechProcess'

/** What the add-on gives; whisper.cpp itself is in there. */
interface Engine {
  WhisperContext: new (options: { filePath: string; useGpu: boolean; useFlashAttn: boolean }) => {
    transcribeData(
      sound: ArrayBuffer,
      options: { language: string; temperature: number; suppressNst: boolean },
    ): { promise: Promise<{ result: string; language: string }> }
    release(): Promise<void>
  }
}

/** The words, without what engines write for sounds: "[Music]", "(laughs)", a lone full stop. */
const spoken = (text: string) => {
  const words = text
    .replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|♪/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return /[\p{L}\p{N}]/u.test(words) ? words : ''
}

async function transcribe(job: SpeechJob): Promise<SpeechAnswer> {
  let engine: Engine
  try {
    engine = createRequire(job.engine)(job.engine) as Engine
    if (typeof engine.WhisperContext !== 'function') throw new Error('It is not the speech engine.')
  } catch (error) {
    throw new SpeechError('engine', { cause: error })
  }
  if (!job.audio) return { text: '', seconds: 0 }
  const sound = await decodeAudio(job.audio.path, job.audio.limit)
  if (!hasSound(sound)) throw new SpeechError('no-speech')
  const pcm = Int16Array.from(sound, (value) => Math.max(-1, Math.min(1, value)) * 32767)
  try {
    const gpu = process.platform === 'darwin' && process.arch === 'arm64'
    const context = new engine.WhisperContext({ filePath: job.audio.model, useGpu: gpu, useFlashAttn: gpu })
    const { result } = await context.transcribeData(pcm.buffer, {
      language: job.audio.language,
      temperature: 0,
      suppressNst: true,
    }).promise
    // Released only now: without a use after the wait, the context could be collected while it still works.
    await context.release()
    const text = spoken(result)
    if (!text) throw new SpeechError('no-speech')
    return { text, seconds: Math.round(sound.length / 16_000) }
  } catch (error) {
    throw error instanceof SpeechError ? error : new SpeechError('engine', { cause: error })
  }
}

process.once('message', (job: SpeechJob) => {
  transcribe(job)
    .catch((error: unknown): SpeechAnswer => {
      const cause = error instanceof SpeechError ? error.cause : error
      if (cause) console.error(cause instanceof Error ? cause.message : String(cause))
      return { problem: error instanceof SpeechError ? error.problem : 'engine' }
    })
    // Ended at once: the add-on's own clean-up at a normal exit can fail after the answer is already there.
    .then((answer) => process.send!(answer, () => process.kill(process.pid, 'SIGKILL')))
})
