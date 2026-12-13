import { useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { foldedInPreview, previewFiles, previewSummary, type LandingPreview } from '@ramu/shared/landingPreview'
import { useLoadState } from '../runtime/useLoadState'
import { useStore } from '../runtime/store'
import { useSay } from '../i18n'
import { font, space } from '../theme'
import { ListSkeleton } from './Skeleton'
import { PullRequestFilesList } from './PullRequestFilesList'
import { Sheet, T } from './ui'

/**
 * Preview landing on the phone: what would land on main now, the work merged onto current main, with conflicts named.
 * The host computes it without changing anything.
 */
export function LandingPreviewSheet({
  hostId,
  target,
  open,
  onClose,
}: {
  hostId: string
  target: { threadId: string } | { repoId: string }
  open: boolean
  onClose: () => void
}) {
  const say = useSay()
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const [previews, setPreviews] = useState<LandingPreview[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const key = JSON.stringify(target)
  useEffect(() => {
    if (!open) return
    let current = true
    setLoading(true)
    setError(null)
    runtime.current
      .invoke(hostId, 'ship.previewLanding', JSON.parse(key) as typeof target)
      .then(
        (value) => current && setPreviews(value),
        (reason: unknown) => current && setError(reason instanceof Error ? reason.message : String(reason)),
      )
      .finally(() => current && setLoading(false))
    return () => {
      current = false
    }
  }, [open, hostId, key])
  const load = useLoadState({ hasData: !!previews, loading, error: !!error })
  return (
    <Sheet open={open} onClose={onClose} title={say('Preview landing')}>
      <View style={{ padding: space.m, gap: space.s }}>
        <T size={font.caption} tone="text2">
          {say('What would land on main now: this work merged onto current main. Nothing changes until it lands.')}
        </T>
        {load.state === 'first-load' && load.skeleton ? <ListSkeleton rows={4} /> : null}
        {load.state === 'error' ? <T tone="bad">{error}</T> : null}
        {previews && !previews.length ? <T tone="text2">{say('Nothing would land.')}</T> : null}
        {previews?.map((preview) => (
          <RepoPreview key={preview.repoId} preview={preview} several={previews.length > 1} />
        ))}
      </View>
    </Sheet>
  )
}

function RepoPreview({ preview, several }: { preview: LandingPreview; several: boolean }) {
  const say = useSay()
  const summary = previewSummary(preview)
  const files = useMemo(() => previewFiles(preview), [preview])
  return (
    <View style={{ gap: space.xs }}>
      <T size={font.control} weight="600">
        {`${several ? `${preview.repo} · ` : ''}${say(summary.files === 1 ? '{0} file' : '{0} files', { 0: summary.files })} · +${summary.added} −${summary.removed}`}
      </T>
      <T size={font.caption} tone={summary.conflicts ? 'bad' : 'text3'}>
        {say('against {0} at {1}', { 0: preview.defaultBranch, 1: preview.base.slice(0, 7) })}
        {summary.conflicts
          ? ` · ${say(summary.conflicts === 1 ? '1 conflict' : '{0} conflicts', { 0: summary.conflicts })}`
          : ''}
      </T>
      {preview.threads.map((thread) => (
        <View key={thread.taskId} style={{ gap: 2 }}>
          <T size={font.caption} tone={thread.conflict ? 'bad' : 'text'} numberOfLines={1}>
            {thread.title}
            {thread.nothing ? ` · ${say('Already on main')}` : ''}
          </T>
          {thread.conflict ? (
            <T size={font.caption} tone="bad">
              {thread.conflict.length
                ? say('Conflicts with main in {0}, so it would go back to its thread', {
                    0: thread.conflict.join(', '),
                  })
                : say('Could not be merged, so it would go back to its thread')}
            </T>
          ) : null}
          {thread.uncommitted ? (
            <T size={font.caption} tone="need">
              {say('Has uncommitted changes, which are committed as it lands and not shown here')}
            </T>
          ) : null}
        </View>
      ))}
      {preview.keptMain ? (
        <T size={font.caption} tone="text2">
          {say(
            preview.keptMain === 1
              ? 'Main’s translation would be kept for 1 key.'
              : 'Main’s translation would be kept for {0} keys.',
            { 0: preview.keptMain },
          )}
        </T>
      ) : null}
      {preview.generated.length ? (
        <T size={font.caption} tone="text2">
          {say('{0} is rebuilt as it lands.', { 0: preview.generated.join(', ') })}
        </T>
      ) : null}
      {files.length ? (
        <PullRequestFilesList
          files={files}
          more={false}
          threads={[]}
          foldedAtFirst={(file) => foldedInPreview(file.path, preview.generated)}
        />
      ) : null}
      {preview.truncated ? (
        <T size={font.caption} tone="text3">
          {say('The diff is long, so only its first part is shown.')}
        </T>
      ) : null}
    </View>
  )
}
