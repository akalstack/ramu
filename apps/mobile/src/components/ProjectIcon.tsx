import { useMemo, useState } from 'react'
import { Image, Text, View } from 'react-native'
import { SvgXml } from 'react-native-svg'
import { fromBase64 } from '@ramu/shared/accountCrypto'
import { PROJECT_TILE_COLORS, monogramFontSize, projectMonogram, projectTileColor } from '@ramu/shared/projectIcon'
import { useTheme } from '../theme'
import { isPainted, markPainted, useProjectIcon } from '../runtime/projectIcons'

const SVG_PREFIX = 'data:image/svg+xml;base64,'

/** An SVG icon's markup, for `SvgXml`; the phone's Image cannot draw SVG. */
function svgMarkup(src: string | null): string | null {
  if (!src?.startsWith(SVG_PREFIX)) return null
  try {
    return new TextDecoder().decode(fromBase64(src.slice(SVG_PREFIX.length)))
  } catch {
    return null
  }
}

/**
 * A project's icon, as on the desktop: its chosen or detected image, else a monogram tile in a color of its own. The
 * box is reserved and the monogram shows until the image has loaded, so rows never move.
 */
export function ProjectIcon({
  project,
  size = 20,
}: {
  project: { id: string; name: string; computerId: string }
  size?: number
}) {
  const { src } = useProjectIcon(project.computerId, project.id)
  return <ProjectTile name={project.name} src={src} size={size} />
}

/** The tile itself, for an image already at hand or none. */
export function ProjectTile({ name, src, size = 20 }: { name: string; src: string | null; size?: number }) {
  const { c, scheme } = useTheme()
  const colors = PROJECT_TILE_COLORS[projectTileColor(name)]![scheme]
  const [loaded, setLoaded] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const svg = useMemo(() => svgMarkup(src), [src])
  const image = !!src && failed !== src
  // An image drawn before shows on the first paint, so reopening a chat or switching hosts never flashes the monogram.
  const ready = image && (loaded === src || isPainted(src))
  const shown = image && (!!svg || ready)
  const letters = projectMonogram(name)
  const fontSize = monogramFontSize(size, letters)
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        // A rounded square, its corner growing with the tile as app icons' do; a row's tiny tile keeps its letters clear
        // of the corners, as the desktop's does.
        borderRadius: Math.max(3, Math.round(size * 0.24)),
        overflow: 'hidden',
        backgroundColor: shown ? c.fill : colors.background,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {!shown && (
        // Both letters show whole and centred at any tile size: the size is fitted to the tile, and a wide pair (WM)
        // shrinks a little further rather than being cut at the tile's edge.
        <Text
          allowFontScaling={false}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          ellipsizeMode="clip"
          style={{
            width: size,
            color: colors.foreground,
            fontWeight: '600',
            fontSize,
            lineHeight: Math.ceil(fontSize * 1.2),
            letterSpacing: letters.length > 1 ? -fontSize * 0.02 : 0,
            textAlign: 'center',
            includeFontPadding: false,
          }}
        >
          {letters}
        </Text>
      )}
      {image && svg ? (
        <View style={{ position: 'absolute', inset: 0 }}>
          <SvgXml xml={svg} width={size} height={size} onError={() => setFailed(src)} />
        </View>
      ) : image ? (
        <Image
          source={{ uri: src }}
          resizeMode="contain"
          style={{ position: 'absolute', width: size, height: size, opacity: ready ? 1 : 0 }}
          onLoad={() => {
            markPainted(src)
            setLoaded(src)
          }}
          onError={() => setFailed(src)}
        />
      ) : null}
    </View>
  )
}
