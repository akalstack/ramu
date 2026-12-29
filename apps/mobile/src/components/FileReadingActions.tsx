import type { DirEntry } from '@ramu/shared/types'
import { Copy, FileText, Share2 } from '../icons'
import { fill, useT } from '../i18n'
import { copyText } from '../runtime/feedback'
import { explorerActions } from '../runtime/explorerActions'
import { shareDownloadedFile } from '../runtime/explorerShare'
import { useStore } from '../runtime/store'
import { SheetGroup, SheetOption } from './SheetOptions'

/**
 * What can be done with a file or folder without changing it, for every list of a host's files: a repository's and the
 * one outside it. A failure goes to `onError` and leaves the sheet open.
 */
export function FileReadingActions({
  computerId,
  contextId,
  repoId,
  entry,
  path,
  busy,
  setBusy,
  onError,
  onDone,
}: {
  computerId: string
  contextId: string
  repoId: string
  entry: DirEntry
  /** The path as it is copied. */
  path: string
  busy: boolean
  setBusy: (busy: boolean) => void
  onError: (message: string) => void
  onDone: () => void
}) {
  const store = useStore()
  const t = useT()
  const available = explorerActions({ online: store.isOnline(computerId), viewOnly: true, kind: entry.kind })
  /** Reads a file's text from the host (bounded there) and hands it to the device's clipboard or share sheet. */
  const withContents = async (consume: (text: string) => Promise<unknown> | void) => {
    if (busy) return
    setBusy(true)
    onError('')
    try {
      const file = await store.invoke(computerId, 'files.read', contextId, repoId, entry.path)
      await consume(file.content)
      onDone()
    } catch (cause) {
      onError(`${t.explorerUnreadable} ${String(cause instanceof Error ? cause.message : cause)}`)
    }
    setBusy(false)
  }
  return (
    <SheetGroup>
      <SheetOption
        icon={Copy}
        title={t.explorerCopyPath}
        help={fill(t.explorerCopyPathNote, store.computers.find((pc) => pc.id === computerId)?.name ?? '')}
        onPress={() => {
          void copyText(path)
          onDone()
        }}
      />
      {available.includes('copy-contents') && (
        <SheetOption
          icon={FileText}
          title={t.explorerCopyContents}
          disabled={busy}
          onPress={() => void withContents((text) => copyText(text))}
        />
      )}
      {available.includes('share') && (
        <SheetOption
          icon={Share2}
          title={t.explorerShare}
          disabled={busy}
          onPress={() =>
            void withContents(async (text) => {
              if (!(await shareDownloadedFile(entry.name, text))) throw new Error(t.explorerShareUnavailable)
            })
          }
        />
      )}
    </SheetGroup>
  )
}
