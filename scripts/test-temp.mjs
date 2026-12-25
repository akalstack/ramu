import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const DAY_MS = 86_400_000

/**
 * Gives a test run one temporary folder and removes it when the run ends, so folders a failed or careless test leaves
 * go too. A run that was killed removes nothing; a later one takes what is a day old. The name is short because a
 * socket's path has little room.
 */
export default function setup() {
  const system = tmpdir()
  for (const name of readdirSync(system)) {
    if (!/^rt-[A-Za-z0-9]{6}$/.test(name)) continue
    try {
      if (Date.now() - statSync(join(system, name)).mtimeMs > DAY_MS) remove(join(system, name))
    } catch {
      // Another run took it first.
    }
  }
  const before = ['TMPDIR', 'TMP', 'TEMP'].map((name) => [name, process.env[name]])
  const temp = mkdtempSync(join(system, 'rt-'))
  // The workers inherit this environment.
  for (const [name] of before) process.env[name] = temp
  return () => {
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
    try {
      remove(temp)
    } catch (error) {
      console.warn(`Could not remove ${temp}: ${error.message}`)
    }
  }
}

const remove = (path) => rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
