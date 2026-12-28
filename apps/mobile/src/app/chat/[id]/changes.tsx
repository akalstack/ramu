import { Spinner } from '../../../components/Spinner'
import { formatChatDate } from '@ramu/shared/chat/chatDates'
import { NEEDS_LINE_COMMENTS, runCommentMessage } from '@ramu/shared/review/runComment'
import { useEffect, useRef, useState } from 'react'
import { Alert, Platform, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocalSearchParams } from 'expo-router'
import { ChevronDown, MessageSquarePlus, Undo2, X } from '../../../icons'
import { font, radius, space, useTheme } from '../../../theme'
import { useChat, useStore } from '../../../runtime/store'
import { type ChangedFile } from '../../../runtime/types'
import type { ChangeFile, ChangeReview, ReviewComment } from '@ramu/shared/types'
import { formatSize } from '@ramu/shared/formatSize'
import { reviewRichKind } from '@ramu/shared/review/reviewRich'
import { commentPlace, commentRange, type LinePick } from '@ramu/shared/review/pendingComments'
import { ReviewRichDiff } from '../../../components/ReviewRichDiff'
import { changedFile } from '../../../runtime/diff'
import { HeaderActionsSheet, menuOf, type HeaderAction } from '../../../components/HeaderActions'
import { Header, HeaderMenu, Screen, PageLegendList } from '../../../components/Screen'
import type { LegendListRef } from '@legendapp/list/react-native'
import { resetToTopOffset, type ScrollMetrics } from '../../../runtime/revealOffset'
import { Button, IconButton, Segmented, Sheet, T, tap } from '../../../components/ui'
import { SheetGroup, SheetOption } from '../../../components/SheetOptions'
import { useOpenFile } from '../../../runtime/openFile'
import { DiffLines } from '../../../components/DiffLines'
import { ElsewhereChanges } from '../../../components/ElsewhereChanges'
import { useSay } from '../../../i18n'
import {
  FileReview,
  LineCounts,
  ReviewComposer,
  ReviewListRow,
  ReviewProgress,
  reviewRows,
  RunReviewBar,
  sendCommentsLabel,
  type ReviewFile,
} from '../../../components/ReviewFiles'
import { useViewedFiles } from '../../../runtime/viewedFiles'
import { changeViewed, changeViewedKey } from '@ramu/shared/review/viewed'
import { useHostChanges } from '../../../runtime/useHostChanges'
import { PickSheet } from '../../../components/PickSheet'

function FileChange({
  file,
  source,
  review,
  onOpenFile,
  comments = [],
  onLine,
  onLongLine,
  anchor,
  onCancelAnchor,
  onRemove,
}: {
  file: ChangedFile
  /** The run's record of the file: whether it is binary, its sizes and, for an image, what to draw. */
  source?: ChangeFile
  review?: { id: string; computerId: string }
  onOpenFile?: () => void
  comments?: ReviewComment[]
  onLine?: (line: import('../../../runtime/types').DiffLine) => void
  /** Long-pressing a line starts a block of lines; the next tap ends it. */
  onLongLine?: (line: import('../../../runtime/types').DiffLine) => void
  /** The first line of a block being picked in this file. */
  anchor?: LinePick | null
  onCancelAnchor?: () => void
  onRemove?: (id: string) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const binary = Boolean(source?.binary)
  const rich = source && review ? reviewRichKind(file.path) : undefined
  // Pictures, prose, tables, notebooks and models open drawn; when the file is also text its source diff is a tap away.
  const [view, setView] = useState<'rendered' | 'source'>('rendered')
  const sizes = [source?.oldSize, source?.newSize]
    .filter((size): size is number => size !== undefined)
    .map(formatSize)
    .join(' → ')
  return (
    <View style={{ gap: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.s }}>
        {binary ? (
          <T size={font.caption} tone="text2">
            {say('Binary')}
          </T>
        ) : (
          <LineCounts size={font.control} added={file.additions} removed={file.deletions} />
        )}
        <View style={{ flex: 1 }} />
        {onOpenFile ? (
          <Button
            kind="link"
            size="sm"
            title={say('Open file')}
            onPress={() => {
              tap()
              onOpenFile()
            }}
          />
        ) : null}
      </View>
      {rich && !binary ? (
        <Segmented
          small
          value={view}
          onChange={setView}
          options={[
            { key: 'rendered', label: say('Rendered') },
            { key: 'source', label: say('Source') },
          ]}
          style={{ marginHorizontal: space.m, marginTop: space.s }}
        />
      ) : null}
      {rich && (binary || view === 'rendered') ? (
        <ReviewRichDiff kind={rich} computerId={review!.computerId} reviewId={review!.id} file={source!} />
      ) : binary ? (
        <T size={font.control} tone="text2" style={{ padding: space.m }}>
          {say('This binary or large file has no text diff.')}
          {sizes ? `  ${sizes}` : ''}
        </T>
      ) : (
        <>
          {anchor ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.s,
                marginHorizontal: space.m,
                marginTop: space.s,
                paddingLeft: space.m,
                borderRadius: radius.s,
                backgroundColor: c.accentSoft,
              }}
            >
              <T size={font.caption} tone="accent" style={{ flex: 1 }}>
                {say('From line {0}: tap the last line to comment on', { 0: anchor.line })}
              </T>
              <Button kind="ghost" title={say('Cancel')} onPress={onCancelAnchor} />
            </View>
          ) : null}
          <DiffLines
            file={file}
            onLine={onLine}
            onLongLine={onLongLine}
            selected={anchor?.side === 'new' ? anchor.line : null}
            marked={
              new Set(
                comments
                  .filter((x) => x.scope !== 'file')
                  .flatMap((x) => Array.from({ length: x.endLine - x.line + 1 }, (_, i) => `${x.side}:${x.line + i}`)),
              )
            }
          />
        </>
      )}
      {comments.map((x) => (
        <View
          key={x.id}
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: space.s,
            padding: space.m,
            borderTopWidth: 0.5,
            borderTopColor: c.line,
          }}
        >
          <MessageSquarePlus size={14} color={x.state === 'draft' ? c.need : c.text2} style={{ marginTop: 2 }} />
          <View style={{ flex: 1, gap: 2 }}>
            <T size={font.caption} tone="text2">
              {say(
                commentPlace(x.side, x.line, x.endLine, x.scope).source,
                commentPlace(x.side, x.line, x.endLine, x.scope).values,
              )}{' '}
              · {x.state === 'sent' ? say('sent') : x.state === 'resolved' ? say('resolved') : say('draft')}
            </T>
            <T size={font.control}>{x.text}</T>
          </View>
          {x.state === 'draft' && onRemove ? (
            <IconButton icon={X} label={say('Remove comment')} size={28} onPress={() => onRemove(x.id)} />
          ) : null}
        </View>
      ))}
    </View>
  )
}

export default function Changes() {
  const say = useSay()
  const { c } = useTheme()
  // A transcript Changes card names its review, and a file row in it the file to open first.
  const {
    id,
    review: initialReview,
    file: initialFile,
  } = useLocalSearchParams<{ id: string; review?: string; file?: string }>()
  const chat = useChat(id)
  const insets = useSafeAreaInsets()
  const store = useStore()
  const openFile = useOpenFile(chat)
  const [changes, setChanges] = useState<ChangedFile[]>([])
  const [reviews, setReviews] = useState<ChangeReview[]>([])
  // Until the host answers, the screen says it is loading rather than "no changes" or "0 files changed".
  const [listed, setListed] = useState(false)
  const [reviewId, setReviewId] = useState(initialReview ?? '')
  const listRef = useRef<LegendListRef>(null)
  const initialInsetTop = Platform.OS === 'ios' ? insets.top + 44 : 0
  const scrollMetrics = useRef<ScrollMetrics>({
    offset: -initialInsetTop,
    viewport: 0,
    content: 0,
    insetTop: initialInsetTop,
    insetBottom: 0,
  })
  const lastReviewId = useRef(reviewId)
  useEffect(() => {
    if (!reviewId || lastReviewId.current === reviewId) {
      if (reviewId) lastReviewId.current = reviewId
      return
    }
    lastReviewId.current = reviewId
    const top = resetToTopOffset(scrollMetrics.current)
    if (top !== null) listRef.current?.scrollToOffset({ offset: top, animated: false })
  }, [reviewId])
  const [pickingRun, setPickingRun] = useState(false)
  const runLabel = (index: number) => {
    const run = reviews[index]
    if (!run) return ''
    return [
      say('Run {0}', { 0: String(reviews.length - index) }),
      formatChatDate(run.createdAt, Date.now(), store.language),
      // The usual state says nothing; one still recording or that failed does.
      ...(run.state === 'ready' ? [] : [say(run.state)]),
    ].join(' · ')
  }
  const [note, setNote] = useState('')
  // The comment on the run as a whole is being written.
  const [noting, setNoting] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // The file open full screen, by its id; null while the list shows.
  const [current, setCurrent] = useState<string | null>(null)
  const [commenting, setCommenting] = useState<{
    file: ChangedFile
    side: 'old' | 'new'
    line: number
    endLine: number
    text: string
  } | null>(null)
  // A long-pressed line waiting for the tap that ends its block, in one file.
  const [anchor, setAnchor] = useState<{ path: string; pick: LinePick } | null>(null)
  const pickOf = (row: import('../../../runtime/types').DiffLine): LinePick | null => {
    if (row.type === 'hunk') return null
    const side = row.type === 'del' ? ('old' as const) : ('new' as const)
    const line = side === 'old' ? row.old : row.new
    return line === undefined ? null : { side, line }
  }
  const [draft, setDraft] = useState('')
  const load = async () => {
    if (!chat?.sessionId) return
    const list = await store.invoke(chat.computerId, 'reviews.list', chat.sessionId)
    setReviews(list)
    setListed(true)
    if (!reviewId && list[0]) setReviewId(list[0].id)
  }
  const review = reviews.find((r) => r.id === reviewId)
  const drafts = review?.comments.filter((x) => x.author === 'human' && x.state === 'draft') ?? []
  useEffect(() => {
    void load().catch((e) => {
      setError(e.message)
      setListed(true)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [chat?.computerId, chat?.sessionId] by design; the values it reads beyond these are current as of that run
  }, [chat?.computerId, chat?.sessionId])
  // A turn that finishes while this page is open adds its review.
  useHostChanges(chat?.computerId, ['background:changed'], () => void load().catch(() => {}))
  // `reviews.list` leaves file contents out to stay light (as desktop does); the opened review's diffs come from
  // `reviews.get`, re-read whenever the list changes after an action.
  const [detail, setDetail] = useState<ChangeReview | null>(null)
  useEffect(() => {
    if (!reviewId || !chat) return
    let alive = true
    store
      .invoke(chat.computerId, 'reviews.get', reviewId)
      .then((full) => alive && setDetail(full))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [reviewId, chat?.computerId, reviews] by design; the values it reads beyond these are current as of that run
  }, [reviewId, chat?.computerId, reviews])
  useEffect(() => {
    if (detail?.id === reviewId)
      setChanges(
        detail.files.map((f) => ({
          ...changedFile(f.path, f.repoName, f.oldContent, f.newContent),
          repoId: f.repoId,
          fileId: f.id,
          status: f.status,
        })),
      )
  }, [detail, reviewId])
  const action = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
      await load()
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const undo = () =>
    void action(async () => {
      if (!chat || !review) throw new Error(say('Choose a recorded run first.'))
      const preview = await store.invoke(chat.computerId, 'reviews.undoPreview', review.id)
      const ready = preview.files.filter((f) => f.status === 'ready')
      if (!ready.length)
        throw new Error(
          preview.files.map((f) => `${f.path}: ${f.reason}`).join('\n') || say('There is nothing to undo.'),
        )
      Alert.alert(
        say('Undo this run?'),
        `${store.computers.find((c) => c.id === chat.computerId)?.name}\n${ready.map((f) => `${f.repoName}/${f.path}${f.remove ? ` (${say('delete')})` : ''}`).join('\n')}\n\n${say('{count} conflicting files will be skipped.', { count: preview.files.filter((f) => f.status === 'conflict').length })}`,
        [
          { text: say('Cancel'), style: 'cancel' },
          {
            text: say('Undo'),
            style: 'destructive',
            onPress: () =>
              void action(() =>
                store.invoke(
                  chat.computerId,
                  'reviews.undoApply',
                  preview.token,
                  ready.map((f) => f.fileId),
                ),
              ),
          },
        ],
      )
    })
  /** Sends the line comments that wait, the words about the whole run, or both. */
  const send = () =>
    void action(async () => {
      if (!chat || !review) return
      const words = note.trim()
      const ids = drafts.map((x) => x.id)
      try {
        await store.invoke(chat.computerId, 'reviews.sendComments', review.id, ids, words || undefined)
      } catch (e) {
        // An older host sends words only along with line comments. They go as a message that says which run they are
        // about, never as a comment on some file.
        if (ids.length || !words || !chat.sessionId || !String(e).includes(NEEDS_LINE_COMMENTS)) throw e
        await store.invoke(
          chat.computerId,
          'agent.submit',
          chat.sessionId,
          runCommentMessage(words, review.files),
          'queue',
          [],
          [],
        )
      }
      setNote('')
      setNoting(false)
    })
  const saveComment = () =>
    void action(async () => {
      if (!chat || !review || !commenting || !draft.trim()) return
      const { file, side, line, endLine } = commenting
      await store.invoke(chat.computerId, 'reviews.comment', review.id, {
        fileId: file.fileId!,
        side,
        line,
        endLine,
        text: draft.trim(),
        scope: 'line',
      })
      setCommenting(null)
      setDraft('')
    })
  const loading = !!chat?.sessionId && !error && (!listed || (!!reviewId && detail?.id !== reviewId))
  const viewOnly = store.computers.find((pc) => pc.id === chat?.computerId)?.access === 'viewer'
  const { viewedMarks, markViewed } = useViewedFiles(chat?.computerId, reviewId)
  const sourceOf = (fileId: string) => (detail?.id === reviewId ? detail.files.find((x) => x.id === fileId) : undefined)
  const severalRepos = new Set(changes.map((f) => f.repo)).size > 1
  const reviewFiles: ReviewFile[] = loading
    ? []
    : changes.map((f) => {
        const source = sourceOf(f.fileId!)
        return {
          key: f.fileId!,
          path: f.path,
          ...(severalRepos ? { repo: f.repo } : {}),
          status: f.status === 'added' ? 'A' : f.status === 'deleted' ? 'D' : 'M',
          // A run whose contents are gone still knows its counts.
          additions: review?.contentsRemovedAt ? (source?.addedLines ?? 0) : f.additions,
          deletions: review?.contentsRemovedAt ? (source?.removedLines ?? 0) : f.deletions,
          binary: Boolean(source?.binary),
          comments: review?.comments.filter((x) => x.fileId === f.fileId && x.author === 'human').length ?? 0,
          viewed: !!source && changeViewed(viewedMarks, source),
        }
      })
  const setViewed = (fileId: string, viewed: boolean) => {
    const source = sourceOf(fileId)
    if (source) markViewed(changeViewedKey(source), viewed)
  }
  const openReview = (fileId: string | null) => {
    setCurrent(fileId)
    setAnchor(null)
    setCommenting(null)
  }
  // The transcript card that opened this screen named a file: open it once its diff is here.
  const openedInitial = useRef(false)
  useEffect(() => {
    if (openedInitial.current || !initialFile || loading || !changes.some((f) => f.fileId === initialFile)) return
    openedInitial.current = true
    setCurrent(initialFile)
  }, [initialFile, loading, changes])
  const renderFile = (fileId: string) => {
    const f = changes.find((each) => each.fileId === fileId)
    if (!f) return null
    return (
      <FileChange
        key={fileId}
        file={f}
        source={sourceOf(fileId)}
        review={detail && chat ? { id: detail.id, computerId: chat.computerId } : undefined}
        comments={review?.comments.filter((x) => x.fileId === fileId && x.author === 'human') ?? []}
        onRemove={
          viewOnly
            ? undefined
            : (id) => void action(() => store.invoke(chat!.computerId, 'reviews.removeComment', review!.id, id))
        }
        anchor={anchor?.path === f.path ? anchor.pick : null}
        onCancelAnchor={() => setAnchor(null)}
        onLongLine={(row) => {
          const pick = viewOnly ? null : pickOf(row)
          if (!pick) return
          tap()
          setAnchor({ path: f.path, pick })
        }}
        onLine={(row) => {
          const pick = viewOnly ? null : pickOf(row)
          if (!pick) return
          const range = commentRange(anchor?.path === f.path ? anchor.pick : null, pick)
          const text = f.lines
            .filter((l) => {
              const n =
                range.side === 'old' ? (l.type === 'add' ? undefined : l.old) : l.type === 'del' ? undefined : l.new
              return l.type !== 'hunk' && n !== undefined && n >= range.line && n <= range.endLine
            })
            .map((l) => l.text)
            .join('\n')
          setAnchor(null)
          setCommenting({ file: f, ...range, text })
          setDraft('')
        }}
        onOpenFile={
          f.repoId && f.status !== 'deleted'
            ? () => {
                openReview(null)
                openFile.open(f.repoId!, f.path)
              }
            : undefined
        }
      />
    )
  }
  const rows = reviewRows(reviewFiles)
  const runShown = runLabel(reviews.findIndex((r) => r.id === reviewId))
  const actions: HeaderAction[] = [
    {
      label: say('Undo run'),
      icon: Undo2,
      symbol: 'arrow.uturn.backward',
      danger: true,
      disabled: busy || !!review?.contentsRemovedAt,
      onPress: undo,
    },
  ]
  return (
    <Screen bg="canvas">
      <Header
        title={say('Changes')}
        subtitle={
          runShown ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, maxWidth: '100%' }}>
              <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
                {runShown}
              </T>
              {reviews.length > 1 ? <ChevronDown size={14} color={c.text2} /> : null}
            </View>
          ) : undefined
        }
        {...(reviews.length > 1 ? { onTitlePress: () => setPickingRun(true) } : {})}
        right={
          review && !viewOnly ? (
            <HeaderMenu label={say('More')} actions={menuOf(actions)} onPress={() => setMenuOpen(true)} />
          ) : undefined
        }
      />
      <HeaderActionsSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={runShown || say('Changes')}
        actions={actions}
      />
      {/* Only the files near the screen are mounted, so a run that touched hundreds of files opens at once. */}
      <PageLegendList
        ref={listRef}
        fullWidth
        data={rows}
        keyExtractor={(row) => row.file?.key ?? `folder:${row.folder}`}
        renderItem={({ item }) => <ReviewListRow row={item} onOpen={openReview} onViewed={setViewed} />}
        estimatedItemSize={44}
        onScroll={(event) => {
          const { contentOffset, layoutMeasurement, contentSize, contentInset } = event.nativeEvent
          scrollMetrics.current = {
            offset: contentOffset.y,
            viewport: layoutMeasurement.height,
            content: contentSize.height,
            insetTop: contentInset?.top ?? scrollMetrics.current.insetTop,
            insetBottom: contentInset?.bottom ?? scrollMetrics.current.insetBottom,
          }
        }}
        onLayout={(event) => {
          scrollMetrics.current.viewport = event.nativeEvent.layout.height
        }}
        onContentSizeChange={(_w, h) => {
          scrollMetrics.current.content = h
        }}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{
          paddingTop: space.m,
          paddingBottom: space.l,
        }}
        style={{ backgroundColor: c.surface }}
        ListHeaderComponent={
          <View style={{ paddingHorizontal: space.l, gap: space.s }}>
            {error ? <T tone="bad">{error}</T> : null}
            {/* The host keeps a run's file contents only for a while; its files and comments stay. */}
            {review?.contentsRemovedAt ? (
              <View style={{ gap: space.xs }}>
                <T weight="600">{say('File contents no longer kept')}</T>
                <T tone="text2">
                  {say(
                    'Ramu keeps the files of recent runs in open threads. This run’s files, line counts and comments are still here, but its diffs can’t be shown or undone.',
                  )}
                </T>
              </View>
            ) : null}
            {loading ? (
              <View
                accessibilityRole="progressbar"
                style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}
              >
                <Spinner color={c.text2} />
                <T tone="text2">{say('Loading changes…')}</T>
              </View>
            ) : !reviews.length ? (
              <T tone="text2">{say('No recorded changes for this thread yet.')}</T>
            ) : null}
            {reviewFiles.length ? <ReviewProgress files={reviewFiles} /> : null}
          </View>
        }
        ListFooterComponent={
          chat &&
          detail?.id === reviewId &&
          (detail.elsewhere?.length || detail.files.some((f) => f.sharedWith?.length || f.editedByYou)) ? (
            <View style={{ paddingHorizontal: space.l }}>
              <ElsewhereChanges
                chat={chat}
                groups={detail.elsewhere ?? []}
                shared={detail.files.filter((f) => f.sharedWith?.length || f.editedByYou)}
                busy={busy}
                onClaim={
                  viewOnly
                    ? undefined
                    : (fileIds) =>
                        void action(() => store.invoke(chat.computerId, 'reviews.claimElsewhere', detail.id, fileIds))
                }
              />
            </View>
          ) : null
        }
      />
      <PickSheet open={pickingRun} onClose={() => setPickingRun(false)} title={say('Runs')}>
        <SheetGroup>
          {reviews.map((r, index) => (
            <SheetOption
              key={r.id}
              title={runLabel(index)}
              selected={r.id === reviewId}
              onPress={() => {
                setReviewId(r.id)
                setPickingRun(false)
              }}
            />
          ))}
        </SheetGroup>
      </PickSheet>
      {/* In the layout rather than floating, so the list ends above it instead of running under it. */}
      {review && !loading ? (
        <View style={{ paddingTop: space.s, paddingBottom: Math.max(insets.bottom, space.m) }}>
          <RunReviewBar
            // Without its contents a run has nothing to read through.
            files={review.contentsRemovedAt ? [] : reviewFiles}
            waiting={drafts.length}
            busy={busy}
            onOpen={openReview}
            {...(viewOnly ? {} : { onSend: send, onComment: () => setNoting(true) })}
          />
        </View>
      ) : null}
      {/* The words stay when the sheet is closed, and go out with the line comments that wait. */}
      <Sheet open={noting} onClose={() => setNoting(false)} title={say('Comment on the whole run')}>
        <View style={{ paddingHorizontal: space.l, gap: space.s }}>
          <T size={font.caption} tone="text2">
            {say('For one line, open its file and tap the line instead.')}
          </T>
          {error ? (
            <T size={font.caption} tone="bad">
              {error}
            </T>
          ) : null}
          <ReviewComposer
            value={note}
            onChange={setNote}
            submit={drafts.length ? sendCommentsLabel(drafts.length + 1, say) : say('Send')}
            disabled={busy}
            onSubmit={send}
            onCancel={() => setNoting(false)}
          />
        </View>
      </Sheet>
      <FileReview
        files={reviewFiles}
        current={current}
        onCurrent={openReview}
        onViewed={setViewed}
        renderFile={renderFile}
        error={error}
        composer={
          commenting ? (
            <ReviewComposer
              title={`${commenting.file.path.split('/').at(-1) ?? ''} · ${say(
                commentPlace(commenting.side, commenting.line, commenting.endLine).source,
                commentPlace(commenting.side, commenting.line, commenting.endLine).values,
              )}`}
              quote={commenting.text}
              value={draft}
              onChange={setDraft}
              submit={say('Add comment')}
              disabled={busy}
              onSubmit={saveComment}
              onCancel={() => setCommenting(null)}
            />
          ) : undefined
        }
      />
    </Screen>
  )
}
