import { useEffect, useMemo, useRef, useState } from 'react'
import { parseTheme, type RamuTheme, type ThemeAssetSources, type ThemeImages } from '@ramu/shared/theme'
import { Button } from '@/components/desktop-button'
import { ThemeRecoveryButton } from '@/components/theme-recovery-button'
import { Palette } from '@/icons'
import { CardActions, CardBody, CardHeader, TranscriptCard } from '../chat/TranscriptCard'
import { resolvedAppearance } from '../appearance'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { useHost } from '../workspace/HostProvider'
import { ThemePreview } from './ThemePreview'
import { ThemeEditor } from './ThemeEditor'
import { keepImportedPictures } from './backdrop'
import { endTrial, keepTheme, startTrial, useEffectiveTheme } from './themes'

/**
 * A theme an agent drafted in a thread. A card that arrives while the thread is open is previewed at once on the whole
 * app, so refining it is a conversation; only the person's own Keep changes the theme, and leaving the thread or
 * Revert restores the previous look. Edit opens the same draft in the editor for fine-tuning by hand.
 */
export function ThemeCard({
  theme,
  assets,
  fresh = false,
}: {
  theme: RamuTheme
  assets?: ThemeAssetSources
  /** Arrived while the thread was open: preview it straight away. */
  fresh?: boolean
}) {
  const host = useHost()
  const parsed = useMemo(() => parseTheme(theme), [theme])
  const [ready, setReady] = useState<RamuTheme | null>(null)
  // Previewing while the app shows exactly this card's draft: a newer card or a kept theme ends it here too.
  const shown = useEffectiveTheme()
  const previewing = !!ready && shown === ready
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const previewingRef = useRef(false)
  previewingRef.current = previewing

  /** The draft with its pictures kept on this device and its backgrounds sampled here. */
  const prepare = async (): Promise<RamuTheme | null> => {
    if (!parsed.ok) return null
    if (ready) return ready
    setBusy(true)
    try {
      const images: ThemeImages = {}
      for (const [id, source] of Object.entries(assets ?? {})) {
        const data = 'data' in source ? source.data : await host.invoke('attachments.preview', source.attachment)
        if (data) images[id] = data
      }
      const prepared = await keepImportedPictures(parsed.theme, images)
      setReady(prepared)
      return prepared
    } catch (error) {
      notifyError(errorText(error), t('Theme'))
      return null
    } finally {
      setBusy(false)
    }
  }
  const preview = async () => {
    const prepared = await prepare()
    if (!prepared) return
    startTrial(prepared)
  }
  const revert = () => {
    if (previewingRef.current) endTrial()
  }
  const keep = async () => {
    const prepared = await prepare()
    if (!prepared) return
    const issues = keepTheme(prepared)
    if (issues.length) notifyError(issues.map((issue) => issue.message).join(' '), t('Theme'))
  }

  useEffect(() => {
    if (fresh) void preview()
    // Leaving the thread ends a preview this card started, so a draft never stays applied by accident.
    return () => {
      if (previewingRef.current) endTrial()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per card, when it first appears
  }, [])

  if (!parsed.ok) return null
  const appearance = resolvedAppearance()
  const extras = [
    parsed.theme.backgrounds && t('Background'),
    parsed.theme.style && t('Fonts and icons'),
    parsed.theme.icons && t('{0} icons', { 0: Object.keys(parsed.theme.icons).length }),
  ].filter(Boolean)
  return (
    <TranscriptCard label={parsed.theme.name}>
      <CardHeader icon={<Palette />} title={parsed.theme.name} />
      <CardBody>
        <div className="flex min-w-0 flex-col gap-2 pl-6">
          <div className="max-w-[420px]">
            <ThemePreview variant={parsed.theme[appearance]} appearance={appearance} compact />
          </div>
          {extras.length > 0 && <p className="m-0 text-caption text-muted-foreground">{extras.join(' · ')}</p>}
          {previewing ? (
            <div
              className="theme-recovery-bar flex items-center justify-end gap-2 rounded-(--radius-s) p-2"
              role="group"
              aria-label={t('Try this theme')}
            >
              <span className="flex-1 text-caption">{t('Previewing on the whole app. Reply to change it.')}</span>
              <ThemeRecoveryButton onClick={revert}>{t('Revert')}</ThemeRecoveryButton>
              <ThemeRecoveryButton onClick={() => setEditing(true)}>{t('Edit')}</ThemeRecoveryButton>
              <ThemeRecoveryButton variant="solid" onClick={() => void keep()}>
                {t('Keep theme')}
              </ThemeRecoveryButton>
            </div>
          ) : (
            <p className="m-0 text-caption text-muted-foreground">
              {t('Drafted by the agent. Nothing changes until you keep it.')}
            </p>
          )}
        </div>
      </CardBody>
      {!previewing && (
        <CardActions align="end">
          <Button variant="secondary" size="xs" disabled={busy} onClick={() => void preview()}>
            {busy ? t('Preparing…') : t('Preview theme')}
          </Button>
        </CardActions>
      )}
      {editing && ready && <ThemeEditor imported={ready} onClose={() => setEditing(false)} />}
    </TranscriptCard>
  )
}
