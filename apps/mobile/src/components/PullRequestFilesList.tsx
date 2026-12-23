import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { WrapText } from '../icons'
import type { PullRequestFile, PullRequestThread } from '@ramu/shared/types'
import { patchRows } from '@ramu/shared/pullRequests'
import { font, radius, slopFor, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { Button, T, tap } from './ui'
import { FileReview, ReviewListRow, ReviewProgress, reviewRows, type ReviewFile } from './ReviewFiles'
import { DiffLines } from './DiffLines'
import { PullRequestMarkdown } from './PullRequestMarkdown'
import { patchDiffLines } from '../runtime/diff'
import type { DiffLine } from '../runtime/types'
import { commentLines, type PendingComment } from './PullRequestReview'
import { useStore } from '../runtime/store'

/** The phone's choice to wrap long diff lines, kept on this device as the desktop keeps its own. */
const WRAP_KEY = 'pr-diff-wrap'

function FilePatch({
  file,
  threads,
  pending,
  onComment,
  onEditPending,
  wrap,
}: {
  file: PullRequestFile
  threads: PullRequestThread[]
  pending: PendingComment[]
  /** A comment on `line`, or on `startLine` to `line` for a block of lines. */
  onComment?: (line: number, startLine?: number) => void
  onEditPending?: (comment: PendingComment) => void
  wrap: boolean
}) {
  const { c } = useTheme()
  const say = useSay()
  const lines = useMemo(() => (file.patch ? patchDiffLines(patchRows(file.patch)) : []), [file.patch])
  // A long-pressed line starts a block of lines; the next line tapped ends it, as dragging does on the desktop.
  const [anchor, setAnchor] = useState<number | null>(null)
  // A block begun on an older diff does not end on a newer one, whose lines may have moved.
  useEffect(() => setAnchor(null), [file.patch])
  if (!file.patch)
    return (
      <T size={font.caption} tone="text2" style={{ padding: space.m }}>
        {say('No diff to show for this file.')}
      </T>
    )
  // A line on the new side takes a comment, as the services comment on the new version.
  const commentable = (line: DiffLine) => (line.type === 'add' || line.type === 'ctx' ? line.new : undefined)
  return (
    <View style={{ padding: space.s, gap: space.xs }}>
      {anchor !== null ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.s,
            paddingLeft: space.m,
            borderRadius: radius.s,
            backgroundColor: c.accentSoft,
          }}
        >
          <T size={font.caption} tone="accent" style={{ flex: 1 }}>
            {say('From line {0}: tap the last line to comment on', { 0: anchor })}
          </T>
          <Button kind="ghost" title={say('Cancel')} onPress={() => setAnchor(null)} />
        </View>
      ) : null}
      <DiffLines
        file={{ path: file.path, lines }}
        wrap={wrap}
        selected={anchor}
        marked={new Set(threads.map((thread) => `new:${thread.line}`))}
        lineLabel={(line) =>
          commentable(line) !== undefined && onComment
            ? say('Comment on line {0}', { 0: commentable(line)! })
            : `${line.new ?? line.old ?? ''}`
        }
        onLine={
          onComment
            ? (row) => {
                const line = commentable(row)
                if (line === undefined) return
                tap()
                if (anchor !== null && anchor !== line) onComment(Math.max(anchor, line), Math.min(anchor, line))
                else onComment(line)
                setAnchor(null)
              }
            : undefined
        }
        onLongLine={
          onComment
            ? (row) => {
                const line = commentable(row)
                if (line === undefined) return
                tap()
                setAnchor(line)
              }
            : undefined
        }
        after={(row) => {
          if (row.new === undefined || row.type === 'del' || row.type === 'hunk') return null
          const here = threads.filter((thread) => thread.line === row.new)
          const waiting = pending.filter((comment) => comment.line === row.new)
          if (!here.length && !waiting.length) return null
          return (
            <View style={{ gap: space.xs, paddingVertical: space.xs, paddingLeft: 48, paddingRight: space.s }}>
              {here.map((thread) => (
                <View
                  key={thread.id}
                  style={{
                    gap: 4,
                    padding: space.s,
                    borderRadius: radius.s,
                    backgroundColor: c.raised2,
                    maxWidth: 360,
                  }}
                >
                  {thread.comments.map((comment) => (
                    <View key={comment.id} style={{ gap: 2 }}>
                      <T size={font.caption} weight="600">
                        {comment.author ?? say('Someone')}
                      </T>
                      <PullRequestMarkdown name={comment.id} text={comment.body} />
                    </View>
                  ))}
                </View>
              ))}
              {waiting.map((comment) => (
                <Pressable
                  key={comment.id}
                  disabled={!onEditPending}
                  accessibilityRole={onEditPending ? 'button' : undefined}
                  accessibilityLabel={onEditPending ? say('Edit comment') : undefined}
                  onPress={() => {
                    tap()
                    onEditPending?.(comment)
                  }}
                  style={({ pressed }) => ({
                    opacity: pressed ? 0.7 : 1,
                    gap: 2,
                    padding: space.s,
                    backgroundColor: c.accentSoft,
                    borderRadius: radius.s,
                    maxWidth: 360,
                  })}
                >
                  <T size={font.caption} tone="accent" weight="600">
                    {[commentLines(say, comment), say('Pending'), onEditPending ? say('Tap to edit') : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </T>
                  <T size={font.caption}>{comment.body}</T>
                </Pressable>
              ))}
            </View>
          )
        }}
      />
      {file.truncated ? (
        <T size={font.caption} tone="text2" style={{ padding: space.s }}>
          {say('The rest of this diff is too long to show here.')}
        </T>
      ) : null}
    </View>
  )
}

/** The status letter the thread's changes show beside a file. */
const STATUS_LETTER: Record<PullRequestFile['status'], ReviewFile['status']> = {
  added: 'A',
  copied: 'A',
  removed: 'D',
  renamed: 'R',
  modified: 'M',
  changed: 'M',
  unchanged: 'M',
}

/**
 * Files changed, as on the desktop and the services: each file with its counts and the review comments on it, opening
 * full screen to its diff with the comments under the lines they are on.
 */
export function PullRequestFilesList({
  files,
  more,
  threads,
  pending = [],
  onComment,
  onEditPending,
  composer,
  onClose,
  focus,
  isViewed,
  onViewed,
}: {
  files: PullRequestFile[]
  /** With `onViewed`, each file has a Viewed tick. */
  isViewed?: (file: PullRequestFile) => boolean
  onViewed?: (file: PullRequestFile, viewed: boolean) => void
  more: boolean
  threads: PullRequestThread[]
  /** Line comments waiting to go out with the person's review. */
  pending?: PendingComment[]
  /** With it, a line on the new side opens a comment for the review; `startLine` begins a block of lines. */
  onComment?: (path: string, line: number, startLine?: number) => void
  /** With it, a pending comment opens to be edited or removed. */
  onEditPending?: (comment: PendingComment) => void
  /** The comment being written, shown under the open file. */
  composer?: ReactNode
  /** The open file was left, so a comment being written goes with it. */
  onClose?: () => void
  /** A file a link led to: it opens (`key` changes for each new request). */
  focus?: { path: string; key: number } | null
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const wrap = store.drafts[WRAP_KEY] === '1'
  const added = files.reduce((sum, file) => sum + file.additions, 0)
  const removed = files.reduce((sum, file) => sum + file.deletions, 0)
  const [current, setCurrent] = useState<string | null>(null)
  const lastFocusKey = useRef<number | null>(null)
  useEffect(() => {
    if (!focus || focus.key === lastFocusKey.current || !files.some((file) => file.path === focus.path)) return
    lastFocusKey.current = focus.key
    setCurrent(focus.path)
  }, [focus, files])
  const counts = useMemo(() => {
    const found = new Map<string, number>()
    for (const thread of threads)
      if (thread.path && !thread.outdated && thread.line) found.set(thread.path, (found.get(thread.path) ?? 0) + 1)
    for (const comment of pending)
      if (comment.unplaced === undefined) found.set(comment.path, (found.get(comment.path) ?? 0) + 1)
    return found
  }, [threads, pending])
  const listed: ReviewFile[] = files.map((file) => ({
    key: file.path,
    path: file.path,
    status: STATUS_LETTER[file.status],
    additions: file.additions,
    deletions: file.deletions,
    comments: counts.get(file.path) ?? 0,
    viewed: isViewed?.(file) ?? false,
  }))
  const setViewed =
    isViewed && onViewed
      ? (path: string, viewed: boolean) => {
          const file = files.find((each) => each.path === path)
          if (file) onViewed(file, viewed)
        }
      : undefined
  const open = (path: string | null) => {
    setCurrent(path)
    onClose?.()
  }
  const renderFile = (path: string) => {
    const file = files.find((each) => each.path === path)
    if (!file) return null
    return (
      <View style={{ gap: space.s }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.s }}>
          <T size={font.control} mono tone="ok">
            +{file.additions}
          </T>
          <T size={font.control} mono tone="bad">
            −{file.deletions}
          </T>
          <T size={font.caption} tone="text2" numberOfLines={1} ellipsizeMode="head" style={{ flex: 1 }}>
            {file.previousPath && file.previousPath !== file.path ? `${file.previousPath} →` : ''}
          </T>
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel={say('Wrap long lines')}
            accessibilityState={{ checked: wrap }}
            // A 16pt icon in its padding.
            hitSlop={slopFor(16 + space.xs * 2)}
            onPress={() => {
              tap()
              store.setDraft(WRAP_KEY, wrap ? '' : '1')
            }}
            style={({ pressed }) => ({
              padding: space.xs,
              borderRadius: radius.s,
              backgroundColor: wrap ? c.accentSoft : pressed ? c.pressed : 'transparent',
            })}
          >
            <WrapText size={16} color={wrap ? c.accent : c.text2} />
          </Pressable>
        </View>
        <FilePatch
          key={file.path}
          file={file}
          threads={threads.filter((thread) => thread.path === file.path && !thread.outdated && thread.line)}
          pending={pending.filter((comment) => comment.path === file.path && comment.unplaced === undefined)}
          onComment={onComment ? (line, startLine) => onComment(file.path, line, startLine) : undefined}
          onEditPending={onEditPending}
          wrap={wrap}
        />
      </View>
    )
  }
  return (
    <View style={{ gap: space.s }}>
      <T size={font.control} tone="text2">
        {`${say('{0} files', { 0: `${files.length}${more ? '+' : ''}` })} · `}
        <T size={font.control} tone="ok">{`+${added}`}</T> <T size={font.control} tone="bad">{`−${removed}`}</T>
      </T>
      {setViewed ? (
        <ReviewProgress files={listed} onOpen={open} />
      ) : (
        <Button
          kind="secondary"
          size="lg"
          title={say('Review files')}
          onPress={() => open(reviewRows(listed).find((row) => row.file)?.file?.key ?? null)}
        />
      )}
      <View style={{ marginHorizontal: -space.s }}>
        {reviewRows(listed).map((row) => (
          <ReviewListRow key={row.file?.key ?? `folder:${row.folder}`} row={row} onOpen={open} onViewed={setViewed} />
        ))}
      </View>
      <FileReview
        files={listed}
        current={current}
        onCurrent={open}
        onViewed={setViewed}
        renderFile={renderFile}
        composer={composer}
      />
      {more ? (
        <T size={font.caption} tone="text2">
          {say('Showing the first {0} files. Open it on the hosting service for the rest.', { 0: files.length })}
        </T>
      ) : null}
    </View>
  )
}
