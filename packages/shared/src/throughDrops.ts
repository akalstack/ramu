import { systemErrorKind } from '@ramu/shared/systemErrors'

/** Waits between tries of a read whose connection dropped: long enough for a phone to come back from sleep. */
const RETRY_AFTER = [500, 1_500, 4_000, 8_000]

/** Reads again by itself while the connection drops; any other failure is the answer. `live` false stops it. */
export async function throughDrops<T>(
  read: () => Promise<T>,
  {
    live = () => true,
    dropped = (error) => systemErrorKind(error) === 'offline',
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }: { live?: () => boolean; dropped?: (error: unknown) => boolean; wait?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  for (let attempt = 0; ; attempt++)
    try {
      return await read()
    } catch (error) {
      const after = RETRY_AFTER[attempt]
      if (after === undefined || !dropped(error) || !live()) throw error
      await wait(after)
      if (!live()) throw error
    }
}
