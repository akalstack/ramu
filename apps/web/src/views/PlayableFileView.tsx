import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { RepositoryBinding, ViewDescriptor } from '@ramu/shared/types'
import { formatSize } from '@ramu/shared/formatSize'
import { folderFileUrl, mediaTypeOfName } from '@ramu/shared/mediaFile'
import { isUnknownMethodError } from '@ramu/shared/chat/bulkModelChange'
import { queryInvokerFor } from '../git/hostQuery'
import { t } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'
import { FileBarActions, fileActions } from './fileActions'
import { FileProblem } from './FileProblem'

/**
 * A video or audio file, streamed from the host it is on as it plays, so its size does not matter and seeking reads
 * only from there. Leaving the tab stops the stream.
 */
export function PlayableFileView({
  taskId,
  view,
  binding,
}: {
  taskId: string
  view: Extract<ViewDescriptor, { kind: 'file' }>
  binding: RepositoryBinding
}) {
  const host = useHost()
  const { on } = useHostRuntime()
  const { repoId, cwd } = binding
  const { path } = view
  const [revision, setRevision] = useState(0)
  const [failed, setFailed] = useState<{ reason: unknown } | null>(null)
  const name = path.split('/').at(-1) ?? path
  const mimeType = mediaTypeOfName(path) ?? ''
  useEffect(
    () =>
      on('fs:changed', (change) => {
        if (change.cwd !== cwd || change.path !== path) return
        setFailed(null)
        setRevision((value) => value + 1)
      }),
    [on, cwd, path],
  )
  const { data, error } = useQuery({
    queryKey: ['playable-file', host.id, taskId, repoId, cwd, path, revision],
    queryFn: async () => {
      const call = queryInvokerFor(host.id)
      try {
        const { size } = await call('files.info', taskId, repoId, path)
        return { size, url: folderFileUrl({ hostId: host.id, taskId, repoId, path }, revision) }
      } catch (reason) {
        // A host from before streaming sends a small file whole.
        if (!isUnknownMethodError(reason)) throw reason
        return call('files.media', taskId, repoId, path)
      }
    },
    retry: false,
    gcTime: 0,
    // The last one stays up while a changed file is asked about again.
    placeholderData: (last) => last,
  })
  const retry = () => {
    setFailed(null)
    setRevision((value) => value + 1)
  }
  /** The player says only that it stopped: the host knows whether the file is gone or out of reach. */
  const stopped = (reason: MediaError | null) =>
    queryInvokerFor(host.id)('files.info', taskId, repoId, path).then(
      () =>
        setFailed({
          reason:
            reason?.code === MediaError.MEDIA_ERR_NETWORK
              ? new Error('The file changed while it was being read. Try again.')
              : // Said the way a host says it: the file is there, and this window has no player for what is in it.
                new Error('This is a binary file and cannot be shown as text.'),
        }),
      (gone: unknown) => setFailed({ reason: gone }),
    )
  const problem = error ?? failed?.reason
  if (problem)
    return (
      <FileProblem error={problem} taskId={taskId} viewId={view.id} binding={binding} path={path} onRetry={retry} />
    )
  if (!data) return null
  return (
    <div className="media-view flex flex-col h-full min-h-0 min-w-0">
      <div className="flex items-center gap-2 p-[6px_12px] text-caption text-muted-foreground [border-bottom:1px_solid_var(--line)]">
        <span className="truncate">{name}</span>
        <span className="min-w-0 shrink-[99] truncate tabular-nums">{`${mimeType} · ${formatSize(data.size)}`}</span>
        <span className="ml-auto flex flex-none items-center gap-1">
          <FileBarActions actions={fileActions(host, taskId, repoId, path)} />
        </span>
      </div>
      <div className="flex-1 min-h-0 overflow-auto grid place-items-center p-3 bg-surface">
        <Player key={data.url} url={data.url} name={name} video={mimeType.startsWith('video/')} onError={stopped} />
      </div>
    </div>
  )
}

function Player({
  url,
  name,
  video,
  onError,
}: {
  url: string
  name: string
  video: boolean
  onError: (reason: MediaError | null) => unknown
}) {
  const player = useRef<HTMLVideoElement & HTMLAudioElement>(null)
  // An element taken off the page goes on reading until it is collected; one with no address stops at once.
  useEffect(() => {
    const element = player.current
    if (!element) return
    element.src = url
    return () => {
      element.removeAttribute('src')
      element.load()
    }
  }, [url])
  const props = {
    ref: player,
    controls: true,
    preload: 'metadata',
    'aria-label': name,
    onError: () => void onError(player.current?.error ?? null),
  }
  return video ? (
    <video {...props} className="max-w-full max-h-full" />
  ) : (
    <audio {...props} className="w-full max-w-xl" />
  )
}
