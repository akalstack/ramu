import { useEffect, useState } from 'react'
import { Image, Text, View } from 'react-native'
import type { ArtifactInfo } from '@ramu/shared/artifacts'
import { useLatestStore } from '../runtime/store'
import { useSay } from '../i18n'
import { showError } from '../runtime/toast'
import { radius, space } from '../theme'
import { Button, Sheet, T } from './ui'

const PREVIEW = 96
/** The side a chosen picture is saved at, enough for any launcher. */
const SIDE = 512

/** A photo the person chooses, cropped to a square, as the data URL the host keeps; null when they choose none. */
async function pickSquare(): Promise<string | null> {
  const picker = await import('expo-image-picker')
  const result = await picker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 1,
  })
  const asset = result.canceled ? null : result.assets[0]
  if (!asset) return null
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator')
  const side = Math.min(asset.width, asset.height)
  const image = await ImageManipulator.manipulate(asset.uri)
    .crop({ originX: (asset.width - side) / 2, originY: (asset.height - side) / 2, width: side, height: side })
    .resize({ width: Math.min(side, SIDE), height: Math.min(side, SIDE) })
    .renderAsync()
  const saved = await image.saveAsync({ format: SaveFormat.PNG, base64: true })
  if (!saved.base64) throw new Error('The image could not be read.')
  return `data:image/png;base64,${saved.base64}`
}

/** The picture the artifact's installed desktop app shows: a photo from this phone, or the artifact's emoji. */
export function ArtifactIconSheet({
  computerId,
  page,
  onClose,
  onChanged,
}: {
  computerId: string
  page: ArtifactInfo
  onClose: () => void
  onChanged: () => void
}) {
  const latest = useLatestStore()
  const say = useSay()
  const [picture, setPicture] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!page.appIcon) return setPicture(null)
    void latest()
      .invoke(computerId, 'artifacts.appIcon', page.id)
      .then(setPicture)
      .catch(() => {})
  }, [computerId, page.id, page.appIcon, latest])
  const save = (choose: () => Promise<string | null | undefined>) => {
    setBusy(true)
    void choose()
      .then(async (next) => {
        if (next === undefined) return
        await latest().invoke(computerId, 'artifacts.setAppIcon', page.id, next)
        setPicture(next)
        onChanged()
      })
      .catch((error: unknown) => showError(say(error instanceof Error ? error.message : String(error))))
      .finally(() => setBusy(false))
  }
  return (
    <Sheet open onClose={onClose} title={say('App icon')}>
      <View style={{ padding: space.l, gap: space.m, alignItems: 'center' }}>
        {picture ? (
          <Image
            accessibilityLabel={say('App icon preview')}
            source={{ uri: picture }}
            style={{ width: PREVIEW, height: PREVIEW, borderRadius: radius.m }}
          />
        ) : (
          <Text style={{ fontSize: PREVIEW / 1.5 }}>{page.icon}</Text>
        )}
        <T tone="text2">{say('Shown where this artifact is installed as an app. Pictures are cropped to a square.')}</T>
        <Button
          title={say('Choose picture…')}
          disabled={busy}
          onPress={() => save(async () => (await pickSquare()) ?? undefined)}
        />
        {page.appIcon ? (
          <Button
            kind="ghost"
            title={say('Use emoji {0}').replace('{0}', page.icon)}
            disabled={busy}
            onPress={() => save(async () => null)}
          />
        ) : null}
      </View>
    </Sheet>
  )
}
