/** Wheel events closer together than this belong to one gesture, momentum included. */
const GESTURE_GAP_MS = 200

/**
 * Where a wheel gesture goes, decided when it starts, as browsers do for an ordinary scroll box: a gesture that starts
 * where the box can still scroll stays in the box for its whole length, even after it reaches the end; a new gesture
 * that starts at the end moves what is behind the box.
 */
export function wheelLatch() {
  let last = -Infinity
  let inside = false
  return (event: { deltaY: number; timeStamp: number }, canScroll: (deltaY: number) => boolean): boolean => {
    if (event.timeStamp - last > GESTURE_GAP_MS) inside = canScroll(event.deltaY)
    last = event.timeStamp
    return inside
  }
}
