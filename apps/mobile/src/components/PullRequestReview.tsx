import { useState } from 'react'
import { View } from 'react-native'
import { Trash2 } from '../icons'
import type { ForgeService, ReviewVerdict } from '@ramu/shared/types'
import { reviewNeedsWords, reviewVerdicts } from '@ramu/shared/pullRequestReadiness'
import { reviewVerdictCopy } from '@ramu/shared/pullRequestSupport'
import { font, space } from '../theme'
import { useSay } from '../i18n'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, IconButton, Sheet, T, TextField } from './ui'

/** A line comment waiting to go out with the review, on the new side of `line` in `path`. */
export interface PendingComment {
  id: string
  path: string
  line: number
  /** Where a comment on a block of lines starts. */
  startLine?: number
  body: string
}

/** The lines a comment covers, as the desktop labels them: "Line 4" or "Lines 12–18". */
export const commentLines = (
  say: (text: string, values?: Record<string, string | number>) => string,
  { line, startLine }: { line: number; startLine?: number },
) =>
  startLine !== undefined && startLine !== line
    ? say('Lines {0}', { 0: `${startLine}–${line}` })
    : say('Line {0}', { 0: line })

/** The services' longest comment, which the host also enforces. */
const MAX_COMMENT = 20_000

function CommentInput({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
}) {
  return (
    <TextField
      value={value}
      onChangeText={onChange}
      multiline
      maxLength={MAX_COMMENT}
      placeholder={placeholder}
      accessibilityLabel={placeholder}
      style={{ maxHeight: 220 }}
    />
  )
}

/**
 * Writes one line comment for the review; it waits as pending until Finish review sends them together. With `initial`
 * it edits a pending comment, and `onRemove` takes it out of the review.
 */
export function LineCommentSheet({
  path,
  line,
  startLine,
  initial,
  onAdd,
  onRemove,
  onClose,
}: {
  path: string
  line: number
  startLine?: number
  initial?: string
  onAdd: (body: string) => void
  onRemove?: () => void
  onClose: () => void
}) {
  const say = useSay()
  const [body, setBody] = useState(initial ?? '')
  return (
    <Sheet
      open
      onClose={onClose}
      title={initial === undefined ? commentLines(say, { line, startLine }) : say('Edit comment')}
    >
      <View style={{ paddingHorizontal: space.l, paddingBottom: space.l, gap: space.m }}>
        <T size={font.caption} tone="text2" mono numberOfLines={2}>
          {path}
        </T>
        <CommentInput value={body} onChange={setBody} placeholder={say('Leave a comment')} />
        <Button
          title={say(initial === undefined ? 'Add to review' : 'Save')}
          disabled={!body.trim()}
          onPress={() => {
            onAdd(body.trim())
            onClose()
          }}
        />
        {onRemove ? (
          <Button
            kind="ghost"
            icon={Trash2}
            title={say('Remove comment')}
            onPress={() => {
              onRemove()
              onClose()
            }}
          />
        ) : null}
      </View>
    </Sheet>
  )
}

/**
 * Finishes the person's review, as on the desktop and the services: a summary, the line comments waiting to go with it
 * (each removable), and a verdict.
 */
export function FinishReviewSheet({
  service,
  own,
  pending,
  busy,
  error,
  onRemove,
  onSubmit,
  onClose,
  unseen,
}: {
  service: ForgeService
  own: boolean
  pending: PendingComment[]
  busy: boolean
  error: string | null
  /** Newer commits than the diff shows: an approval or change request waits until they are loaded. */
  unseen?: { text: string; loading: boolean; onLoad: () => void } | null
  onRemove: (id: string) => void
  onSubmit: (verdict: ReviewVerdict, body: string) => void
  onClose: () => void
}) {
  const say = useSay()
  const allowed = reviewVerdicts(service, own)
  const [verdict, setVerdict] = useState<ReviewVerdict>('comment')
  const [body, setBody] = useState('')
  const empty = reviewNeedsWords(service, verdict) && !body.trim() && !pending.length
  const held = !!unseen && verdict !== 'comment'
  return (
    <Sheet open onClose={() => !busy && onClose()} title={say('Finish review')}>
      <View style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>
        <CommentInput value={body} onChange={setBody} placeholder={say('Leave a comment')} />
      </View>
      <SheetGroup title={say('Review')}>
        {allowed.map((value) => {
          // The desktop's review choices, in the service's own words.
          const copy = reviewVerdictCopy(service, value)
          return (
            <SheetOption
              key={value}
              title={say(copy.label)}
              help={say(copy.help)}
              selected={verdict === value}
              onPress={() => setVerdict(value)}
            />
          )
        })}
      </SheetGroup>
      {pending.length ? (
        <SheetGroup title={say('{0} line comments', { 0: pending.length })}>
          {pending.map((comment) => (
            <SheetOption
              key={comment.id}
              title={`${comment.path} · ${commentLines(say, comment)}`}
              help={comment.body}
              trailing={
                <IconButton
                  icon={Trash2}
                  label={say('Remove comment')}
                  size={34}
                  tone="text2"
                  onPress={() => onRemove(comment.id)}
                />
              }
            />
          ))}
        </SheetGroup>
      ) : null}
      <View style={{ paddingHorizontal: space.l, paddingTop: space.l, paddingBottom: space.xl, gap: space.s }}>
        {unseen ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <T size={font.caption} tone="text2" style={{ flex: 1 }}>
              {`${unseen.text} · ${say('Load them before you approve or request changes, so the review is of what you saw.')}`}
            </T>
            <Button title={say('Load')} kind="secondary" size="sm" busy={unseen.loading} onPress={unseen.onLoad} />
          </View>
        ) : null}
        {error ? (
          <T size={font.control} tone="bad">
            {error}
          </T>
        ) : empty && !held ? (
          <T size={font.caption} tone="text2" style={{ textAlign: 'center' }}>
            {say(verdict === 'request-changes' ? 'GitHub needs a comment to request changes.' : 'Add a comment first.')}
          </T>
        ) : null}
        <Button
          title={busy ? say('Submitting…') : say('Submit review')}
          disabled={busy || empty || held}
          onPress={() => onSubmit(verdict, body.trim())}
        />
      </View>
    </Sheet>
  )
}
