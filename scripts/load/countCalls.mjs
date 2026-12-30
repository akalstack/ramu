// Loaded into a made-up host's service: writes down each call a client made, with what its answer weighed as text.
import { appendFileSync } from 'node:fs'
import { isMainThread } from 'node:worker_threads'

if (isMainThread && process.env.LOAD_CALLS) {
  const { parse, stringify } = JSON
  JSON.parse = (text, ...rest) => {
    const value = parse(text, ...rest)
    if (value?.t === 'invoke' && typeof value.method === 'string')
      appendFileSync(
        process.env.LOAD_CALLS,
        stringify({ at: Date.now(), method: value.method, args: value.args }) + '\n',
      )
    return value
  }
}
