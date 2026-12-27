import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { readMediaChunk } from '../src/mediaChunk'

const folder = mkdtempSync(join(tmpdir(), 'ramu-chunk-'))
afterEach(() => rmSync(folder, { recursive: true, force: true }))

it('says with each part how large the file is and when it last changed, also past its end', async () => {
  const path = join(folder, 'clip.mp4')
  writeFileSync(path, 'abcdef')
  utimesSync(path, 1_700_000_000, 1_700_000_000)
  const facts = { size: 6, modifiedAt: 1_700_000_000_000 }
  expect(await readMediaChunk(path, 2)).toEqual({ data: Buffer.from('cdef').toString('base64'), ...facts })
  // What a phone asks to learn whether its copy is still good.
  expect(await readMediaChunk(path, 6)).toEqual({ data: '', ...facts })
})
