import { Spinner } from '../../../components/Spinner'
import { translate } from '@ramu/shared/i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Platform, Pressable, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Stack, useLocalSearchParams } from 'expo-router'
import { ChevronDown, ChevronRight, MessageSquarePlus, Undo2, X } from '../../../icons'
import { control, font, radius, space, useTheme } from '../../../theme'
import { useChat, useStore } from '../../../runtime/store'
import { type ChangedFile } from '../../../runtime/types'
import type { ChangeFile, ChangeReview, ReviewComment } from '@ramu/shared/types'
import { formatSize } from '@ramu/shared/formatSize'
import { reviewRichKind } from '@ramu/shared/review/reviewRich'
import { commentPlace, commentRange, type LinePick } from '@ramu/shared/review/pendingComments'
import { ReviewRichDiff } from '../../../components/ReviewRichDiff'
import { changedFile } from '../../../runtime/diff'
import { GlassButton, Header, Screen, PageLegendList } from '../../../components/Screen'
import type { LegendListRef } from '@legendapp/list/react-native'
import { resetToTopOffset, type ScrollMetrics } from '../../../runtime/revealOffset'
import { ReadableColumn } from '../../../components/ReadableColumn'
import { BottomFade, floatingChrome } from '../../../components/Glass'
import { Button, Card, Divider, IconButton, Pill, Segmented, Sheet, T, tap, TextField } from '../../../components/ui'
import { SheetGroup, SheetOption } from '../../../components/SheetOptions'
import { useOpenFile } from '../../../runtime/openFile'
import { DiffLines } from '../../../components/DiffLines'
import { ElsewhereChanges } from '../../../components/ElsewhereChanges'
import { useSay } from '../../../i18n'

function FileDiff({
  file,
  source,
  review,
  open,
  onToggle,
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
  open: boolean
  onToggle: () => void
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
  const dir = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/') + 1) : ''
  const name = file.path.slice(dir.length)
  const badge = {
    modified: ['M', 'need'],
    added: ['A', 'ok'],
    deleted: ['D', 'bad'],
  } as const
  const [letter, tone] = badge[file.status]
  const binary = Boolean(source?.binary)
  const rich = source && review ? reviewRichKind(file.path) : undefined
  // Pictures, prose, tables, notebooks and models open drawn; when the file is also text its source diff is a tap away.
  const [view, setView] = useState<'rendered' | 'source'>('rendered')
  const sizes = [source?.oldSize, source?.newSize]
    .filter((size): size is number => size !== undefined)
    .map(formatSize)
    .join(' → ')
  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          tap()
          onToggle()
        }}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          padding: space.m,
          backgroundColor: pressed ? c.pressed : 'transparent',
        })}
      >
        {open ? <ChevronDown size={15} color={c.text2} /> : <ChevronRight size={15} color={c.text2} />}
        <Pill tone={tone}>{letter}</Pill>
        <View style={{ flex: 1 }}>
          <T size={font.body} weight="500" numberOfLines={1}>
            {name}
          </T>
          <T size={font.caption} tone="text2" numberOfLines={1}>
            {file.repo} · {dir}
          </T>
        </View>
        {binary ? (
          <T size={font.caption} tone="text2">
            {say('Binary')}
          </T>
        ) : (
          <>
            <T size={font.control} mono tone="ok">
              +{file.additions}
            </T>
            <T size={font.control} mono tone="bad">
              −{file.deletions}
            </T>
          </>
        )}
      </Pressable>
      {open ? (
        <>
          <Divider />
          {onOpenFile ? (
            <Button
              kind="link"
              size="sm"
              title={say('Open file')}
              onPress={() => {
                tap()
                onOpenFile()
              }}
              style={{ paddingHorizontal: space.m, paddingVertical: space.s }}
            />
          ) : null}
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
                      .flatMap((x) =>
                        Array.from({ length: x.endLine - x.line + 1 }, (_, i) => `${x.side}:${x.line + i}`),
                      ),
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
        </>
      ) : null}
    </Card>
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
    const when = new Date(run.createdAt).toLocaleString(store.language === 'id' ? 'id-ID' : undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    })
    return `${translate(store.language, 'Run {0}', { 0: String(reviews.length - index) })} · ${when} · ${translate(store.language, run.state)}`
  }
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<Record<string, boolean>>({})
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
  const sendReview = () =>
    void action(async () => {
      if (!chat || !review || !note.trim()) throw new Error(say('Write a review comment first.'))
      const file = review.files[0]
      if (!file) throw new Error(say('This run has no recorded files.'))
      const updated = await store.invoke(chat.computerId, 'reviews.comment', review.id, {
        fileId: file.id,
        side: 'new',
        line: 1,
        endLine: 1,
        text: note.trim(),
        scope: 'file',
      })
      const comment = updated.comments.findLast((c) => c.text === note.trim())
      if (!comment) throw new Error(say('Could not find the saved comment.'))
      await store.invoke(chat.computerId, 'reviews.sendComments', review.id, [comment.id])
      setNote('')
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
  const sendDrafts = () =>
    void action(async () => {
      if (!chat || !review || !drafts.length) throw new Error(say('Tap a diff line to add a comment first.'))
      await store.invoke(
        chat.computerId,
        'reviews.sendComments',
        review.id,
        drafts.map((x) => x.id),
        note.trim() || undefined,
      )
      setNote('')
    })
  const sendLabel = !drafts.length
    ? say('Send review')
    : drafts.length === 1
      ? say('Send 1 comment')
      : say('Send {count} comments', { count: drafts.length })
  const loading = !!chat?.sessionId && !error && (!listed || (!!reviewId && detail?.id !== reviewId))
  const add = changes.reduce((n, f) => n + f.additions, 0)
  const del = changes.reduce((n, f) => n + f.deletions, 0)
  const renderFile = (f: ChangedFile) => (
    <View style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>
      <FileDiff
        file={f}
        source={detail?.files.find((x) => x.id === f.fileId)}
        review={detail && chat ? { id: detail.id, computerId: chat.computerId } : undefined}
        comments={review?.comments.filter((x) => x.fileId === f.fileId && x.author === 'human') ?? []}
        onRemove={(id) => void action(() => store.invoke(chat!.computerId, 'reviews.removeComment', review!.id, id))}
        anchor={anchor?.path === f.path ? anchor.pick : null}
        onCancelAnchor={() => setAnchor(null)}
        onLongLine={(row) => {
          const pick = pickOf(row)
          if (!pick) return
          tap()
          setAnchor({ path: f.path, pick })
        }}
        onLine={(row) => {
          const pick = pickOf(row)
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
        onOpenFile={f.repoId && f.status !== 'deleted' ? () => openFile.open(f.repoId!, f.path) : undefined}
        open={open[f.path] ?? (!!initialFile && f.fileId === initialFile)}
        // The file a card opened starts open without an entry here, so the first tap must close it.
        onToggle={() =>
          setOpen((o) => ({ ...o, [f.path]: !(o[f.path] ?? (!!initialFile && f.fileId === initialFile)) }))
        }
      />
    </View>
  )
  const extraData = useMemo(() => ({ open, review, detail, chat, anchor }), [open, review, detail, chat, anchor])
  return (
    <Screen bg="canvas">
      <Header
        title={translate(store.language, 'Changes')}
        subtitle={
          chat
            ? [chat.branch, loading ? null : translate(store.language, '{count} files', { count: changes.length })]
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
      />
      {/* Only the files near the screen are mounted, so a run that touched hundreds of files opens at once. */}
      <PageLegendList
        ref={listRef}
        fullWidth
        data={loading ? [] : changes}
        keyExtractor={(f) => f.path}
        renderItem={({ item }) => renderFile(item)}
        estimatedItemSize={68}
        // A row's open state, comments and review live beside the files, so every change to them redraws the rows.
        extraData={extraData}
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
          paddingTop: space.l,
          paddingBottom: Platform.OS === 'ios' ? space.xl : insets.bottom + 90,
        }}
        style={{ backgroundColor: c.surface }}
        ListHeaderComponent={
          <View style={{ paddingHorizontal: space.l, paddingBottom: space.s, gap: space.s }}>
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
            {/* Which run's changes are shown: one row that opens the list, newest first. */}
            {reviews.length ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={say('Choose a run')}
                onPress={() => setPickingRun(true)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.s,
                  minHeight: control.field,
                  paddingHorizontal: space.m,
                  borderRadius: radius.s,
                  backgroundColor: pressed ? c.pressed : c.fill,
                })}
              >
                <T style={{ flex: 1 }} numberOfLines={1}>
                  {runLabel(
                    Math.max(
                      0,
                      reviews.findIndex((r) => r.id === reviewId),
                    ),
                  )}
                </T>
                <ChevronDown size={control.icon.default} color={c.text2} />
              </Pressable>
            ) : null}
            <TextField
              value={note}
              onChangeText={setNote}
              multiline
              placeholder={say('Review comment for the agent…')}
              style={{ minHeight: control.field }}
            />
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.s,
                paddingBottom: space.s,
                opacity: loading ? 0 : 1,
              }}
            >
              <T size={font.control} tone="text2" style={{ flex: 1 }}>
                {say('{count} files changed', { count: changes.length })}
              </T>
              <T size={font.control} mono tone="ok">
                +{add}
              </T>
              <T size={font.control} mono tone="bad">
                −{del}
              </T>
            </View>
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
                  store.computers.find((pc) => pc.id === chat.computerId)?.access === 'viewer'
                    ? undefined
                    : (fileIds) =>
                        void action(() => store.invoke(chat.computerId, 'reviews.claimElsewhere', detail.id, fileIds))
                }
              />
            </View>
          ) : null
        }
      />
      <Sheet open={pickingRun} onClose={() => setPickingRun(false)} title={say('Runs')}>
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
      </Sheet>
      {Platform.OS === 'ios' ? (
        // The system's floating bottom toolbar, as Settings and Search use, with native buttons.
        <Stack.Toolbar placement="bottom">
          <Stack.Toolbar.Button
            tintColor={c.text}
            disabled={busy || !review || !!review.contentsRemovedAt}
            accessibilityLabel={say('Undo run')}
            onPress={undo}
          >
            {say('Undo run')}
          </Stack.Toolbar.Button>
          <Stack.Toolbar.Spacer />
          <Stack.Toolbar.Button
            variant="prominent"
            tintColor={c.primary}
            disabled={busy || !review || (!note.trim() && !drafts.length)}
            onPress={drafts.length ? sendDrafts : sendReview}
          >
            {sendLabel}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : (
        <>
          <BottomFade height={insets.bottom + 96} color={c.surface} />
          <View
            style={[
              {
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                paddingBottom: Math.max(insets.bottom, space.m),
              },
              !floatingChrome && { backgroundColor: c.surface, paddingTop: space.m },
            ]}
          >
            <ReadableColumn style={{ flexDirection: 'row', gap: 10, paddingHorizontal: space.l }}>
              <GlassButton
                icon={Undo2}
                title={say('Undo run')}
                disabled={busy || !review || !!review.contentsRemovedAt}
                onPress={undo}
                style={{ flex: 1 }}
              />
              <GlassButton
                icon={MessageSquarePlus}
                title={sendLabel}
                disabled={busy || !review || (!note.trim() && !drafts.length)}
                onPress={drafts.length ? sendDrafts : sendReview}
                primary
                style={{ flex: 1 }}
              />
            </ReadableColumn>
          </View>
        </>
      )}
      <Sheet
        open={Boolean(commenting)}
        onClose={() => setCommenting(null)}
        title={
          commenting
            ? `${commenting.file.path.split('/').at(-1) ?? ''} · ${say(
                commentPlace(commenting.side, commenting.line, commenting.endLine).source,
                commentPlace(commenting.side, commenting.line, commenting.endLine).values,
              )}`
            : say('Comment')
        }
      >
        <View style={{ padding: space.l, gap: space.m }}>
          {commenting ? (
            <T size={font.caption} mono tone="text2" numberOfLines={4}>
              {commenting.text}
            </T>
          ) : null}
          <TextField
            autoFocus
            value={draft}
            onChangeText={setDraft}
            multiline
            placeholder={say('Comment for the agent…')}
          />
          <Button title={say('Add comment')} disabled={!draft.trim() || busy} onPress={saveComment} />
        </View>
      </Sheet>
    </Screen>
  )
}
