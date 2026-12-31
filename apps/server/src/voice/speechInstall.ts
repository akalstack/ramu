import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, rename, rm, stat, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { downloadResumable } from '../providers/antigravityInstall'
import type { SpeechAsset, SpeechRelease } from './speechRelease'

const run = promisify(execFile)
/** Kept free beside the download, so turning voice notes on never fills the disk. */
const SPARE_BYTES = 1024 ** 3

export interface SpeechFiles {
  model: string
  engine: string
}

const folderOf = (dir: string, release: SpeechRelease) => join(dir, release.id)
const filesOf = (folder: string): SpeechFiles => ({
  model: join(folder, 'model.bin'),
  engine: join(folder, 'engine', 'package', 'index.node'),
})

const exists = async (file: string) => (await stat(file).catch(() => null))?.isFile() === true

/** The engine and model of exactly this release, or null when they are not both here. */
export async function installedSpeech(dir: string, release: SpeechRelease): Promise<SpeechFiles | null> {
  const files = filesOf(folderOf(dir, release))
  return (await exists(files.model)) && (await exists(files.engine)) ? files : null
}

async function matches(file: string, asset: SpeechAsset): Promise<boolean> {
  const hash = createHash(asset.algorithm)
  await pipeline(createReadStream(file), hash)
  return hash.digest(asset.encoding) === asset.digest
}

/**
 * Downloads the engine and its model, both checked against the digests this version of Ramu pins before anything uses
 * them. A download that was cut off goes on where it stopped; one that does not match is deleted.
 */
export async function installSpeech(
  dir: string,
  release: SpeechRelease,
  signal: AbortSignal,
  received: (bytes: number) => void,
  options: { attempts?: number; retryDelayMs?: number } = {},
): Promise<SpeechFiles> {
  const folder = folderOf(dir, release)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const { bavail, bsize } = await statfs(folder)
  if (bavail * bsize < release.bytes + SPARE_BYTES)
    throw new Error('There is not enough free space on this host for voice notes.')
  const files = filesOf(folder)
  const fetchChecked = async (asset: SpeechAsset, name: string, before: number) => {
    const part = join(folder, `${name}.part`)
    await downloadResumable(asset.url, part, signal, {
      ...options,
      maxBytes: release.bytes * 1.1,
      onReceived: (bytes) => received(before + bytes),
      again: 'Try again',
    })
    if (await matches(part, asset)) return part
    await rm(part, { force: true })
    throw new Error('What was downloaded is not what this version of Ramu expects, so it was deleted. Try again later.')
  }
  let before = 0
  if (!(await exists(files.engine))) {
    const archive = await fetchChecked(release.engine, 'engine', 0)
    before = (await stat(archive)).size
    const unpacked = join(folder, 'engine.new')
    await rm(unpacked, { recursive: true, force: true })
    await mkdir(unpacked)
    // Only the add-on: nothing else of the package is run or kept.
    await run('tar', ['-xzf', archive, '-C', unpacked, 'package/index.node'], { timeout: 60_000, windowsHide: true })
    await rm(join(folder, 'engine'), { recursive: true, force: true })
    await rename(unpacked, join(folder, 'engine'))
    await rm(archive, { force: true })
  }
  if (!(await exists(files.model))) await rename(await fetchChecked(release.model, 'model', before), files.model)
  return files
}
