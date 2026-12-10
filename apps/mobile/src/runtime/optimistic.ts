// A change shown before the host answers, and put back when it refuses. No React Native in here, so it is unit tested.

/**
 * Shows `next` at once, then makes the host call. The host's answer replaces it when the call returns one; a refusal puts
 * `previous` back and passes the host's reason to `fail`. Resolves with whether the change held.
 */
export async function optimistic<T>({
  set,
  previous,
  next,
  call,
  fail,
}: {
  set: (value: T) => void
  previous: T
  next: T
  call: () => Promise<T | void>
  fail: (message: string) => void
}): Promise<boolean> {
  set(next)
  try {
    const answer = await call()
    if (answer !== undefined) set(answer)
    return true
  } catch (error) {
    set(previous)
    fail(error instanceof Error ? error.message : String(error))
    return false
  }
}
