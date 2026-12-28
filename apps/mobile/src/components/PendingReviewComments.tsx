import { useState } from 'react'
import { View } from 'react-native'
import { MessageSquarePlus } from '../icons'
import { commentPlace, pendingCount, type PendingComments } from '@ramu/shared/review/pendingComments'
import { font, space, radius, useTheme } from '../theme'
import { useSay } from '../i18n'
import { CutText } from './CutText'
import { Button, Chip, Sheet, T, tap } from './ui'

/**
 * Comments left on the thread's diff, waiting above its message box as one chip. Tap it to read them or take them off
 * this message (they stay on the diff); the next send carries them to the agent with the code they point at.
 */
export function PendingReviewComments({
  groups,
  onRemove,
  onOpenChanges,
}: {
  groups: PendingComments[]
  onRemove: () => void
  onOpenChanges: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const [open, setOpen] = useState(false)
  const count = pendingCount(groups)
  if (!count) return null
  const items = groups.flatMap((group) =>
    group.ids.flatMap((id) => {
      const comment = group.review.comments.find((x) => x.id === id)
      if (!comment) return []
      const place = commentPlace(comment.side, comment.line, comment.endLine, comment.scope)
      return [
        {
          id,
          path: group.review.files.find((f) => f.id === comment.fileId)?.path ?? '',
          where: say(place.source, place.values),
          text: comment.text,
        },
      ]
    }),
  )
  return (
    <>
      <Chip
        small
        icon={MessageSquarePlus}
        label={count === 1 ? say('1 comment') : say('{count} comments', { count })}
        accessibilityHint={say('Shows the comments and lets you remove them from this message')}
        onPress={() => {
          tap()
          setOpen(true)
        }}
      />
      <Sheet open={open} onClose={() => setOpen(false)} title={say('Comments on the changes')}>
        <View style={{ gap: space.m, paddingHorizontal: space.l }}>
          {items.map((item) => (
            <View key={item.id} style={{ gap: 2, backgroundColor: c.fill, borderRadius: radius.m, padding: space.m }}>
              <CutText size={font.caption} tone="text2">
                {item.where} · {item.path}
              </CutText>
              <T size={font.control} selectable>
                {item.text}
              </T>
            </View>
          ))}
          <T size={font.caption} tone="text2">
            {say('The agent reads these with your next message, with the lines they point at.')}
          </T>
          <Button
            kind="secondary"
            title={say('Open changes')}
            onPress={() => {
              setOpen(false)
              onOpenChanges()
            }}
          />
          <Button
            kind="secondary"
            title={say('Remove from this message')}
            onPress={() => {
              setOpen(false)
              onRemove()
            }}
          />
        </View>
      </Sheet>
    </>
  )
}
