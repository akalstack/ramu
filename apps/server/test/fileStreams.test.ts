import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  symlinkSync,
  truncateSync,
  unlinkSync,
  writeFileSync,
  rmSync,
} from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { registerFileHandlers } from '../src/ipc/handlers/files'
import type { HandlerContext } from '../src/ipc/types'
import { serveFileStream } from '../src/workspace/fileStreams'

const SIZE = 3 * 1024 ** 3
let root: string
let outside: string
let base: string
const native = vi.fn(async () => null)
const server = createServer((req, res) => {
  if (!serveFileStream(req, res)) res.writeHead(418).end()
})
const call = (method: 'files.stream' | 'files.info' | 'files.open', path: string) => {
  const context = {
    workspace: { projectIdOf: () => 'p', managedFolders: () => [] },
    host: { userData: join(root, 'data'), native },
    cwdOf: () => join(root, 'repo'),
  } as unknown as HandlerContext
  return registerFileHandlers(context)[method]!.run('t' as never, 'r' as never, path as never) as Promise<never>
}

beforeEach(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-file-streams-')))
  outside = join(root, 'secret.mp4')
  mkdirSync(join(root, 'repo'))
  writeFileSync(outside, 'secret')
  // Grown without being written, so it takes no room on disk.
  writeFileSync(join(root, 'repo/film.mp4'), 'start')
  truncateSync(join(root, 'repo/film.mp4'), SIZE)
  native.mockClear()
  if (!server.listening) await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterEach(() => {
  server.closeAllConnections()
  rmSync(root, { recursive: true, force: true })
})

it('streams a video of several gigabytes, reading only where the player seeks', async () => {
  expect(await call('files.info', 'film.mp4')).toEqual({ size: SIZE })
  const { path } = await call('files.stream', 'film.mp4')
  const before = process.memoryUsage().rss
  const whole = await fetch(`${base}${path}`)
  expect([whole.status, whole.headers.get('content-length'), whole.headers.get('content-type')]).toEqual([
    200,
    String(SIZE),
    'video/mp4',
  ])
  // The player leaves after the first bytes.
  const reader = whole.body!.getReader()
  expect(
    Buffer.from((await reader.read()).value!)
      .subarray(0, 5)
      .toString(),
  ).toBe('start')
  await reader.cancel()
  const end = await fetch(`${base}${path}`, { headers: { Range: `bytes=${SIZE - 4}-` } })
  expect([end.status, end.headers.get('content-range')]).toEqual([206, `bytes ${SIZE - 4}-${SIZE - 1}/${SIZE}`])
  expect(await end.arrayBuffer()).toHaveProperty('byteLength', 4)
  expect(process.memoryUsage().rss - before).toBeLessThan(300 * 1024 ** 2)
})

it('checks the path again for every request, and never leaves the folder', async () => {
  await expect(call('files.stream', '../secret.mp4')).rejects.toThrow()
  await expect(call('files.stream', 'gone.mp4')).rejects.toThrow()
  writeFileSync(join(root, 'repo/page.html'), '<script></script>')
  await expect(call('files.stream', 'page.html')).rejects.toThrow('Unsupported')
  const { path } = await call('files.stream', 'film.mp4')
  unlinkSync(join(root, 'repo/film.mp4'))
  expect((await fetch(`${base}${path}`)).status).toBe(404)
  symlinkSync(outside, join(root, 'repo/film.mp4'))
  expect((await fetch(`${base}${path}`)).status).toBe(404)
  expect((await fetch(`${base}/files/stream/not-a-token`)).status).toBe(404)
  expect((await fetch(`${base}/other`)).status).toBe(418)
})

it('opens a file in its own app, and never a program, a script or a link to one', async () => {
  await call('files.open', 'film.mp4')
  expect(native).toHaveBeenCalledTimes(1)
  expect(native.mock.calls[0]).toEqual(['open', expect.stringMatching(/repo\/film\.mp4$/)])
  writeFileSync(join(root, 'repo/run.sh'), 'echo')
  symlinkSync(join(root, 'repo/run.sh'), join(root, 'repo/readme.txt'))
  writeFileSync(join(root, 'repo/tool.dat'), '#!/bin/sh')
  chmodSync(join(root, 'repo/tool.dat'), 0o755)
  mkdirSync(join(root, 'repo/folder.txt'))
  const refused =
    process.platform === 'win32' ? ['run.sh', 'readme.txt'] : ['run.sh', 'readme.txt', 'tool.dat', 'folder.txt']
  for (const path of refused) await expect(call('files.open', path), path).rejects.toThrow('doesn’t open programs')
  await expect(call('files.open', '../secret.mp4')).rejects.toThrow()
  expect(native).toHaveBeenCalledTimes(1)
})
