import { accessSync, constants, mkdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * Package managers only hardlink or clone their store's files within one volume (pnpm, npm's cache, Cargo, APFS
 * clones), so a worktree on another volume than its project copies every dependency: a few GB per thread. Worktrees of
 * a project on another volume therefore go to `.ramu/worktrees` at that volume's root, beside pnpm's own `.pnpm-store`,
 * when Ramu may write there; otherwise to the default folder.
 */
export class WorktreeRoots {
  /** The folder chosen for each volume, by device number, once its root was tried. */
  private readonly byDevice = new Map<number, string>()

  constructor(
    private readonly defaultRoot: string,
    /** Off when the person set the folder themselves, so every worktree goes there. */
    private readonly byVolume: boolean,
    private readonly deviceOf: (path: string) => number | null = statDevice,
  ) {}

  /** Where a new worktree of the project at `projectRoot` goes. */
  rootFor(projectRoot: string): string {
    if (!this.byVolume) return this.defaultRoot
    const device = this.deviceOf(projectRoot)
    const home = this.deviceOf(this.defaultRoot)
    if (device === null || home === null || device === home) return this.defaultRoot
    const known = this.byDevice.get(device)
    if (known) return known
    const root = join(this.mountPoint(projectRoot, device), '.ramu', 'worktrees')
    try {
      mkdirSync(root, { recursive: true })
      accessSync(root, constants.W_OK)
      // A volume that is mounted read-only or where the folder resolves elsewhere is no better than the default.
      if (this.deviceOf(root) !== device) throw new Error('not on the volume')
    } catch {
      this.byDevice.set(device, this.defaultRoot)
      return this.defaultRoot
    }
    this.byDevice.set(device, root)
    return root
  }

  /** Every folder Ramu manages worktrees in: the default first, then those on the given projects' volumes. */
  all(projectRoots: readonly string[]): string[] {
    return [...new Set([this.defaultRoot, ...projectRoots.map((root) => this.rootFor(root))])]
  }

  /** The highest folder above `path` still on `device`: the volume's mount point. */
  private mountPoint(path: string, device: number): string {
    let current = path
    for (;;) {
      const parent = dirname(current)
      if (parent === current || this.deviceOf(parent) !== device) return current
      current = parent
    }
  }
}

export function statDevice(path: string): number | null {
  try {
    return statSync(path).dev
  } catch {
    return null
  }
}
