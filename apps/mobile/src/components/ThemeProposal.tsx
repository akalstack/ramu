import { useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { translate } from '@ramu/shared/i18n'
import { parseTheme, type RamuTheme, type ThemeAssetSources, type ThemeImages } from '@ramu/shared/theme'
import { useStore } from '../runtime/store'
import { font, radius, space, useTheme } from '../theme'
import { keepCarriedPictures, withPhoneTones } from '../theme/pictures'
import { T } from './ui'
import { Palette } from '../icons'
import { CardAction, CardActions, CardBody, CardHeader, TranscriptCard } from './TranscriptCard'

const SWATCHES = ['window', 'canvas', 'raised', 'primary', 'accent', 'ok', 'warn', 'bad'] as const

/**
 * A theme an agent drafted in this thread. A card that arrives while the thread is open previews at once, so refining
 * it is a conversation: reply and the next draft takes its place. Only the person's own Keep changes the theme for good;
 * Revert, leaving the thread or waiting restores the previous look.
 */
export function ThemeProposal({
  theme,
  assets,
  computerId,
  fresh,
}: {
  theme: RamuTheme
  assets?: ThemeAssetSources
  computerId: string
  /** Arrived while the thread was open: preview it straight away. */
  fresh: boolean
}) {
  const store = useStore()
  const { c, scheme, trial, tryTheme, keepTheme } = useTheme()
  const router = useRouter()
  const t = (key: string) => translate(store.language, key)
  const parsed = useMemo(() => parseTheme(theme), [theme])
  const [ready, setReady] = useState<RamuTheme | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const previewing = !!ready && trial === ready
  const previewingRef = useRef(false)
  previewingRef.current = previewing
  const revertRef = useRef(tryTheme)
  revertRef.current = tryTheme

  /** The draft with its pictures fetched from the host and kept on this phone. */
  const prepare = async (): Promise<RamuTheme | null> => {
    if (!parsed.ok) return null
    if (ready) return ready
    setBusy(true)
    try {
      const images: ThemeImages = {}
      for (const [id, source] of Object.entries(assets ?? {})) {
        const data =
          'data' in source ? source.data : await store.invoke(computerId, 'attachments.preview', source.attachment)
        if (data) images[id] = data
      }
      const prepared = await withPhoneTones(keepCarriedPictures(parsed.theme, images))
      setReady(prepared)
      return prepared
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error))
      return null
    } finally {
      setBusy(false)
    }
  }
  const preview = async () => {
    const prepared = await prepare()
    if (prepared) tryTheme(prepared)
  }

  useEffect(() => {
    if (fresh) void preview()
    // Leaving the thread ends a preview this card started, so a draft never stays applied by accident.
    return () => {
      if (previewingRef.current) revertRef.current(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per card, when it first appears
  }, [])

  if (!parsed.ok) return null
  const variant = parsed.theme[scheme]
  const extras = [parsed.theme.backgrounds?.phone && t('Background'), parsed.theme.icons && t('Icons')].filter(Boolean)
  return (
    <TranscriptCard label={parsed.theme.name}>
      <CardHeader icon={<Palette size={16} color={c.text2} />} title={parsed.theme.name} />
      <CardBody>
        <View style={{ paddingLeft: 16 + space.s, gap: space.s }}>
          <View style={{ flexDirection: 'row', gap: 4 }} accessibilityElementsHidden importantForAccessibility="no">
            {SWATCHES.map((role) => (
              <View
                key={role}
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: radius.xs,
                  backgroundColor: variant.colors[role],
                  borderWidth: 1,
                  borderColor: c.line2,
                }}
              />
            ))}
          </View>
          {extras.length ? (
            <T size={font.caption} tone="text2">
              {extras.join(' · ')}
            </T>
          ) : null}
          <T size={font.caption} tone={notice ? 'bad' : 'text2'} accessibilityLiveRegion="polite">
            {notice ||
              (previewing
                ? t('Previewing on the whole app. Reply to change it.')
                : t('Drafted by the agent. Nothing changes until you keep it.'))}
          </T>
        </View>
      </CardBody>
      {previewing ? (
        <CardActions align="end">
          <CardAction label={t('Revert')} onPress={() => tryTheme(null)} />
          <CardAction
            label={t('Keep theme')}
            primary
            onPress={() => {
              const issues = keepTheme(ready)
              setNotice(issues.map((issue) => issue.message).join(' '))
            }}
          />
        </CardActions>
      ) : (
        <CardActions align="end">
          <CardAction
            label={t('Themes')}
            onPress={() => router.push({ pathname: '/settings/[section]', params: { section: 'appearance' } })}
          />
          <CardAction
            label={busy ? t('Preparing…') : t('Preview theme')}
            primary
            busy={busy}
            onPress={() => void preview()}
          />
        </CardActions>
      )}
    </TranscriptCard>
  )
}
