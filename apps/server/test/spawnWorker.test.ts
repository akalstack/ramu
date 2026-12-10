import { createInterface } from 'node:readline'
import { expect, it } from 'vitest'
import { spawnProvider, type ProviderChild } from '../src/agent/spawnWorker'
import { asProcessOwner, processRoots, trackProcess } from '../src/agent/processOwners'

const node = (source: string, stderr = false) =>
  spawnProvider(process.execPath, ['-e', source], { stderr, env: process.env })
const exited = (child: ProviderChild) =>
  new Promise<[number | null, NodeJS.Signals | null]>((resolve) =>
    child.once('exit', (code: number | null, signal: NodeJS.Signals | null) => resolve([code, signal])),
  )
const block = (ms: number) => {
  const until = performance.now() + ms
  while (performance.now() < until);
}

it('reads a process’s output while this thread is busy, so the process never waits on it', async () => {
  // Writes 4 MB in one go, as a provider writes a few screenshots, and reports how long the write took.
  const child = node(`
    const started = performance.now()
    process.stdout.write('x'.repeat(4_000_000) + '\\n', () => process.stdout.write('waited ' + (performance.now() - started) + '\\n'))
  `)
  const lines: string[] = []
  const reading = (async () => {
    for await (const line of createInterface({ input: child.stdout })) lines.push(line)
  })()
  await new Promise((resolve) => child.once('spawn', resolve))
  // This thread is busy far longer than the write takes once something reads the pipe.
  block(1_500)
  await reading
  expect(lines[0]).toHaveLength(4_000_000)
  expect(Number(lines[1]!.split(' ')[1])).toBeLessThan(1_000)
  expect(await exited(child)).toEqual([0, null])
})

it('carries input, error output and the exit as a started process does', async () => {
  const child = node(
    `process.stdin.on('data', (data) => { process.stdout.write(String(data).toUpperCase()); process.stderr.write('noted'); process.exit(3) })`,
    true,
  )
  const errors: string[] = []
  child.stderr!.on('data', (data: Buffer) => errors.push(String(data)))
  const output: string[] = []
  child.stdout.on('data', (data: Buffer) => output.push(String(data)))
  const closed = new Promise((resolve) => child.once('close', (...args) => resolve(args)))
  child.stdin.write('hello')
  expect(await exited(child)).toEqual([3, null])
  expect(await closed).toEqual([3, null])
  expect(output.join('')).toBe('HELLO')
  expect(errors.join('')).toBe('noted')
  expect(child.exitCode).toBe(3)
})

it('kills, and names the session that started it once it has an id', async () => {
  const child = asProcessOwner('session-1', () => trackProcess(node('setInterval(() => {}, 1000)')))
  await new Promise((resolve) => child.once('spawn', resolve))
  expect(processRoots().get(child.pid!)).toBe('session-1')
  expect(child.kill('SIGTERM')).toBe(true)
  expect(await exited(child)).toEqual([null, 'SIGTERM'])
  expect(child.killed).toBe(true)
  expect(processRoots().has(child.pid!)).toBe(false)
  expect(child.kill()).toBe(false)
})

it('reports a program that cannot start', async () => {
  const child = spawnProvider('/nonexistent/provider-cli', [], { stderr: false })
  const error = await new Promise<Error & { code?: string }>((resolve) => child.once('error', resolve))
  expect(error.code).toBe('ENOENT')
  expect(child.pid).toBeUndefined()
})

it('ends the process when its signal aborts', async () => {
  const abort = new AbortController()
  const child = spawnProvider(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    stderr: false,
    signal: abort.signal,
  })
  await new Promise((resolve) => child.once('spawn', resolve))
  abort.abort()
  expect(await exited(child)).toEqual([null, 'SIGTERM'])
})
