import { readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** Bounds the read, so a damaged or hostile config cannot make a status request slow. */
const MAX_CONFIG_BYTES = 256 * 1024

const readText = (path: string) => {
  try {
    return statSync(path).size > MAX_CONFIG_BYTES ? null : readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

/**
 * The folder holding a checkout's shared `config`. A linked worktree or submodule has a `.git` file naming its own Git
 * folder, and a worktree's Git folder points at the main repository's through `commondir`, where the remotes live.
 */
function commonGitDir(root: string): string | null {
  const dotGit = join(root, '.git')
  let gitDir = dotGit
  try {
    if (!statSync(dotGit).isDirectory()) {
      const pointer = /^gitdir:\s*(.+?)\s*$/m.exec(readText(dotGit) ?? '')?.[1]
      if (!pointer) return null
      gitDir = resolve(root, pointer)
    }
  } catch {
    return null
  }
  const common = readText(join(gitDir, 'commondir'))?.trim()
  return common ? resolve(gitDir, common) : gitDir
}

/** A value after `=`: quotes group, backslash escapes, and `#` or `;` outside quotes start a comment. */
function parseValue(raw: string): string {
  let value = '',
    quoted = false,
    pendingSpace = ''
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i]!
    if (char === '\\') {
      const next = raw[++i]
      value += pendingSpace + (next === 'n' ? '\n' : next === 't' ? '\t' : (next ?? ''))
      pendingSpace = ''
    } else if (char === '"') {
      value += pendingSpace
      pendingSpace = ''
      quoted = !quoted
    } else if (!quoted && (char === '#' || char === ';')) break
    else if (!quoted && (char === ' ' || char === '\t')) pendingSpace += value ? char : ''
    else {
      value += pendingSpace + char
      pendingSpace = ''
    }
  }
  return value
}

/**
 * Every `remote.<name>.url` in a repository's own config, in file order, read straight from the file so no Git process
 * runs. Remotes set only in an included or global config file are not seen; Ramu's projects keep theirs in the
 * repository. Empty when the folder is not a repository or the config cannot be read.
 */
export function repositoryRemoteUrls(root: string): string[] {
  const gitDir = commonGitDir(root)
  const text = gitDir ? readText(join(gitDir, 'config')) : null
  if (!text) return []
  const urls: string[] = []
  let inRemote = false
  // A trailing backslash continues the value on the next line.
  for (const line of text.replace(/\\\r?\n/g, '').split(/\r?\n/)) {
    const section = /^\s*\[\s*([^\]\s"]+)(?:\s+"(?:[^"\\]|\\.)*")?\s*\]/.exec(line)
    if (section) {
      const name = section[1]!.toLowerCase()
      // `[remote "origin"]`, or the older `[remote.origin]` form.
      inRemote = name === 'remote' ? section[0].includes('"') : name.startsWith('remote.')
      continue
    }
    if (!inRemote) continue
    const entry = /^\s*([A-Za-z][\w-]*)\s*=(.*)$/.exec(line)
    if (!entry || entry[1]!.toLowerCase() !== 'url') continue
    const url = parseValue(entry[2]!)
    if (url) urls.push(url)
  }
  return urls
}
