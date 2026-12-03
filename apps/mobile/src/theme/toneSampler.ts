import { Platform } from 'react-native'
import { sampleTones } from '@ramu/shared/themeBackdrop'

/** A picture waiting to be read, and what to tell the caller. */
export interface ToneRequest {
  data: string
  blur: number
  done: (tones: [string, string] | null) => void
}

const queue: ToneRequest[] = []
const listeners = new Set<() => void>()

export const pendingTones = () => queue[0]
export function subscribeTones(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Ends the request being read and moves on to the next. */
export function finishTones(pixels: number[] | null) {
  const request = queue.shift()
  request?.done(pixels?.length ? sampleTones(Uint8Array.from(pixels)) : null)
  listeners.forEach((listener) => listener())
}

/**
 * The darkest and lightest colors a picture shows once blurred as it will be drawn, read by a hidden web view (React
 * Native cannot read pixels itself). Null when the picture cannot be read: the theme then keeps the tones it carried,
 * or the strictest assumption.
 */
export function readTones(data: string, blur: number): Promise<[string, string] | null> {
  if (Platform.OS === 'web') return Promise.resolve(null)
  return new Promise((done) => {
    const request: ToneRequest = { data, blur, done }
    queue.push(request)
    if (queue.length === 1) listeners.forEach((listener) => listener())
    // A web view that never answers must not hold up the theme: it is kept with the tones it carried.
    setTimeout(() => {
      const at = queue.indexOf(request)
      if (at === 0) finishTones(null)
      else if (at > 0) {
        queue.splice(at, 1)
        done(null)
      }
    }, 15_000)
  })
}
