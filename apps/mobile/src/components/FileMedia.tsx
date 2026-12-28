import { Platform, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { isDocumentKind, type MediaKind } from '@ramu/shared/mediaFile'
import { useSay } from '../i18n'
import type { MediaRequest } from '../runtime/mediaSource'
import { Share } from '../icons'
import { FLOATING_ACTION_CLEARANCE, FloatingActionButton } from './FloatingActionButton'
import { MediaBody, shareLabel, useOpenedMedia } from './MediaViewer'

/**
 * A file opened from a folder, the file list or a link: its viewer, down to the bottom edge, with the way to share or
 * save it floating over it. A file that is only shared, or that Android hands to another app, has that as its one button.
 */
export function FileMedia({
  computerId,
  request,
  kind,
  tooLarge = false,
}: {
  computerId: string
  request: MediaRequest
  kind: MediaKind | null
  tooLarge?: boolean
}) {
  const say = useSay()
  const insets = useSafeAreaInsets()
  const { state, sharing, retry, share } = useOpenedMedia(computerId, request, kind !== null && kind !== 'model')
  const floats = kind !== null && kind !== 'model' && !(isDocumentKind(kind) && Platform.OS === 'android')
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1, paddingBottom: floats ? 0 : insets.bottom }}>
        <MediaBody
          computerId={computerId}
          request={request}
          kind={kind}
          tooLarge={tooLarge}
          opened={state}
          sharing={sharing}
          bottomRoom={floats ? FLOATING_ACTION_CLEARANCE + insets.bottom : 0}
          retry={retry}
          share={() => void share()}
        />
      </View>
      {floats ? (
        <FloatingActionButton
          everywhere
          overSystemBar
          extended
          icon={Share}
          label={shareLabel(sharing, say)}
          busy={!!sharing}
          onPress={() => void share()}
        />
      ) : null}
    </View>
  )
}
