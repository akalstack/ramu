import type { ByteSocketFactory } from '@ramu/client-runtime/sealed'

/** The socket a sealed connection runs over, in a browser: no headers, and only to an address the page may open. */
export const bytesSocket: ByteSocketFactory = (url, handlers) => {
  // A host also names its addresses on its own network. An https page cannot use those, and trying one can make the
  // browser ask to search the local network.
  if (location.protocol === 'https:' && !url.startsWith('wss:')) {
    const refused = setTimeout(() => handlers.onclose({}))
    return { send: () => {}, close: () => clearTimeout(refused) }
  }
  const ws = new WebSocket(url)
  ws.binaryType = 'arraybuffer'
  ws.onopen = () => handlers.onopen()
  ws.onmessage = (event) => {
    if (typeof event.data !== 'string') handlers.onbytes(new Uint8Array(event.data as ArrayBuffer))
  }
  ws.onclose = () => handlers.onclose({})
  return { send: (bytes) => ws.send(bytes as Uint8Array<ArrayBuffer>), close: () => ws.close() }
}
