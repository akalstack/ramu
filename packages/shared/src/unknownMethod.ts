/** Whether an error indicates the remote host predates a method (`Unknown method …`). */
export function isUnknownMethodError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /\bUnknown method\b/.test(message)
}
