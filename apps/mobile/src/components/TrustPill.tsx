import { View } from 'react-native'
import { TRUST_LABEL, type PluginTrust } from '@ramu/shared/plugins'
import { ShieldCheck, Sparkles, TriangleAlert, Wrench } from '../icons'
import { useSay } from '../i18n'
import { ROW_FONT_LIMIT, font, radius, useTheme } from '../theme'
import { T, toneColor, toneWash, type Tone } from './ui'

const LOOK: Record<PluginTrust, { icon: typeof Sparkles; tone: Tone }> = {
  official: { icon: Sparkles, tone: 'accent' },
  verified: { icon: ShieldCheck, tone: 'ok' },
  community: { icon: TriangleAlert, tone: 'need' },
  development: { icon: Wrench, tone: 'text2' },
}

/** How far to trust a plugin, the same words and colour as the desktop's badge. */
export function TrustPill({ trust }: { trust: PluginTrust }) {
  const say = useSay()
  const { c } = useTheme()
  const { icon: Glyph, tone } = LOOK[trust]
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: radius.full,
        backgroundColor: toneWash(c, tone),
      }}
    >
      <Glyph size={11} color={toneColor(c, tone)} />
      <T size={font.micro} weight="600" tone={tone} numberOfLines={1} maxFontSizeMultiplier={ROW_FONT_LIMIT}>
        {say(TRUST_LABEL[trust].title)}
      </T>
    </View>
  )
}
