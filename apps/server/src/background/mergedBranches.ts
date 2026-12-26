import { git } from '../workspace/git'

const DEFAULTS = ['refs/remotes/origin/main', 'refs/remotes/origin/master', 'refs/heads/main', 'refs/heads/master']

/**
 * Whether a branch is still the one made on `start`, not one the person made later under the same name: a new branch's
 * log opens with its own creation. Git drops old entries, so a log that no longer has one only shows it is old.
 */
async function sameBranch(root: string, name: string, start: string): Promise<boolean> {
  const log = await git(root, ['reflog', 'show', '--format=%H%x09%gs', `refs/heads/${name}`, '--']).catch(() => '')
  const first = log.trim().split('\n').at(-1)
  if (!first) return false
  const [oid, entry = ''] = first.split('\t')
  return oid === start || !entry.startsWith('branch: Created')
}

/**
 * Deletes the local branches Ramu made in a repository (`made`: each with the commit it was made on) whose commits the
 * default branch already holds. A branch checked out anywhere or named in `keep` stays, as does every branch Ramu did
 * not make, whatever its name, and every remote branch. Returns the names deleted.
 */
export async function deleteMergedBranches(
  root: string,
  made: ReadonlyMap<string, string>,
  keep: ReadonlySet<string>,
): Promise<string[]> {
  if (!made.size) return []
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
    const start = made.get(name)
    if (!start || checkedOut || keep.has(name) || !(await sameBranch(root, name, start))) continue
    // `-D` because `-d` compares with what is checked out, not with the default branch verified above.
    await git(root, ['branch', '-D', '--', name])
    deleted.push(name)
  }
  return deleted
}
