import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ArtifactFolders } from '../../src/interactive/folders'

/** Artifact folders in a temporary directory, so tests never write to a real profile's. */
export const testFolders = () => new ArtifactFolders(mkdtempSync(join(tmpdir(), 'ramu-artifacts-')))
