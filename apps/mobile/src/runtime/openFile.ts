import { useSay } from '../i18n'
import { ActionSheetIOS, Alert, Linking, Platform } from 'react-native'
import { useRouter } from 'expo-router'
import { HOST_FILES_REPO, localFileLink } from '@ramu/shared/workspace/fileLinks'
import { FileLinkChecks, type FileLinkMatch } from '@ramu/shared/workspace/fileLinkChecks'
import { isTerminalUrl, terminalPathTargets, type TerminalLinkKind } from '@ramu/shared/workspace/terminalLinks'
import { useLatestStore, type Store } from './store'
import { showProgress } from './toast'
import type { Chat } from './types'

export type FileMode = 'file' | 'changes' | 'staged' | 'all'

/**
 * Resolves a path as written in text (`src/a.ts`, `repo/src/a.ts:12`, `docs/`, `file:///…`) against a thread's or
 * project's folders, as the desktop does: a file goes to `openFile`, a folder is revealed in the Explorer. Returns
 * whether it opened something. `quiet` skips the alert for a path that is not there, for text that only looks like one,
 * such as a word tapped in a terminal.
 */
const checks = new Map<string, FileLinkChecks>()
const KEPT_CHECKS = 30

/** Which paths a thread's replies name open anything, kept for the threads read last. */
export function fileLinkChecksFor(store: () => Store, computerId: string, taskId: string): FileLinkChecks {
  const key = `${computerId}\0${taskId}`
  let found = checks.get(key)
  if (!found) {
    found = new FileLinkChecks((hrefs) =>
      store().invoke(computerId, 'files.resolveLinks', taskId, hrefs, { folders: true }),
    )
  }
  checks.delete(key)
  checks.set(key, found)
  if (checks.size > KEPT_CHECKS) checks.delete(checks.keys().next().value!)
  return found
}

/** The place a path names that the person picks, when it names several: one row per place, under its repository. */
function chooseMatch(matches: FileLinkMatch[], say: ReturnType<typeof useSay>): Promise<FileLinkMatch | null> {
  const rows = matches.map((match) => `${match.path} · ${match.repoName ?? say('Outside this thread’s folders')}`)
  return new Promise((pick) => {
    if (Platform.OS === 'ios')
      ActionSheetIOS.showActionSheetWithOptions(
        { title: say('Choose a file to open'), options: [...rows, say('Cancel')], cancelButtonIndex: rows.length },
        (index) => pick(matches[index] ?? null),
      )
    else
      Alert.alert(
        say('Choose a file to open'),
        undefined,
        [
          ...rows.map((text, index) => ({ text, onPress: () => pick(matches[index]!) })),
          { text: say('Cancel'), style: 'cancel' as const, onPress: () => pick(null) },
        ],
        { cancelable: true, onDismiss: () => pick(null) },
      )
  })
}

/**
 * Resolves a path as written in text (`src/a.ts`, `repo/src/a.ts:12`, `docs/`, `file:///…`) against a thread's or
 * project's folders, as the desktop does: a file goes to `openFile`, a folder is revealed in the Explorer, and a path
 * that names several places asks which. Returns whether it opened something. `quiet` skips the alert for a path that
 * is not there, for text that only looks like one, such as a word tapped in a terminal.
 */
export function useOpenLink(
  computerId: string | undefined,
  contextId: string | undefined,
  openFile: (repoId: string, path: string, line?: number) => void,
) {
  // Read when a link is tapped: every message has this, and following the store would draw each one on any change.
  const latestStore = useLatestStore()
  const say = useSay()
  const router = useRouter()
  return async (href: string, { quiet = false }: { quiet?: boolean } = {}): Promise<boolean> => {
    const local = localFileLink(href)
    if (!local || !computerId || !contextId) return false
    const store = latestStore()
    try {
      const find = async () => {
        // Composer mentions carry the repository's name; resolve that prefix to its checkout first.
        const bindings = await store.invoke(computerId, 'tasks.bindings', contextId)
        const binding = bindings.find((entry) => local.path.startsWith(`${entry.repoName}/`))
        const target = binding
          ? `${binding.cwd}/${local.path.slice(binding.repoName.length + 1)}${local.line ? `:${local.line}:${local.column ?? 1}` : ''}`
          : href
        // Asked again on a tap: the file may have gone since the reply was drawn. A host without the batch check still
        // answers the single one.
        return store.invoke(computerId, 'files.resolveLinks', contextId, [target], { folders: true }).then(
          (found) => found[0] ?? [],
          async () => {
            const file = await store.invoke(computerId, 'files.resolveLink', contextId, target, { folders: true })
            return file ? [file] : []
          },
        )
      }
      const matches = await (quiet ? find() : showProgress(say('Opening…'), find()))
      if (!matches.length) {
        if (!quiet)
          Alert.alert(
            say('Couldn’t open {0}', { '0': local.path }),
            say('It isn’t in this thread’s folders. It may have been moved or deleted.'),
          )
        return false
      }
      const file = matches.length === 1 ? matches[0]! : quiet ? null : await chooseMatch(matches, say)
      if (!file) return false
      // A folder outside the thread's folders, such as a repository an agent just cloned, is browsed where host files are.
      if (file.kind === 'folder' && file.repoId === HOST_FILES_REPO)
        router.push({ pathname: '/host-files', params: { computer: computerId, ctx: contextId, path: file.path } })
      else if (file.kind === 'folder')
        router.push({
          pathname: '/explorer',
          params: {
            computer: computerId,
            ctx: contextId,
            repoId: file.repoId,
            path: file.path,
            revealId: String(Date.now()),
          },
        })
      else openFile(file.repoId, file.path, file.line)
      return true
    } catch (error) {
      if (!quiet)
        Alert.alert(
          say('Couldn’t open {0}', { '0': local.path }),
          error instanceof Error ? error.message : String(error),
        )
      return false
    }
  }
}

/**
 * Opens files the way the desktop does: from a reference in the chat (an `@file`, a markdown link, a tool's path),
 * from a changed-file row (its unstaged or staged diff) or from the explorer. All of them land on one file screen.
 */
export function useOpenFile(chat: Pick<Chat, 'id' | 'computerId' | 'taskId'> | undefined) {
  const router = useRouter()
  const open = (repoId: string, path: string, options: { line?: number; mode?: FileMode } = {}) => {
    if (!chat) return
    router.push({
      pathname: '/chat/[id]/file',
      params: {
        id: chat.id,
        repoId,
        path,
        ...(options.line ? { line: String(options.line) } : {}),
        ...(options.mode ? { mode: options.mode } : {}),
      },
    })
  }
  const openLink = useOpenLink(chat?.computerId, chat?.taskId, (repoId, path, line) => open(repoId, path, { line }))
  return { open, openLink }
}

/**
 * Opens what was tapped in a terminal: a web address in the phone's browser, a path on the file screen. A path is tried
 * from the shell's folder first, then among the thread's folders; text that only looks like a path opens nothing.
 */
export function useOpenTerminalLink(computerId: string | undefined, contextId: string | undefined) {
  const router = useRouter()
  const openLink = useOpenLink(computerId, contextId, (repoId, path, line) =>
    router.push({
      pathname: '/file',
      params: { computer: computerId!, ctx: contextId!, repoId, path, ...(line ? { line: String(line) } : {}) },
    }),
  )
  return async (kind: TerminalLinkKind, text: string, cwd: string | undefined) => {
    if (kind === 'url') {
      if (isTerminalUrl(text)) await Linking.openURL(text).catch(() => {})
      return
    }
    for (const target of terminalPathTargets(text, cwd)) if (await openLink(target, { quiet: true })) return
  }
}
