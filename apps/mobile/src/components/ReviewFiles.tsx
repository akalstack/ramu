import { useMemo, useRef, useState, type ReactNode } from 'react'
import { FlatList, KeyboardAvoidingView, Modal, Pressable, ScrollView, View } from 'react-native'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { folderOfPath, folderRows } from '@ramu/shared/review/folderList'
import { nextUnviewed } from '@ramu/shared/review/nextUnviewed'
import { ChevronLeft, ChevronRight, Circle, CircleCheck, ListTree, MessageSquare, MessageSquarePlus, X } from '../icons'
import { TOUCH_TARGET, font, radius, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { CutText } from './CutText'
import { Button, IconButton, T, TextField, tap } from './ui'
import { ReadableColumn } from './ReadableColumn'
import { showToast } from '../runtime/toast'

export interface ReviewFile {
  /** Unique in the review. */
  key: string
  path: string
  /** Its repository, when the review covers more than one. */
  repo?: string
  status: 'A' | 'M' | 'D' | 'R'
  additions: number
  deletions: number
  binary?: boolean
  comments: number
  viewed: boolean
}

const folderOf = (file: ReviewFile) => [file.repo, folderOfPath(file.path)].filter(Boolean).join('/')
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** The counts of a file already viewed, so what is left to read stands out. */
const VIEWED_OPACITY = 0.55

/** The files as they are listed and stepped through: by folder. */
export const reviewRows = (files: readonly ReviewFile[]) => folderRows(files, folderOf)
export type ReviewRow = ReturnType<typeof reviewRows>[number]

/** How a file changed, for its row: only what is not the usual edit gets a letter, and a screen reader hears each one. */
const STATUS: Record<ReviewFile['status'], { label: string; tone: 'ok' | 'bad' | 'text2'; shown: boolean }> = {
  A: { label: 'Added', tone: 'ok', shown: true },
  D: { label: 'Deleted', tone: 'bad', shown: true },
  R: { label: 'Renamed', tone: 'text2', shown: true },
  M: { label: 'Modified', tone: 'text2', shown: false },
}

/** Lines added and removed; a count of none is left out. */
export function LineCounts({ added, removed, size = font.caption }: { added: number; removed: number; size?: number }) {
  if (!added && !removed) return null
  return (
    <T size={size} mono numberOfLines={1}>
      {added ? <T size={size} mono tone="ok">{`+${added}`}</T> : null}
      {added && removed ? ' ' : ''}
      {removed ? <T size={size} mono tone="bad">{`−${removed}`}</T> : null}
    </T>
  )
}

/** Where a review goes on: the first file not viewed yet, in the order they are listed. Null once each one is. */
export const nextToReview = (files: readonly ReviewFile[]): ReviewFile | null =>
  reviewRows(files).flatMap((row) => (row.file && !row.file.viewed ? [row.file] : []))[0] ?? null

/** A folder's heading, or one file with its counts and its Viewed mark. */
export function ReviewListRow({
  row,
  current,
  onOpen,
  onViewed,
}: {
  row: ReviewRow
  current?: string
  onOpen: (key: string) => void
  onViewed?: (key: string, viewed: boolean) => void
}) {
  const { c } = useTheme()
  const say = useSay()
  if (!row.file)
    return (
      <T
        size={font.caption}
        tone="text2"
        numberOfLines={1}
        ellipsizeMode="head"
        accessibilityRole="header"
        style={{ paddingHorizontal: space.l, paddingTop: space.m }}
      >
        {row.folder || say('Top level')}
      </T>
    )
  const file = row.file
  const status = STATUS[file.status]
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: space.s, paddingRight: space.s }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${file.path}, ${say(status.label)}, +${file.additions} −${file.deletions}`}
        accessibilityState={{ selected: file.key === current }}
        onPress={() => {
          tap()
          onOpen(file.key)
        }}
        style={({ pressed }) => ({
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          minHeight: TOUCH_TARGET,
          paddingHorizontal: space.s,
          borderRadius: radius.s,
          backgroundColor: pressed ? c.pressed : file.key === current ? c.fill : 'transparent',
        })}
      >
        {status.shown ? (
          <T size={font.caption} mono tone={status.tone}>
            {file.status}
          </T>
        ) : null}
        <T style={{ flex: 1 }} numberOfLines={1} ellipsizeMode="middle" tone={file.viewed ? 'text2' : 'text'}>
          {nameOf(file.path)}
        </T>
        {file.comments ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <MessageSquare size={11} color={c.text2} />
            <T size={font.caption} tone="text2">
              {String(file.comments)}
            </T>
          </View>
        ) : null}
        {file.binary ? (
          <T size={font.caption} tone="text2">
            {say('Binary')}
          </T>
        ) : (
          <View style={{ opacity: file.viewed ? VIEWED_OPACITY : 1 }}>
            <LineCounts added={file.additions} removed={file.deletions} />
          </View>
        )}
      </Pressable>
      {onViewed ? (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={say('Mark {0} as viewed', { 0: file.path })}
          accessibilityState={{ checked: file.viewed }}
          onPress={() => {
            tap()
            onViewed(file.key, !file.viewed)
          }}
          style={{ width: TOUCH_TARGET, height: TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' }}
        >
          {file.viewed ? <CircleCheck size={20} color={c.accent} /> : <Circle size={20} color={c.text3} />}
        </Pressable>
      ) : null}
    </View>
  )
}

/**
 * One line over a review's files: how many there are with their lines, and how many of them are viewed, with a thin bar.
 * `onOpen` adds the way into the review, for a page without a bar at its foot to hold it.
 */
export function ReviewProgress({
  files,
  more = false,
  viewable = true,
  onOpen,
}: {
  files: readonly ReviewFile[]
  /** The service has more files than these. */
  more?: boolean
  /** The files can be marked as viewed. */
  viewable?: boolean
  onOpen?: (key: string) => void
}) {
  const { c } = useTheme()
  const say = useSay()
  const viewed = files.filter((file) => file.viewed).length
  const next = nextToReview(files) ?? reviewRows(files).find((row) => row.file)?.file
  const count = (of: 'additions' | 'deletions') => files.reduce((sum, file) => sum + file[of], 0)
  return (
    <View style={{ gap: space.s }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.s }}>
        <T size={font.control} tone="text2">
          {files.length === 1 && !more ? say('1 file') : say('{0} files', { 0: `${files.length}${more ? '+' : ''}` })}
        </T>
        <LineCounts size={font.control} added={count('additions')} removed={count('deletions')} />
        {viewable ? (
          <T size={font.control} tone="text2" style={{ marginLeft: 'auto', fontVariant: ['tabular-nums'] }}>
            {say('{0} of {1} viewed', { 0: viewed, 1: files.length })}
          </T>
        ) : null}
      </View>
      {viewable ? (
        <View style={{ height: 3, borderRadius: radius.full, backgroundColor: c.fill }}>
          <View
            style={{
              height: 3,
              borderRadius: radius.full,
              width: `${files.length ? (viewed / files.length) * 100 : 0}%`,
              backgroundColor: c.accent,
            }}
          />
        </View>
      ) : null}
      {onOpen && next ? (
        <Button
          kind="secondary"
          size="lg"
          title={say(viewed && viewed < files.length ? 'Continue review' : 'Review files')}
          onPress={() => onOpen(next.key)}
        />
      ) : null}
    </View>
  )
}

/**
 * The foot of a run's changes, with one main action: send the line comments that wait, or else open the next file to
 * read. The comment on the run as a whole is beside it, and alone once there is nothing left to do.
 */
export function RunReviewBar({
  files,
  waiting,
  busy,
  onOpen,
  onSend,
  onComment,
}: {
  files: readonly ReviewFile[]
  /** Line comments not sent yet. */
  waiting: number
  busy: boolean
  onOpen: (key: string) => void
  /** Absent for a device that may only read. */
  onSend?: () => void
  onComment?: () => void
}) {
  const say = useSay()
  const next = nextToReview(files)
  const sends = waiting > 0 && !!onSend
  const main = sends ? (
    <Button size="lg" title={sendCommentsLabel(waiting, say)} disabled={busy} onPress={onSend} style={{ flex: 1 }} />
  ) : next ? (
    <Button
      size="lg"
      title={say(files.some((file) => file.viewed) ? 'Continue review' : 'Review files')}
      onPress={() => onOpen(next.key)}
      style={{ flex: 1 }}
    />
  ) : null
  if (!main && !onComment) return null
  return (
    <ReadableColumn style={{ flexDirection: 'row', gap: space.s, paddingHorizontal: space.l }}>
      {main}
      {onComment ? (
        <Button
          kind="secondary"
          size="lg"
          icon={MessageSquarePlus}
          title={say('Comment')}
          accessibilityLabel={say('Comment on the whole run')}
          disabled={busy}
          onPress={onComment}
          {...(main ? {} : { style: { flex: 1 } })}
        />
      ) : null}
    </ReadableColumn>
  )
}

export const sendCommentsLabel = (count: number, say: ReturnType<typeof useSay>) =>
  count === 1 ? say('Send 1 comment') : say('Send {count} comments', { count })

/** A comment being written: one on a line takes the place of the file's bottom bar, so the line stays in view. */
export function ReviewComposer({
  title,
  quote,
  value,
  onChange,
  submit,
  disabled,
  onSubmit,
  onCancel,
  onRemove,
  placeholder,
  maxLength,
}: {
  /** What the comment is on, unless what holds the composer says it. */
  title?: string
  placeholder?: string
  maxLength?: number
  quote?: string
  value: string
  onChange: (value: string) => void
  submit: string
  disabled?: boolean
  onSubmit: () => void
  onCancel: () => void
  onRemove?: () => void
}) {
  const say = useSay()
  return (
    <View style={{ gap: space.s }}>
      {title ? (
        <CutText size={font.caption} weight="600">
          {title}
        </CutText>
      ) : null}
      {quote ? (
        <CutText size={font.caption} mono tone="text2" lines={3}>
          {quote}
        </CutText>
      ) : null}
      <TextField
        autoFocus
        value={value}
        onChangeText={onChange}
        multiline
        maxLength={maxLength}
        placeholder={placeholder ?? say('Comment for the agent…')}
        accessibilityLabel={placeholder ?? say('Comment for the agent…')}
        style={{ maxHeight: 120 }}
      />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.s }}>
        {onRemove ? <Button kind="ghost" title={say('Remove comment')} onPress={onRemove} /> : null}
        <Button kind="secondary" title={say('Cancel')} onPress={onCancel} />
        <Button title={submit} disabled={disabled || !value.trim()} onPress={onSubmit} />
      </View>
    </View>
  )
}

interface Props {
  files: readonly ReviewFile[]
  /** The open file, or null when the review is closed. */
  current: string | null
  onCurrent: (key: string | null) => void
  onViewed?: (key: string, viewed: boolean) => void
  /** The file's diff and its comments. */
  renderFile: (key: string) => ReactNode
  /** Takes the bottom bar's place while a comment is being written. */
  composer?: ReactNode
  error?: string
}

/**
 * One file of a review at a time, full screen, as the desktop shows a large change: its place among the files, previous
 * and next, a Viewed tick that moves on, and the list of files to jump through.
 */
export function FileReview(props: Props) {
  const { c } = useTheme()
  // The last file stays drawn while the modal slides away: unmounting it first left the native modal empty, white, for
  // the length of the dismissal.
  const last = useRef<string | null>(null)
  if (props.current !== null) last.current = props.current
  return (
    <Modal
      visible={props.current !== null}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={() => props.onCurrent(null)}
    >
      <SafeAreaProvider style={{ backgroundColor: c.surface }}>
        {last.current !== null ? <FileReviewBody {...props} current={last.current} /> : null}
      </SafeAreaProvider>
    </Modal>
  )
}

/** The review's screen without its modal, which is what a gallery or a test draws. */
export function FileReviewBody({ files, current, onCurrent, onViewed, renderFile, composer, error }: Props) {
  const { c } = useTheme()
  const say = useSay()
  const insets = useSafeAreaInsets()
  const [listing, setListing] = useState(false)
  const [query, setQuery] = useState('')
  const rows = useMemo(() => reviewRows(files), [files])
  const ordered = useMemo(() => rows.flatMap((row) => (row.file ? [row.file] : [])), [rows])
  const needle = query.trim().toLowerCase()
  const listed = needle ? reviewRows(files.filter((file) => file.path.toLowerCase().includes(needle))) : rows
  const index = Math.max(
    0,
    ordered.findIndex((file) => file.key === current),
  )
  const file = ordered[index]
  if (!file) return null
  const viewed = files.filter((each) => each.viewed).length
  const toggleViewed = (key: string, seen: boolean) => {
    onViewed?.(key, seen)
    if (!seen || key !== file.key) return
    const next = nextUnviewed(
      ordered.map((each) => ({ id: each.key })),
      new Set(ordered.filter((each) => each.viewed).map((each) => each.key)),
      key,
    )
    if (next !== null) onCurrent(next)
    else {
      // The last file to check: the review is done, so it closes on the pull request.
      showToast(say('All files viewed'), undefined, { success: true })
      onCurrent(null)
    }
  }
  const step = (delta: -1 | 1) => {
    const target = ordered[index + delta]
    if (target) onCurrent(target.key)
  }
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.surface, paddingTop: insets.top }}>
      <ReadableColumn>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.m }}>
          <IconButton
            icon={listing ? ChevronLeft : X}
            label={listing ? say('Back to file') : say('Close review')}
            tone="text"
            onPress={() => (listing ? setListing(false) : onCurrent(null))}
          />
          <View style={{ flex: 1, minHeight: 52, justifyContent: 'center' }}>
            <T weight="600" numberOfLines={1} ellipsizeMode="middle">
              {listing ? say('Files') : nameOf(file.path)}
            </T>
            <T size={font.caption} tone="text2" numberOfLines={1} ellipsizeMode="head">
              {[
                say('{0} of {1}', { 0: index + 1, 1: ordered.length }),
                onViewed ? say('{0} viewed', { 0: viewed }) : '',
                listing ? '' : folderOf(file),
              ]
                .filter(Boolean)
                .join(' · ')}
            </T>
          </View>
          <IconButton
            icon={ListTree}
            label={say('All files')}
            tone={listing ? 'accent' : 'text'}
            onPress={() => setListing(!listing)}
          />
        </View>
        <View style={{ height: 2, backgroundColor: c.fill }}>
          <View
            style={{
              height: 2,
              width: `${onViewed ? (viewed / ordered.length) * 100 : ((index + 1) / ordered.length) * 100}%`,
              backgroundColor: c.accent,
            }}
          />
        </View>
      </ReadableColumn>
      {error ? (
        <T tone="bad" style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
          {error}
        </T>
      ) : null}
      {listing ? (
        <ReadableColumn style={{ flex: 1 }}>
          <TextField
            value={query}
            onChangeText={setQuery}
            placeholder={say('Search files')}
            style={{ marginHorizontal: space.l, marginTop: space.s }}
          />
          <FlatList
            data={listed}
            keyExtractor={(row) => row.file?.key ?? `folder:${row.folder}`}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingTop: space.s, paddingBottom: insets.bottom + space.l }}
            ListEmptyComponent={
              <T tone="text2" style={{ padding: space.l }}>
                {say('No files match')}
              </T>
            }
            renderItem={({ item }) => (
              <ReviewListRow
                row={item}
                current={file.key}
                onViewed={onViewed}
                onOpen={(key) => {
                  setListing(false)
                  setQuery('')
                  onCurrent(key)
                }}
              />
            )}
          />
        </ReadableColumn>
      ) : (
        <>
          {/* A new file starts at its top. */}
          <ScrollView
            key={file.key}
            style={{ flex: 1 }}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingVertical: space.s }}
          >
            <ReadableColumn style={{ paddingHorizontal: space.s, gap: space.s }}>{renderFile(file.key)}</ReadableColumn>
          </ScrollView>
          {/* In the layout rather than floating, so it never covers the diff. */}
          <View style={{ backgroundColor: c.page, paddingTop: space.s, paddingBottom: insets.bottom || space.m }}>
            <ReadableColumn style={{ paddingHorizontal: space.l }}>
              {composer ?? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
                  <IconButton
                    icon={ChevronLeft}
                    label={say('Previous file')}
                    size={44}
                    filled
                    tone="text"
                    disabled={index === 0}
                    onPress={() => step(-1)}
                  />
                  {onViewed ? (
                    <Button
                      kind={file.viewed ? 'secondary' : 'primary'}
                      size="lg"
                      icon={file.viewed ? CircleCheck : Circle}
                      title={say(file.viewed ? 'Viewed' : 'Mark viewed')}
                      onPress={() => toggleViewed(file.key, !file.viewed)}
                      style={{ flex: 1 }}
                    />
                  ) : (
                    <View style={{ flex: 1 }} />
                  )}
                  <IconButton
                    icon={ChevronRight}
                    label={say('Next file')}
                    size={44}
                    filled
                    tone="text"
                    disabled={index >= ordered.length - 1}
                    onPress={() => step(1)}
                  />
                </View>
              )}
            </ReadableColumn>
          </View>
        </>
      )}
    </KeyboardAvoidingView>
  )
}
