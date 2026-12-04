import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach } from 'vitest'
import { launchCompatibility } from '../src/providers/launchCompatibility'

// A launch checks the provider's version before it starts. Tests use fake runners and must not spawn the real
// executables installed on a developer's machine, so the shared checker reads no version (Unverified, never blocked).
beforeEach(() => launchCompatibility.useProbe(async () => null))

// Threads with no project work in the Ramu folder; tests must never write to the person's real ~/Ramu.
const ramu = mkdtempSync(join(tmpdir(), 'ramu-folder-'))
process.env.RAMU_FOLDER = ramu
afterAll(() => rmSync(ramu, { recursive: true, force: true }))
