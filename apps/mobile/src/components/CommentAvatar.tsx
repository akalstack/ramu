import { useEffect, useState } from 'react'
import { Image, View } from 'react-native'
import { avatarInitials } from '@ramu/shared/pullRequestPeople'
import { Bot } from '../icons'
import { useStore } from '../runtime/store'
import { useTheme } from '../theme'
import { T } from './ui'

/** Pictures are kept as text; the oldest goes first. */
const KEPT = 200
const pictures = new Map<string, string | null>()

/** A picture at `url`, fetched once through the host as on the desktop, since the phone may not reach the address. */
export function useHostPicture(computerId: string, url: string | null | undefined): string | null {
  const store = useStore()
  const key = url ? `${computerId}|${url}` : ''
  const [picture, setPicture] = useState<string | null>(key ? (pictures.get(key) ?? null) : null)
  useEffect(() => {
    if (!url || pictures.has(key)) return
    let alive = true
    store.invoke(computerId, 'forge.avatar', url).then(
      (value) => {
        pictures.set(key, value)
        if (pictures.size > KEPT) pictures.delete(pictures.keys().next().value!)
        if (alive) setPicture(value)
      },
      () => {},
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetched once per host and address
  }, [key])
  return picture
}

/**
 * A comment author's picture, fetched through the host as on the desktop, or their initials on a neutral disc; a bot
 * without a picture shows the bot mark.
 */
export function CommentAvatar({
  computerId,
  name,
  url,
  bot,
  size = 24,
}: {
  computerId: string
  name: string | null
  url?: string
  bot?: boolean
  size?: number
}) {
  const { c } = useTheme()
  const picture = useHostPicture(computerId, url)
  // A picture that will not draw falls back to the initials, as one the service never gave does.
  const [broken, setBroken] = useState<string | null>(null)
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: 'hidden',
        backgroundColor: c.fill,
        borderWidth: 1,
        borderColor: c.line,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {picture && broken !== picture ? (
        <Image source={{ uri: picture }} style={{ width: size, height: size }} onError={() => setBroken(picture)} />
      ) : bot ? (
        <Bot size={Math.round(size * 0.55)} color={c.text2} />
      ) : (
        <T size={Math.round(size * 0.4)} tone="text2" weight="600">
          {avatarInitials(name)}
        </T>
      )}
    </View>
  )
}
