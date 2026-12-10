import { randomUUID } from 'node:crypto'
import type { ActiveRecording, RecordingEnd } from '@ramu/shared/recording'
import { h264Video, jpegVideo, parametersOf, type RecordedVideo } from './media'
import { recordingTiming, type RecordingTiming } from './timing'

/** A recording stops by itself past either limit, and what it has so far is kept. */
const LIMITS = { ms: 60_000, bytes: 60 * 1024 * 1024 }

interface Size {
  width: number
  height: number
}
type Opened = Size & { stop(): void }

/**
 * What may be recorded: a thread's own test device, or a browser tab its run controls. There is no source for a
 * computer, so the real screen can never be recorded.
 */
export type RecordingSource = { name: string } & (
  | { kind: 'device'; open(frame: (unit: { key: boolean; nalus: Buffer[] }) => void): Promise<Opened> }
  | { kind: 'browser'; open(frame: (jpeg: Buffer) => void): Promise<Opened> }
)

export interface FinishedRecording extends RecordingTiming {
  id: string
  name: string
  kind: RecordingSource['kind']
  endedBy: RecordingEnd
  video: RecordedVideo
  /** When each frame arrived, in milliseconds from the first. */
  times: number[]
}

/** What is known of a recording however it ended, its video made or not. */
export interface EndedRecording extends Pick<FinishedRecording, 'id' | 'name' | 'kind' | 'endedBy'> {
  threadId: string
  runId: string
}

interface Active {
  id: string
  threadId: string
  runId: string
  source: RecordingSource
  startedAt: number
  times: number[]
  units: { at: number; key: boolean; nalus: Buffer[] }[]
  images: { at: number; data: Buffer }[]
  parameters: string
  bytes: number
  opened: Opened | null
  finished: Promise<FinishedRecording> | null
  timer: ReturnType<typeof setTimeout> | null
}

/** One recording at a time per thread, started by its agent and stopped by anyone, a limit, or its source ending. */
export class Recordings {
  private readonly active = new Map<string, Active>()

  constructor(
    private readonly options: {
      /** A recording started or ended, so its thread shows or hides it. */
      changed(threadId: string): void
      /** One that ended any way, with its video or why it has none. Nothing else keeps it. */
      finished(recording: EndedRecording, result: FinishedRecording | Error): void | Promise<void>
      now?: () => number
      limits?: typeof LIMITS
      encode?: { h264: typeof h264Video; jpeg: typeof jpegVideo }
    },
  ) {}

  private get now() {
    return this.options.now ?? Date.now
  }

  /** The thread's recording under way, for its Stop control. */
  current(threadId: string): ActiveRecording | null {
    const entry = this.active.get(threadId)
    return entry && !entry.finished
      ? { id: entry.id, kind: entry.source.kind, name: entry.source.name, startedAt: entry.startedAt }
      : null
  }

  async start(threadId: string, runId: string, source: RecordingSource): Promise<{ id: string }> {
    if (this.active.has(threadId)) throw new Error('This thread is already recording. Stop that recording first.')
    const limits = this.options.limits ?? LIMITS
    const entry: Active = {
      id: randomUUID(),
      threadId,
      runId,
      source,
      startedAt: this.now(),
      times: [],
      units: [],
      images: [],
      parameters: '',
      bytes: 0,
      opened: null,
      finished: null,
      timer: null,
    }
    this.active.set(threadId, entry)
    this.options.changed(threadId)
    /** The frame's time once it counts; null when the recording is over or just reached its limit. */
    const admit = (bytes: number): number | null => {
      if (entry.finished) return null
      if (entry.bytes + bytes > limits.bytes) {
        void this.end(entry, 'size').catch(() => {})
        return null
      }
      if (!entry.times.length) entry.startedAt = this.now()
      const at = Math.max(this.now() - entry.startedAt, (entry.times.at(-1) ?? -1) + 1)
      entry.bytes += bytes
      entry.times.push(at)
      return at
    }
    try {
      const opened = await (source.kind === 'device'
        ? source.open(({ key, nalus }) => {
            // Nothing can be shown before the first key frame.
            if (!entry.times.length && !key) return
            if (key) {
              const parameters = Buffer.concat(parametersOf(nalus)).toString('base64')
              if (entry.parameters && parameters !== entry.parameters) {
                void this.end(entry, 'turned').catch(() => {})
                return
              }
              entry.parameters = parameters
            }
            const at = admit(nalus.reduce((total, nalu) => total + nalu.length, 0))
            if (at !== null) entry.units.push({ at, key, nalus })
          })
        : source.open((data) => {
            const at = admit(data.length)
            if (at !== null) entry.images.push({ at, data })
          }))
      entry.opened = opened
      // Stopped while its source opened: let go of it now.
      if (entry.finished) {
        opened.stop()
        throw new Error('The recording was stopped before it began.')
      }
    } catch (error) {
      this.drop(entry)
      throw error
    }
    entry.timer = setTimeout(() => void this.end(entry, 'length').catch(() => {}), limits.ms)
    entry.timer.unref?.()
    return { id: entry.id }
  }

  /** Ends the thread's recording. A run may end only its own; the person may end any, named so a late press ends no other. */
  stop(threadId: string, by: { runId: string } | { recordingId: string }): Promise<FinishedRecording> {
    const entry = this.active.get(threadId)
    if (!entry || ('runId' in by ? entry.runId !== by.runId : entry.id !== by.recordingId))
      return Promise.reject(new Error('That recording has already ended.'))
    return this.end(entry, 'runId' in by ? 'agent' : 'person')
  }

  /** A run ended: its recording ends with it. */
  endRun(threadId: string, runId: string): void {
    const entry = this.active.get(threadId)
    if (entry?.runId === runId) void this.end(entry, 'run').catch(() => {})
  }

  /** The device was let go, the tab closed, or access to either ended. */
  endSource(threadId: string, kind: RecordingSource['kind']): void {
    const entry = this.active.get(threadId)
    if (entry?.source.kind === kind) void this.end(entry, 'source').catch(() => {})
  }

  private drop(entry: Active) {
    if (entry.timer) clearTimeout(entry.timer)
    if (this.active.get(entry.threadId) === entry) this.active.delete(entry.threadId)
    this.options.changed(entry.threadId)
  }

  /** Stops capture at once; the video is made after that. Every later call gets the same result. */
  private end(entry: Active, endedBy: RecordingEnd): Promise<FinishedRecording> {
    if (entry.finished) return entry.finished
    const endedAt = entry.times.length ? this.now() - entry.startedAt : 0
    const opened = entry.opened
    const make = async (): Promise<FinishedRecording> => {
      if (!opened || !entry.times.length) throw new Error('The recording ended before any picture arrived.')
      const size = { width: opened.width, height: opened.height }
      const encode = this.options.encode ?? { h264: h264Video, jpeg: jpegVideo }
      const video = await (entry.source.kind === 'device'
        ? encode.h264(entry.units, size, endedAt)
        : encode.jpeg(entry.images, size, endedAt))
      return {
        id: entry.id,
        name: entry.source.name,
        kind: entry.source.kind,
        endedBy,
        video,
        times: entry.times,
        ...recordingTiming(entry.times, endedAt),
      }
    }
    entry.finished = make()
    opened?.stop()
    this.drop(entry)
    const about: EndedRecording = {
      id: entry.id,
      threadId: entry.threadId,
      runId: entry.runId,
      name: entry.source.name,
      kind: entry.source.kind,
      endedBy,
    }
    entry.finished.then(
      (result) => this.options.finished(about, result),
      (error: unknown) => this.options.finished(about, error instanceof Error ? error : new Error(String(error))),
    )
    return entry.finished
  }
}
