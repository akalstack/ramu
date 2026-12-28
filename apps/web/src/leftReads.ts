import { hashKey, type Query } from '@tanstack/react-query'
import type { RamuMethods } from '@ramu/shared/api'
import { isReadMethod, READ_GIVEN_UP } from '@ramu/shared/readMethods'
import { queryClient, ipcQueryKeyOn } from './dataQueries'

/** The read each cached query waits for, by its key. */
const waiting = new Map<string, number>()
/** Calls that wait for a query without showing it, by its key: their read is never given up. */
const awaited = new Map<string, number>()
let lastId = 0
let listening = false

/** Leaving a screen gives up its reads that have not been sent; the query goes back to what it had. */
function listen() {
  if (listening) return
  listening = true
  queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'observerRemoved' || event.query.getObserversCount()) return
    const id = waiting.get(event.query.queryHash)
    if (id !== undefined && !awaited.has(event.query.queryHash)) window.ramu?.dropRead?.(id)
  })
}

/** Keeps the read behind `queryKey` going for a caller that awaits it. */
export function awaitRead(queryKey: readonly unknown[]): () => void {
  const hash = hashKey(queryKey)
  awaited.set(hash, (awaited.get(hash) ?? 0) + 1)
  return () => {
    const left = awaited.get(hash)! - 1
    if (left) awaited.set(hash, left)
    else awaited.delete(hash)
  }
}

/**
 * A query's read on `host`, through `call`, which carries the number it can be given up by. A read given up just as its
 * screen came back is asked again; otherwise its query is put back as it was, without an error.
 */
export async function readForQuery<M extends keyof RamuMethods, T>(
  host: string,
  method: M,
  args: Parameters<RamuMethods[M]>,
  call: (readId?: number) => Promise<T>,
): Promise<T> {
  if (!window.ramu?.readOn || !isReadMethod(method)) return call()
  listen()
  const hash = hashKey(ipcQueryKeyOn(host, method, ...args))
  const id = ++lastId
  waiting.set(hash, id)
  try {
    return await call(id)
  } catch (error) {
    if (!(error instanceof Error && error.message.includes(READ_GIVEN_UP))) throw error
    const query = queryClient.getQueryCache().get(hash) as Query | undefined
    if (!query || query.getObserversCount() || awaited.has(hash)) return await readForQuery(host, method, args, call)
    void query.cancel({ revert: true })
    throw error
  } finally {
    if (waiting.get(hash) === id) waiting.delete(hash)
  }
}
