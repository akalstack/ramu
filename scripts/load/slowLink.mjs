// A link with a delay and a limited speed, as a host reached from elsewhere has.
import { createServer, connect } from 'node:net'

/** One direction: what is sent leaves in order at `mbits`, and arrives `delayMs` after that. */
export function lane(delayMs, mbits) {
  const bytesPerMs = (mbits * 1_000_000) / 8 / 1000
  let free = 0
  return (bytes) => {
    const now = performance.now()
    free = Math.max(now, free) + bytes / bytesPerMs
    return free + delayMs - now
  }
}

/** A port that passes everything to `port` through such a link. `set` changes the link, `read` gives what came down. */
export async function slowProxy(port, listen) {
  let up = lane(0, 1000)
  let down = lane(0, 1000)
  let counted = { down: 0, up: 0, last: 0 }
  const sockets = new Set()
  const server = createServer({ noDelay: true }, (client) => {
    const host = connect({ port, host: '127.0.0.1', noDelay: true })
    for (const [from, to, way] of [
      [client, host, 'up'],
      [host, client, 'down'],
    ]) {
      sockets.add(from)
      // One timer at a time, so the pieces arrive in the order they were sent.
      const waiting = []
      const next = () =>
        setTimeout(
          () => {
            const now = performance.now()
            while (waiting.length && waiting[0].at <= now) {
              const { chunk } = waiting.shift()
              if (way === 'down') counted.last = now
              if (!to.destroyed) to.write(chunk)
            }
            if (waiting.length) next()
          },
          Math.max(1, waiting[0].at - performance.now()),
        )
      from.on('data', (chunk) => {
        counted[way] += chunk.length
        const at = performance.now() + (way === 'up' ? up : down)(chunk.length)
        if (waiting.push({ at, chunk }) === 1) next()
      })
      from.on('close', () => (sockets.delete(from), setTimeout(() => to.destroy(), 200)))
      from.on('error', () => to.destroy())
    }
  })
  await new Promise((done) => server.listen(listen, '127.0.0.1', done))
  return {
    set(rttMs, mbits) {
      up = lane(rttMs / 2, mbits)
      down = lane(rttMs / 2, mbits)
    },
    start: () => (counted = { down: 0, up: 0, last: performance.now() }),
    read: () => ({ ...counted }),
    /** Every connection ends, as when a computer changes network; a new one is let through. */
    drop() {
      for (const socket of sockets) socket.destroy()
    },
    close() {
      for (const socket of sockets) socket.destroy()
      server.close()
    },
  }
}
