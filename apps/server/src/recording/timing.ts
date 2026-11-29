/** What a recording's frames say about motion. Times are milliseconds from its first frame. */
export interface RecordingTiming {
  frames: number
  seconds: number
  /** Frames over the whole recording. A still screen sends few, so this is low when little moved. */
  averageFps: number
  /** The most frames in any one second: how smoothly it moved at its busiest. */
  peakFps: number
}

const tenth = (value: number) => Math.round(value * 10) / 10

/** The real frame rate, from when each frame arrived rather than from a nominal rate. */
export function recordingTiming(times: readonly number[], endedAt: number): RecordingTiming {
  const seconds = Math.max(endedAt, times.at(-1) ?? 0) / 1000
  let peak = 0
  let first = 0
  for (let last = 0; last < times.length; last++) {
    while (times[last]! - times[first]! >= 1000) first++
    peak = Math.max(peak, last - first + 1)
  }
  return {
    frames: times.length,
    seconds: tenth(seconds),
    averageFps: seconds ? tenth(times.length / seconds) : 0,
    peakFps: peak,
  }
}

/**
 * Which frames to look at between `from` and `to` (ms): every one when they fit in `count`, else spread evenly over
 * the frames there, so a burst of motion gets more pictures than a still stretch. The first and last are kept.
 */
export function pickFrames(times: readonly number[], from: number, to: number, count: number): number[] {
  const within = times.flatMap((time, index) => (time >= from && time <= to ? [index] : []))
  if (within.length <= count) return within
  if (count === 1) return [within[0]!]
  return Array.from({ length: count }, (_, index) => within[Math.round((index * (within.length - 1)) / (count - 1))]!)
}
