/** Folder names that say nothing about which project they are. */
const GENERIC_HANDLES = new Set([
  'backend',
  'frontend',
  'web',
  'api',
  'app',
  'apps',
  'infra',
  'server',
  'client',
  'docs',
  'src',
])

/** Other names a brief may use for a project: its folder and its repositories, and the repository its remote names. */
export function projectHandles(
  project: { root: string | null; repository?: string },
  repositories: readonly { name: string }[] = [],
): string[] {
  const folder = project.root?.split(/[\\/]/).filter(Boolean).pop()
  const remote = project.repository?.split('/').filter(Boolean).pop()
  return [folder, remote, ...repositories.map((repo) => repo.name)].filter(
    (handle): handle is string => !!handle && handle.length >= 3 && !GENERIC_HANDLES.has(handle.toLowerCase()),
  )
}
