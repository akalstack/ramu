import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeHostSockets, runtimeInvoke } from '@ramu/client-runtime'
import { MEDIA_CHUNK_BYTES } from '@ramu/shared/mediaFile'
import { systemErrorKind } from '@ramu/shared/systemErrors'
import type { DiffContents, FileContent, MediaChunk, SaveResult } from '@ramu/shared/types'
import { registerFileHandlers } from '../src/ipc/handlers/files'
import type { HandlerContext } from '../src/ipc/types'
import { serveSockets } from '../src/remote/socket'
import { serveFileStream } from '../src/workspace/fileStreams'
import { workingDiff } from '../src/workspace/git'

/** Files of each size, opened as the apps open them: through a real socket, whose messages have a limit of their own. */
const MB = 1024 * 1024
const SIZES = [5, 13, 20, 30, 60]
const labels = { triangles: '', size: '', animation: '', still: '', failed: '' }
let root: string
let repo: string
let base: string
const server = createServer((req, res) => {
  if (!serveFileStream(req, res)) res.writeHead(418).end()
})
let sockets: ReturnType<typeof serveSockets>

const call = <T>(method: string, ...args: unknown[]) =>
  runtimeInvoke({ kind: 'http', url: base, token: 't' }, method, args) as Promise<T>
/** `fits`: the answer came whole; otherwise the kind of problem the file's page shows. */
const outcome = (answer: Promise<number>, size: number) =>
  answer.then(
    (got) => (got === size * MB ? 'fits' : `${got} bytes`),
    (error: unknown) => systemErrorKind(error),
  )
const bytesIn = (dataUrl: string) => Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64').length

beforeAll(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-big-files-')))
  repo = join(root, 'repo')
  mkdirSync(repo)
  execFileSync('git', ['init', '-q'], { cwd: repo })
  for (const size of SIZES) {
    // Grown without being written, so they take no room on disk.
    for (const type of ['png', 'pdf', 'glb', 'mp4']) {
      writeFileSync(join(repo, `${size}.${type}`), '')
      truncateSync(join(repo, `${size}.${type}`), size * MB)
    }
    writeFileSync(join(repo, `${size}.txt`), 'a "b"\r\n\n'.repeat((size * MB) / 8))
  }
  const handlers = registerFileHandlers({
    workspace: { projectIdOf: () => 'p', managedFolders: () => [] },
    host: { userData: join(root, 'data'), native: async () => null },
    cwdOf: () => repo,
    lock: { run: (_key: string, work: () => unknown) => work() },
    reviews: { personWrote: () => {} },
  } as unknown as HandlerContext) as unknown as Record<string, { run(...args: unknown[]): unknown }>
  sockets = serveSockets(server, {
    accept: async () => ({ id: 'd', name: 'Phone', role: 'owner' }) as never,
    invoke: async (_device, { method, args }) => {
      try {
        const value =
          method === 'git.diff'
            ? await workingDiff(repo, args[2] as string, join(repo, args[2] as string), 'all', true)
            : await handlers[method]!.run(...args)
        return { ok: true, value }
      } catch (error) {
        return { ok: false, status: 400, error: (error as Error).message }
      }
    },
    epoch: 'e',
    attach: () => {},
    detach: () => {},
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => {
  closeHostSockets()
  sockets.close()
  server.closeAllConnections()
  server.close()
  rmSync(root, { recursive: true, force: true })
})

describe.each(SIZES)('a file of %i MB', (size) => {
  it('comes in parts whole, for pictures, documents and downloads', async () => {
    for (const type of ['png', 'pdf', 'mp4']) {
      let got = 0
      for (let offset = 0; offset < size * MB; offset += MEDIA_CHUNK_BYTES) {
        const part = await call<MediaChunk>('files.chunk', 't', 'r', `${size}.${type}`, offset)
        expect(part.size).toBe(size * MB)
        got += Buffer.from(part.data, 'base64').length
      }
      expect(got).toBe(size * MB)
    }
  })

  it('plays as video from its own address, whatever its size', async () => {
    const { path } = await call<{ path: string }>('files.stream', 't', 'r', `${size}.mp4`)
    const end = await fetch(`${base}${path}`, { headers: { Range: `bytes=${size * MB - 10}-` } })
    expect([end.status, (await end.arrayBuffer()).byteLength]).toEqual([206, 10])
  })

  it('opens as a 3D model', async () => {
    const html = await call<string>('files.modelViewer', 't', 'r', `${size}.glb`, labels)
    expect(html.length).toBeGreaterThan((size * MB * 4) / 3)
    expect(html.endsWith('</script>')).toBe(true)
  })

  it('opens whole up to the limit its page names, and past it says it is too large', async () => {
    const whole = size <= 25 ? 'fits' : 'tooLarge'
    const image = call<string>('files.image', 't', 'r', `${size}.png`).then(bytesIn)
    const media = call<{ url: string }>('files.media', 't', 'r', `${size}.png`).then(({ url }) => bytesIn(url))
    expect(await Promise.all([outcome(image, size), outcome(media, size)])).toEqual([whole, whole])
  })

  it('opens and saves as text up to 20 MB, and past it says it is too large', async () => {
    const path = `${size}.txt`
    const read = call<FileContent>('files.read', 't', 'r', path)
    expect(
      await outcome(
        read.then(({ content }) => content.length),
        size,
      ),
    ).toBe(size <= 20 ? 'fits' : 'tooLarge')
    if (size > 20) return
    const { content, hash } = await read
    const edited = `b${content.slice(1)}`
    expect(await call<SaveResult>('files.write', 't', 'r', path, edited, hash)).toMatchObject({ ok: true })
    expect((await call<FileContent>('files.read', 't', 'r', path)).content === edited).toBe(true)
  })

  it('shows its changes, or how large it is', async () => {
    const text = await call<DiffContents>('git.diff', 't', 'r', `${size}.txt`)
    if (size <= 20) expect(text.modified.length).toBe(size * MB)
    else expect(text.binary?.modified?.size).toBe(size * MB)
    const picture = await call<DiffContents>('git.diff', 't', 'r', `${size}.png`)
    expect(picture.binary?.modified?.size).toBe(size * MB)
    expect(!!picture.binary?.modified?.url).toBe(size <= 10)
  })
})
