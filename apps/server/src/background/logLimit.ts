import { closeSync, fstatSync, ftruncateSync, openSync, readSync, writeSync } from 'node:fs'

const LIMIT_BYTES = 8 * 1024 * 1024
const KEPT_BYTES = 2 * 1024 * 1024
const CHECK_EVERY_MS = 60 * 60_000

/**
 * Cuts a log that grew past `limit` down to its newest whole lines. It is cut in place and not renamed: the service's
 * output goes on into the same open file, whose writes always land at its end. Returns whether it was cut.
 */
export function cutLog(path: string, limit = LIMIT_BYTES, kept = KEPT_BYTES): boolean {
  let read: number | null = null
  let write: number | null = null
  try {
    read = openSync(path, 'r')
    const size = fstatSync(read).size
    if (size <= limit) return false
    const tail = Buffer.alloc(kept)
    const length = readSync(read, tail, 0, kept, size - kept)
    // The part starts mid-line.
    const newest = tail.subarray(tail.indexOf(0x0a) + 1, length)
    write = openSync(path, 'r+')
    ftruncateSync(write, 0)
    writeSync(write, newest, 0, newest.length, 0)
    return true
  } catch {
    // No log yet, or one that cannot be changed: it is only kept shorter, never needed.
    return false
  } finally {
    if (read !== null) closeSync(read)
    if (write !== null) closeSync(write)
  }
}

/** Keeps the service's log short, now and while the service runs. */
export function limitLog(path: string): void {
  cutLog(path)
  setInterval(() => cutLog(path), CHECK_EVERY_MS).unref()
}
