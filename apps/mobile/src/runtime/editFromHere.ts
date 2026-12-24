import type { UndoPreview } from '@ramu/shared/types'

type Invoke = (method: string, ...args: unknown[]) => Promise<unknown>

/** How long the question waits to say how many files can be put back; a slower host is asked while the person reads. */
const PREVIEW_WAIT_MS = 150

/**
 * Changing a sent message, as on the desktop: asks first (offering to revert the files the agent changed since, when any can
 * be), then reverts if chosen and rewinds the thread to before the message. The message goes back in the box as soon as
 * the person chose, and `rewind` rejects when the host refused.
 */
export async function editFromHere({
  invoke,
  sessionId,
  seq,
  confirm,
  stillWritable,
  rewind,
}: {
  invoke: Invoke
  sessionId: string
  seq: number
  /** Asks the person; `revertable` is how many changed files can be put back, or null while the host has not said. */
  confirm: (revertable: number | null) => Promise<'keep' | 'revert' | null>
  /** Checked again after the question, since access can change while it is open. */
  stillWritable: () => boolean
  /** Shows the thread taken back while `work` does it on the host. */
  rewind: (work: () => Promise<unknown>) => Promise<void>
}): Promise<'rewound' | 'cancelled'> {
  const preview = (invoke('reviews.chatUndoPreview', sessionId, seq) as Promise<UndoPreview>).then(
    ({ token, files }) => ({ token, ready: files.filter((file) => file.status === 'ready').map((f) => f.fileId) }),
  )
  let timer: ReturnType<typeof setTimeout> | undefined
  const known = await Promise.race([
    preview.then(
      ({ ready }) => ready.length,
      () => 0,
    ),
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), PREVIEW_WAIT_MS)
    }),
  ])
  clearTimeout(timer)
  const choice = await confirm(known)
  if (!choice || !stillWritable()) return 'cancelled'
  await rewind(async () => {
    if (choice === 'revert') {
      const { token, ready } = await preview
      if (ready.length) await invoke('reviews.chatUndoApply', token, ready)
    }
    await invoke('agent.rewind', sessionId, seq)
  })
  return 'rewound'
}
