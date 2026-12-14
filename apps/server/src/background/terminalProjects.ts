// Which project a terminal's folder belongs to, so `ramu -p` works from inside it with no --project.
import { realpathSync } from 'node:fs'
import { isAbsolute, relative, sep } from 'node:path'

const real = (path: string) => {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

const holds = (root: string, path: string) => {
  const inside = relative(root, path)
  return inside === '' || (!isAbsolute(inside) && inside !== '..' && !inside.startsWith(`..${sep}`))
}

/** The id of the project whose folder holds `directory`; the closest one when projects nest, null when none does. */
export function projectHolding(directory: string, projects: readonly { id: string; root: string | null }[]) {
  const path = real(directory)
  let best: { id: string; length: number } | null = null
  for (const project of projects) {
    if (!project.root) continue
    const root = real(project.root)
    if (holds(root, path) && (!best || root.length > best.length)) best = { id: project.id, length: root.length }
  }
  return best?.id ?? null
}
