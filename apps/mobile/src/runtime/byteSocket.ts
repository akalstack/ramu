import type { ByteSocketFactory } from '@ramu/client-runtime/sealed'

/** The socket a sealed connection runs over. */
export const bytesSocket: ByteSocketFactory = (url, handlers) => {
  const WS = globalThis.WebSocket as unknown as new (
    url: string,
    protocols: string | string[] | null,
    options: { headers: Record<string, string> },
  ) => WebSocket
  const ws = new WS(url, null, { headers: { origin: '' } })
  ws.binaryType = 'arraybuffer'
  ws.onopen = () => handlers.onopen()
  ws.onmessage = (event) => {
    if (typeof event.data !== 'string') handlers.onbytes(new Uint8Array(event.data as ArrayBuffer))
  }
  ws.onerror = () => {}
  ws.onclose = () => handlers.onclose({})
  return { send: (bytes) => ws.send(bytes), close: () => ws.close() }
}
