import { Spinner } from './Spinner'
import { useEffect, useState } from 'react'
import { ScrollView } from 'react-native'
import type { Attachment } from '@ramu/shared/types'
import { useStore } from '../runtime/store'
import { TEXT_SCALE, font, radius, space, useTheme } from '../theme'
import { SelectableText } from './SelectableText'
import { Card, Sheet } from './ui'
import { MediaBody, useOpenedMedia } from './MediaViewer'

/** Longest text drawn: a long log or source file shows its start rather than stalling the sheet. */
const SHOWN_CHARACTERS = 60_000

/**
 * A file attached to a message, read in a sheet as the desktop previews it: its text from the host, in the code face
 * and scrollable. A file that is not text (a PDF, an archive) says so. Pictures open in ImagePreview instead.
 */
export function AttachmentTextSheet({
  computerId,
  file,
  onClose,
}: {
  computerId: string
  file: Attachment | null
  onClose: () => void
}) {
  const store = useStore()
  const { c, textSize } = useTheme()
  const [text, setText] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    setText(undefined)
    if (!file) return
    let alive = true
    void store.invoke(computerId, 'attachments.text', file.id).then(
      (value) => {
        if (alive) setText(value)
      },
      () => {
        if (alive) setText(null)
      },
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [file?.id, computerId] by design; the store's invoke is current as of that run
  }, [file?.id, computerId])
  return (
    <Sheet open={!!file} onClose={onClose} title={file?.name ?? ''}>
      <Card style={{ marginHorizontal: space.l, padding: space.m, minHeight: 120 }}>
        {text === undefined ? (
          <Spinner color={c.text2} style={{ marginTop: space.l }} />
        ) : text === null ? (
          <CannotShowAttachment computerId={computerId} file={file!} />
        ) : (
          <ScrollView style={{ maxHeight: 520, borderRadius: radius.s }} showsVerticalScrollIndicator>
            <SelectableText
              style={{ fontFamily: font.mono, fontSize: font.caption * TEXT_SCALE[textSize], color: c.text }}
            >
              {text.length > SHOWN_CHARACTERS ? `${text.slice(0, SHOWN_CHARACTERS)}\n…` : text}
            </SelectableText>
          </ScrollView>
        )}
      </Card>
    </Sheet>
  )
}

/** A file with no text to read: says so, and offers to share or save it. */
function CannotShowAttachment({ computerId, file }: { computerId: string; file: Attachment }) {
  const { state, sharing, retry, share } = useOpenedMedia(
    computerId,
    { from: 'attachment', id: file.id, name: file.name, mimeType: file.mimeType },
    false,
  )
  return (
    <MediaBody
      computerId={computerId}
      request={{ from: 'attachment', id: file.id, name: file.name, mimeType: file.mimeType }}
      kind={null}
      opened={state}
      sharing={sharing}
      retry={retry}
      share={() => void share()}
    />
  )
}
