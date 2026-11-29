import type { Attachment } from './types'

/** Why a recording ended. `source` is its device, tab or control of it going away; `turned` is its picture changing size. */
export type RecordingEnd = 'agent' | 'person' | 'length' | 'size' | 'source' | 'run' | 'turned'

/** A thread's recording under way, for the control that stops it. Never a computer: only its test device or a tab. */
export interface ActiveRecording {
  id: string
  kind: 'device' | 'browser'
  name: string
  startedAt: number
}

/** A finished recording, as its card in the thread shows it. */
export interface ThreadRecording {
  id: string
  kind: 'device' | 'browser'
  name: string
  endedBy: RecordingEnd
  seconds: number
  frames: number
  /** Frames over the whole recording, low when little moved, and the most in any one second. */
  averageFps: number
  peakFps: number
  video?: Attachment
  /** Why there is no video. */
  error?: string
}

/** English copy keys for a recording that its agent did not end; null needs no saying. */
export const RECORDING_ENDED: Record<RecordingEnd, string | null> = {
  agent: null,
  person: 'You stopped it',
  length: 'Stopped at the one-minute limit',
  size: 'Stopped at the size limit',
  source: 'Stopped when the agent no longer had the screen',
  run: 'Stopped when the agent finished',
  turned: 'Stopped when the screen turned',
}
