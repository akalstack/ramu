import { useState } from 'react'
import { Pressable, View } from 'react-native'
import type { Attachment } from '@ramu/shared/types'
import { isDocumentKind, mediaKind } from '@ramu/shared/mediaFile'
import { FileText, Play, Volume2 } from '../icons'
import { useStore } from '../runtime/store'
import { useSay } from '../i18n'
import { font, radius, useTheme } from '../theme'
import { MediaModal } from './MediaViewer'
import { T, tap } from './ui'

const TILE = { width: 240, aspectRatio: 16 / 9 } as const

/**
 * A video, recording, sound, PDF, Word or Excel file sent in the thread: a tile that opens it full screen with the controls that fit it
 * (scrubbing for sound and video, the page view for a document) and a way to share or save it. Nothing is fetched until it
 * is tapped.
 */
export default function AttachmentMedia({ file, computerId }: { file: Attachment; computerId: string }) {
  const store = useStore()
  const say = useSay()
  const { c } = useTheme()
  const [open, setOpen] = useState(false)
  const kind = mediaKind(file.name, file.mimeType)
  const Icon = isDocumentKind(kind) ? FileText : kind === 'audio' ? Volume2 : Play
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          kind === 'video'
            ? say('Play {0}', { 0: file.name })
            : kind === 'audio'
              ? say('Play {0}', { 0: file.name })
              : say('Open {0}', { 0: file.name })
        }
        disabled={!store.isOnline(computerId)}
        onPress={() => {
          tap()
          setOpen(true)
        }}
        style={({ pressed }) => ({
          ...TILE,
          borderRadius: radius.m,
          backgroundColor: c.fill,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          padding: 8,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: radius.full,
            backgroundColor: c.text,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon size={18} color={c.surface} fill={kind === 'video' || kind === 'audio' ? c.surface : undefined} />
        </View>
        <T size={font.caption} tone="text2" numberOfLines={1}>
          {file.name}
        </T>
      </Pressable>
      {open ? (
        <MediaModal
          computerId={computerId}
          request={{ from: 'attachment', id: file.id, name: file.name, mimeType: file.mimeType }}
          mimeType={file.mimeType}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}
