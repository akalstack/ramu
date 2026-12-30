// Loaded into a made-up host's service: writes down each call a client made, with what its answer weighed as text.
import { appendFileSync } from 'node:fs'
import { isMainThread } from 'node:worker_threads'

if (isMainThread && process.env.LOAD_CALLS) {
  const { parse, stringify } = JSON
  const asked = new Map()
  JSON.parse = (text, ...rest) => {
    const value = parse(text, ...rest)
    if (value?.t === 'invoke' && typeof value.method === 'string') {
      asked.set(value.id, value.method)
      appendFileSync(
        process.env.LOAD_CALLS,
        stringify({ at: Date.now(), method: value.method, args: value.args }) + '\n',
      )
    }
    return value
  }
  JSON.stringify = (value, ...rest) => {
    const text = stringify(value, ...rest)
    if (value?.t === 'result' && asked.has(value.id)) {
      appendFileSync(process.env.LOAD_CALLS, stringify({ answered: asked.get(value.id), chars: text.length }) + '\n')
      asked.delete(value.id)
    }
    return text
  }
}
