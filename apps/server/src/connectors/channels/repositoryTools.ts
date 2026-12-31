import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { RepositoryChoice } from '@ramu/shared/chatRepositories'
import { REPOSITORY_TOOLS } from '../../agent/askerLimit'
import { git, GitError } from '../../workspace/git'
import { holdsSecret, secretName } from './outgoingFiles'

/** A repository someone who can ask may read, with its folder on this host. */
export interface ReadableRepository extends RepositoryChoice {
  root: string
}

const FILES_LISTED = 500
const MATCHES_SHOWN = 100
const MATCHED_FILES_READ = 200
const LINE_CHARS = 400
const LINES_READ = 2000
const READ_CHARS = 100_000
const FILE_BYTES = 1024 * 1024
const GIT_MS = 20_000
/** Folders that hold sign-ins and keys wherever they are. */
const SECRET_FOLDER = /^\.(ssh|gnupg|aws|azure|kube)$/i

const NOT_OPEN = 'There is no such repository here. Call repository_list for the ones this person may read.'
const NO_FILE = 'There is no such file in what is committed there, or it is not one you can read.'
const SECRET =
  'This file looks like it holds a password or key, so it is not read here. Tell the person you can’t open it.'

interface Blob {
  path: string
  oid: string
  size: number
}

/** Reads objects only: a repository that keeps some of them on its remote is not asked to fetch them. */
const readGit = (root: string, args: string[]) =>
  git(root, args, { timeoutMs: GIT_MS, env: { GIT_NO_LAZY_FETCH: '1' } })

const secretPath = (path: string) => {
  const parts = path.split('/')
  return secretName(parts.at(-1)!) || parts.some((part) => SECRET_FOLDER.test(part))
}

/** A path inside the repository as Git writes it. */
function folderOf(path = ''): string {
  if (path.split('/').includes('..')) throw new Error(NO_FILE)
  return path.replace(/^(\.?\/)+|\/+$/g, '').replace(/^\.$/, '')
}

async function commitOf(root: string): Promise<string> {
  try {
    return (await readGit(root, ['rev-parse', '--verify', 'HEAD^{commit}'])).trim()
  } catch {
    throw new Error('Nothing is committed in this repository, or it can’t be read right now.')
  }
}

/** The ordinary files of a commit. Links and submodules are left out, and so is what is named like a key. */
async function blobs(root: string, commit: string, path = ''): Promise<Blob[]> {
  const out = await readGit(root, [
    '--literal-pathspecs',
    'ls-tree',
    '-r',
    '-z',
    '--long',
    '--full-tree',
    commit,
    ...(path ? ['--', path] : []),
  ])
  return out.split('\0').flatMap((line) => {
    const [, mode, oid, size, name] = /^(\d+) blob ([0-9a-f]+) +(\d+)\t([\s\S]+)$/.exec(line) ?? []
    return mode && mode !== '120000' && !secretPath(name!) ? [{ path: name!, oid: oid!, size: Number(size) }] : []
  })
}

const contentOf = async (root: string, blob: Blob) =>
  Buffer.from(
    await git(root, ['cat-file', 'blob', blob.oid], {
      timeoutMs: GIT_MS,
      env: { GIT_NO_LAZY_FETCH: '1' },
      encoding: 'base64',
    }),
    'base64',
  )

export async function listRepositoryFiles(root: string, folder?: string, contains?: string): Promise<string> {
  const wanted = contains?.toLowerCase()
  const found = (await blobs(root, await commitOf(root), folderOf(folder))).filter(
    ({ path }) => !wanted || path.toLowerCase().includes(wanted),
  )
  if (!found.length) return 'No files there.'
  const more = found.length - FILES_LISTED
  return [
    ...found.slice(0, FILES_LISTED).map(({ path }) => path),
    ...(more > 0 ? [`… and ${more} more. Name a folder or part of a path to see fewer.`] : []),
  ].join('\n')
}

export async function readRepositoryFile(root: string, path: string, from = 1, lines = LINES_READ): Promise<string> {
  const wanted = folderOf(path)
  const blob = (await blobs(root, await commitOf(root), wanted)).find((entry) => entry.path === wanted)
  if (!wanted || !blob) throw new Error(NO_FILE)
  if (blob.size > FILE_BYTES) throw new Error('This file is too large to read here. Search in it instead.')
  const data = await contentOf(root, blob)
  if (data.subarray(0, 8000).includes(0)) throw new Error('This file is not text.')
  if (holdsSecret(wanted, data)) throw new Error(SECRET)
  const all = data.toString('utf8').split('\n')
  const shown = all.slice(from - 1, from - 1 + Math.min(lines, LINES_READ))
  const text = shown.join('\n').slice(0, READ_CHARS)
  const last = from - 1 + text.split('\n').length
  return last < all.length ? `${text}\n\n… The file has ${all.length} lines. Read on from line ${last + 1}.` : text
}

export async function searchRepository(root: string, text: string, folder?: string): Promise<string> {
  const commit = await commitOf(root)
  const within = folderOf(folder)
  const files = new Map((await blobs(root, commit, within)).map((blob) => [blob.path, blob]))
  let out: string
  try {
    out = await readGit(root, [
      '--literal-pathspecs',
      'grep',
      '--full-name',
      '--no-color',
      '--no-textconv',
      '-I',
      '-n',
      '-z',
      '-i',
      '-F',
      '-e',
      text,
      commit,
      ...(within ? ['--', within] : []),
    ])
  } catch (error) {
    // Git says so with 1 when nothing matched.
    if (error instanceof GitError && error.exitCode === 1) return 'Nothing found.'
    throw new Error('That search found too much or took too long. Search for something longer, or in one folder.', {
      cause: error,
    })
  }
  const open = new Map<string, boolean>()
  const found: string[] = []
  let more = false
  for (const line of out.split('\n')) {
    const [, path, number, words] = /^[0-9a-f]+:([^\0]+)\0(\d+)[\0:]([\s\S]*)$/.exec(line) ?? []
    const blob = path ? files.get(path) : undefined
    if (!blob || blob.size > FILE_BYTES) continue
    if (!open.has(blob.path)) {
      if (open.size >= MATCHED_FILES_READ) {
        more = true
        break
      }
      open.set(blob.path, !holdsSecret(blob.path, await contentOf(root, blob)))
    }
    if (!open.get(blob.path)) continue
    if (found.length >= MATCHES_SHOWN) {
      more = true
      break
    }
    found.push(`${blob.path}:${number}: ${words!.trim().slice(0, LINE_CHARS)}`)
  }
  if (!found.length) return 'Nothing found.'
  return [...found, ...(more ? ['… There is more. Search for something longer, or in one folder.'] : [])].join('\n')
}

/**
 * The tools of a **Can ask** thread for the repositories its writer may read. `open` is asked at every call, so one taken
 * back is closed at once. They read the last commit of what is checked out, never the folder: ignored files, changes
 * nobody committed and links out of it are not in there.
 */
export function repositoryServer(open: () => ReadableRepository[]): McpServer {
  const server = new McpServer({ name: 'repositories', version: '0.1.0' })
  const answer = async (work: () => Promise<string>) => {
    try {
      return { content: [{ type: 'text' as const, text: await work() }] }
    } catch (error) {
      const text = error instanceof GitError || !(error instanceof Error) ? 'That could not be read.' : error.message
      return { isError: true, content: [{ type: 'text' as const, text }] }
    }
  }
  const rootOf = (name: string) => {
    const all = open()
    const found = all.find((entry) => entry.id === name) ?? all.find((entry) => entry.name === name)
    if (!found) throw new Error(NOT_OPEN)
    return found.root
  }
  const repository = z.string().min(1).max(300).describe('The repository’s name, as repository_list gives it')
  const folder = z.string().max(1000).optional().describe('Only in this folder')
  const annotations = { readOnlyHint: true, openWorldHint: false }
  const [list, files, search, read] = REPOSITORY_TOOLS
  server.registerTool(list, { description: 'The repositories you can read for this person.', annotations }, () =>
    answer(async () =>
      Promise.resolve(
        open()
          .map(({ name }) => name)
          .join('\n') || 'None.',
      ),
    ),
  )
  server.registerTool(
    files,
    {
      description: 'The files committed in a repository, by path.',
      inputSchema: {
        repository,
        folder,
        contains: z.string().max(200).optional().describe('Only paths with this in them'),
      },
      annotations,
    },
    (input) => answer(() => listRepositoryFiles(rootOf(input.repository), input.folder, input.contains)),
  )
  server.registerTool(
    search,
    {
      description: 'Finds plain text in a repository’s committed files, whatever its case, with the file and line.',
      inputSchema: {
        repository,
        text: z
          .string()
          .min(2)
          .max(300)
          .regex(/^[^\r\n\0]+$/),
        folder,
      },
      annotations,
    },
    (input) => answer(() => searchRepository(rootOf(input.repository), input.text, input.folder)),
  )
  server.registerTool(
    read,
    {
      description: 'Reads a text file as it is committed in a repository.',
      inputSchema: {
        repository,
        path: z.string().min(1).max(1000),
        from: z.number().int().min(1).optional().describe('The first line to read'),
        lines: z.number().int().min(1).max(LINES_READ).optional(),
      },
      annotations,
    },
    (input) => answer(() => readRepositoryFile(rootOf(input.repository), input.path, input.from, input.lines)),
  )
  return server
}
