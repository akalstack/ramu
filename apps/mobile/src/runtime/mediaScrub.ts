/** A position in seconds as a player shows it: `1:05`, or `1:02:03` past an hour. */
export function clock(seconds: number): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  const s = String(total % 60).padStart(2, '0')
  const m = Math.floor(total / 60) % 60
  const h = Math.floor(total / 3600)
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/** Where a touch at `x` on a bar `width` wide seeks to, in seconds, kept inside the media. */
export function seekTarget(x: number, width: number, duration: number): number {
  if (!(duration > 0) || !(width > 0)) return 0
  return Math.min(1, Math.max(0, x / width)) * duration
}
