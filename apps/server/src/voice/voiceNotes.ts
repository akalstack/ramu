import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { VOICE_NOTES_BYTES, VOICE_NOTE_LANGUAGES, type VoiceNotesStatus } from '@ramu/shared/voiceNotes'
import { readMemoryPressure } from '../background/resources'
import { SpeechError, type SpeechProblem } from './decodeAudio'
import { installedSpeech, installSpeech, type SpeechFiles } from './speechInstall'
import { runSpeech, type SpeechJob } from './speechProcess'
import { speechRelease, type SpeechRelease } from './speechRelease'

const SETTING = 'voice-notes'
/** The longest note written down, in seconds. */
export const LONGEST_NOTE = 10 * 60
/** A slow host needs about half the note's own length; past this it is given up. */
const RUN_MS = 8 * 60_000
const PROBE_MS = 60_000
/** Notes waiting behind the one being written down. */
const WAITING = 20
const PROGRESS_MS = 1000

/** Why a note could not be written down, for the agent and the person. */
const REASONS: Record<SpeechProblem | 'busy' | 'memory' | 'missing', string> = {
  'too-long': 'it is longer than the 10 minutes Ramu writes down, or took too long',
  'no-speech': 'no speech was heard in it',
  format: 'this host cannot open this kind of audio',
  engine: 'the speech engine failed on this host',
  busy: 'too many voice notes are waiting',
  memory: 'this host is too low on memory right now',
  missing: 'the speech model is not on this host',
}

export class NotWritten extends Error {
  constructor(readonly reason: keyof typeof REASONS) {
    super(REASONS[reason])
  }
}

interface Setting {
  on: boolean
  language: string
}

export interface VoiceNotesParts {
  release: SpeechRelease | null
  install: typeof installSpeech
  run: (job: SpeechJob, timeoutMs: number) => Promise<{ text: string; seconds: number }>
  memoryLow: () => Promise<boolean>
  /** How long a note waits for memory, and between looks at it. */
  waitMs: number
  lookMs: number
}

/**
 * Voice notes as text, on this host alone. Off until the person turns it on, which is also the only thing that downloads
 * the engine and its model: an update of Ramu never does. One note is written down at a time, each in a process that
 * ends with it, so the model holds no memory between notes.
 */
export class VoiceNotes {
  private files: SpeechFiles | null = null
  private download: { stop: AbortController; received: number; done: Promise<void> } | null = null
  private error: string | null = null
  private last: Promise<unknown> = Promise.resolve()
  private waiting = 0
  private readonly parts: VoiceNotesParts
  /** Settles once what is on disk was looked at. */
  readonly loaded: Promise<void>

  constructor(
    private readonly dir: string,
    private readonly getState: <T>(key: string, fallback: T) => T,
    private readonly setState: (key: string, value: unknown) => void,
    private readonly changed: () => void,
    parts: Partial<VoiceNotesParts> = {},
  ) {
    this.parts = {
      release: speechRelease(),
      install: installSpeech,
      run: runSpeech,
      memoryLow: async () => (await readMemoryPressure()) === 'critical',
      waitMs: 60_000,
      lookMs: 5000,
      ...parts,
    }
    const { release } = this.parts
    this.loaded = (release ? installedSpeech(dir, release) : Promise.resolve(null)).then((files) => {
      this.files ??= files
    })
  }

  private setting(): Setting {
    return this.getState<Setting>(SETTING, { on: false, language: 'auto' })
  }

  status(): VoiceNotesStatus {
    const { on, language } = this.setting()
    const { release } = this.parts
    return {
      on: on && !!release,
      state: !release ? 'unsupported' : this.download ? 'downloading' : this.files ? 'ready' : 'missing',
      ...(this.download ? { received: this.download.received } : {}),
      total: release?.bytes ?? VOICE_NOTES_BYTES,
      ...(this.error ? { error: this.error } : {}),
      language,
    }
  }

  /** Turning it on downloads what is missing; turned on again after a failure, it goes on where it stopped. */
  async set(change: { on?: boolean; language?: string }): Promise<VoiceNotesStatus> {
    await this.loaded
    if (change.language && change.language !== 'auto' && !VOICE_NOTE_LANGUAGES.some(({ id }) => id === change.language))
      throw new Error('That language is not one to choose here.')
    if (change.on && !this.parts.release) throw new Error('Voice notes can’t be written down on this host.')
    this.setState(SETTING, { ...this.setting(), ...change })
    if (change.on === false) this.download?.stop.abort()
    if (change.on && !this.files && !this.download) this.fetch(this.parts.release!)
    this.changed()
    return this.status()
  }

  private fetch(release: SpeechRelease) {
    this.error = null
    const stop = new AbortController()
    let shown = 0
    const received = (bytes: number) => {
      if (this.download?.stop !== stop) return
      this.download.received = bytes
      if (Date.now() - shown < PROGRESS_MS) return
      shown = Date.now()
      this.changed()
    }
    const work = async () => {
      const files = await this.parts.install(this.dir, release, stop.signal, received)
      // Loaded once now, so a host it cannot run on says so here and not at the first voice note.
      await this.parts.run({ engine: files.engine }, PROBE_MS).catch((cause: unknown) => {
        throw new Error('The speech engine does not start on this host.', { cause })
      })
      stop.signal.throwIfAborted()
      this.files = files
      await this.clear(release.id)
    }
    const done = work()
      .catch((error: unknown) => {
        if (stop.signal.aborted) return
        console.error('Voice notes:', error)
        this.error = error instanceof Error ? error.message : String(error)
      })
      .finally(() => {
        this.download = null
        this.changed()
        // Turned on again while the stopped download was ending.
        if (stop.signal.aborted && this.setting().on && !this.files) this.fetch(release)
      })
    this.download = { stop, received: 0, done }
  }

  /** Turns it off and deletes what it downloaded, once the note being written down is done. */
  async remove(): Promise<VoiceNotesStatus> {
    this.setState(SETTING, { ...this.setting(), on: false })
    this.download?.stop.abort()
    await this.download?.done
    await this.last
    this.files = null
    this.error = null
    await this.clear()
    this.changed()
    return this.status()
  }

  /** Deletes earlier releases' files, or every one. */
  private async clear(keep?: string) {
    for (const name of await readdir(this.dir).catch(() => []))
      if (name !== keep) await rm(join(this.dir, name), { recursive: true, force: true })
  }

  /** What was said in a kept audio file. A `NotWritten` says why there is nothing. */
  async write(path: string, seconds?: number): Promise<{ text: string; seconds: number }> {
    await this.loaded
    if (!this.files) throw new NotWritten('missing')
    if (seconds && seconds > LONGEST_NOTE) throw new NotWritten('too-long')
    if (this.waiting >= WAITING) throw new NotWritten('busy')
    this.waiting++
    const turn = this.last.then(() => this.writeNow(path))
    this.last = turn.catch(() => {})
    try {
      return await turn
    } finally {
      this.waiting--
    }
  }

  private async writeNow(path: string): Promise<{ text: string; seconds: number }> {
    for (let waited = 0; await this.parts.memoryLow(); waited += this.parts.lookMs) {
      if (waited >= this.parts.waitMs) throw new NotWritten('memory')
      await new Promise((resolve) => setTimeout(resolve, this.parts.lookMs))
    }
    // It may have been turned off or removed while this one waited.
    if (!this.files || !this.setting().on) throw new NotWritten('missing')
    try {
      return await this.parts.run(
        {
          engine: this.files.engine,
          audio: { path, model: this.files.model, language: this.setting().language, limit: LONGEST_NOTE },
        },
        RUN_MS,
      )
    } catch (error) {
      if (!(error instanceof SpeechError)) throw new NotWritten('engine')
      if (error.problem === 'engine') console.error('Voice notes:', error.cause ?? error)
      throw new NotWritten(error.problem)
    }
  }

  async stop(): Promise<void> {
    this.download?.stop.abort()
    await this.download?.done
  }
}
