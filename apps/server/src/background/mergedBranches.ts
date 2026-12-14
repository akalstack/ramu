import { git } from '../workspace/git'

const DEFAULTS = ['refs/remotes/origin/main', 'refs/remotes/origin/master', 'refs/heads/main', 'refs/heads/master']

/**
 * Deletes a repository's local branches under Ramu's prefix whose commits the default branch already holds. A branch
 * checked out anywhere or named in `keep` stays, as does every branch without the prefix (those are the person's) and
 * every remote branch. Returns the names deleted.
 */
export async function deleteMergedBranches(root: string, prefix: string, keep: ReadonlySet<string>): Promise<string[]> {
  if (!prefix) return []
  const exists = (ref: string) =>
    git(root, ['rev-parse', '--verify', '--quiet', ref]).then(
      () => true,
      () => false,
    )
  const head = (await git(root, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']).catch(() => '')).trim()
  let target = ''
  for (const ref of [head, ...DEFAULTS])
    if (ref && (await exists(ref))) {
      target = ref
      break
    }
  if (!target) return []
  const listing = await git(root, [
    'for-each-ref',
    `--merged=${target}`,
    '--format=%(refname:lstrip=2)%09%(worktreepath)',
    'refs/heads',
  ])
  const deleted: string[] = []
  for (const line of listing.split('\n')) {
    const [name = '', checkedOut] = line.split('\t')
    if (!name.startsWith(prefix) || checkedOut || keep.has(name)) continue
    // `-D` because `-d` compares with what is checked out, not with the default branch verified above.
    await git(root, ['branch', '-D', '--', name])
    deleted.push(name)
  }
  return deleted
}
