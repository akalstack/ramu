import { View } from 'react-native'
import type { MediaKind } from '@ramu/shared/mediaFile'
import { useSay } from '../i18n'
import type { MediaRequest } from '../runtime/mediaSource'
import { Share } from '../icons'
import { space } from '../theme'
import { MediaBody, useOpenedMedia } from './MediaViewer'
import { Button } from './ui'

/** A file opened from a folder, the file list or a link: its viewer, and under it the way to share or save it. */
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
  const { state, retry, share } = useOpenedMedia(computerId, request, kind !== null && kind !== 'model')
  return (
    <View style={{ flex: 1, gap: space.m }}>
      <View style={{ flex: 1 }}>
        <MediaBody
          computerId={computerId}
          request={request}
          kind={kind}
          tooLarge={tooLarge}
          opened={state}
          retry={retry}
          share={() => void share()}
        />
      </View>
      {kind && kind !== 'model' ? (
        <Button kind="secondary" icon={Share} title={say('Share or save')} onPress={() => void share()} />
      ) : null}
    </View>
  )
}
