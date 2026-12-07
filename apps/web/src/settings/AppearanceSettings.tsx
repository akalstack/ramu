import { SettingsLabel, SettingsRow, SettingsTitle } from '@/components/settings-row'
import { Button } from '@/components/desktop-button'
import type { AppPreferences } from '@ramu/shared/types'
import { languagePacks, t, useLanguage } from '../i18n'
import { PasteTheme, ThemeEditor } from '../theme/ThemeEditor'
import { keepImportedPictures } from '../theme/backdrop'
import { selectTheme, themeLibrary, useSelectedTheme } from '../theme/themes'
import { ThemeGallery } from '../theme/ThemeGallery'
import { useEffect, useRef, useState } from 'react'
import { importThemeBytes, importThemeFile, themeDigest, type RamuTheme } from '@ramu/shared/theme'
import { notifyError } from '../chat/Notifications'
import { useStagedValue } from './stagedChanges'
import { previewAppearance, setAppearance, useAppearance, type Appearance } from '../appearance'
import { Dropdown } from '../Menu'
import { openOn, setOpenOn, type OpenOn } from '../openOn'
import { SECONDARY_BUTTON_CLASS, SETTINGS_FORM_CLASS, sizeOptions } from './constants'
import { ToggleRow, type DraftProps } from './ToggleRow'

/** A language's name in itself, such as Français for fr; the code when the system has no name for it. */
function languageName(code: string) {
  try {
    const name = new Intl.DisplayNames([code], { type: 'language' }).of(code)
    return name ? name.charAt(0).toLocaleUpperCase(code) + name.slice(1) : code
  } catch {
    return code
  }
}

export function AppearanceSettings({
  draft,
  onChange,
  busy,
  sizesReset,
  onResetSizes,
}: DraftProps & { sizesReset: boolean; onResetSizes: () => void }) {
  const toggleProps = { draft, onChange, busy }
  const appearance = useAppearance()
  const [stagedAppearance, stageAppearance] = useStagedValue('appearance', appearance, setAppearance)
  const [stagedOpenOn, stageOpenOn] = useStagedValue('openOn', openOn(), setOpenOn)
  useEffect(
    () => previewAppearance(stagedAppearance === appearance ? null : stagedAppearance),
    [stagedAppearance, appearance],
  )
  const [opened, setOpened] = useState<{ theme: RamuTheme; notice?: string } | null>(null)
  const [pasting, setPasting] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  /** Previews a shared theme. The same theme again is reused; a changed copy of an installed id becomes its own theme. */
  const openImported = async (content: string | Uint8Array) => {
    const result = typeof content === 'string' ? await importThemeFile(content) : await importThemeBytes(content)
    if (!result.ok) {
      notifyError(t(result.error), t('Import theme'))
      return false
    }
    const same = themeLibrary().find((theme) => theme.id === result.theme.id)
    if (same && (await themeDigest(same)) === result.digest) {
      selectTheme(same.id)
      return true
    }
    const theme = await keepImportedPictures(
      same ? { ...result.theme, id: `${result.theme.id}-${Date.now().toString(36)}` } : result.theme,
      result.images,
    )
    const notice = result.edited
      ? t('The colors in this file were changed after it was exported.')
      : result.issues.length
        ? t('Some colors are hard to read. Adjust them before keeping this theme.')
        : undefined
    setOpened({ theme, notice })
    return true
  }
  const current = useSelectedTheme()
  useLanguage()
  // Languages the host's plugins add, by their own name for themselves. A chosen one whose plugin is gone still shows
  // as chosen, in English meanwhile, until another is picked.
  const offered = languagePacks()
  const packs = [
    ...offered.map((pack) => ({
      code: pack.code,
      label: t('{name} · from the {plugin} plugin', { name: languageName(pack.code), plugin: pack.plugin }),
    })),
    ...(draft.languagePack && !offered.some((pack) => pack.code === draft.languagePack)
      ? [
          {
            code: draft.languagePack,
            label: t('{name} · plugin not installed', { name: languageName(draft.languagePack) }),
          },
        ]
      : []),
  ]
  return (
    <div className={SETTINGS_FORM_CLASS}>
      <SettingsRow setting="language">
        <SettingsLabel title={t('Language')} help={t('Choose the language Ramu uses.')} />
        <Dropdown
          label={t('App language')}
          value={draft.languagePack ? `pack:${draft.languagePack}` : draft.language}
          options={[
            { value: 'system', label: t('Follow system') },
            { value: 'id', label: 'Bahasa Indonesia' },
            { value: 'en', label: 'English' },
            ...packs.map((pack) => ({ value: `pack:${pack.code}`, label: pack.label })),
          ]}
          onChange={(value) =>
            onChange(
              value.startsWith('pack:')
                ? { ...draft, language: 'en', languagePack: value.slice('pack:'.length) }
                : { ...draft, language: value as AppPreferences['language'], languagePack: null },
            )
          }
        />
      </SettingsRow>
      <SettingsRow>
        <SettingsLabel
          title={t('Open Ramu on')}
          help={t('Choose what Ramu shows when it starts. Saved on this device only.')}
        />
        <Dropdown
          label={t('Open Ramu on')}
          value={stagedOpenOn}
          options={[
            { value: 'last', label: t('Where you left off') },
            { value: 'ramu', label: t('Ramu’s chat') },
            { value: 'threads', label: t('Threads') },
          ]}
          onChange={(value) => stageOpenOn(value as OpenOn)}
        />
      </SettingsRow>
      <SettingsRow>
        <SettingsLabel
          title={t('Theme')}
          help={t('Choose light or dark, or follow your device. Saved on this device only.')}
        />
        <Dropdown
          label={t('Theme')}
          value={stagedAppearance}
          options={[
            { value: 'system', label: t('Match device') },
            { value: 'light', label: t('Light') },
            { value: 'dark', label: t('Dark') },
          ]}
          onChange={(value) => stageAppearance(value as Appearance)}
        />
      </SettingsRow>
      <ThemeGallery
        editing={!!opened}
        onEdit={(theme) => setOpened({ theme })}
        onImportFile={() => fileInput.current?.click()}
        onPaste={() => setPasting(true)}
      />
      {pasting && <PasteTheme onClose={() => setPasting(false)} onPreview={openImported} />}
      {opened && <ThemeEditor imported={opened.theme} notice={opened.notice} onClose={() => setOpened(null)} />}
      <input
        ref={fileInput}
        type="file"
        accept=".json,.ramu-theme,application/json,application/zip"
        hidden
        onChange={async (event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) await openImported(new Uint8Array(await file.arrayBuffer()))
        }}
      />
      <SettingsRow setting="accent">
        <SettingsLabel
          title={t('Primary color')}
          help={
            current.id === 'ramu-default'
              ? t('Used for primary actions, activity, and links.')
              : t('Set by your color theme. Choose Ramu Default to use this.')
          }
        />
        <Dropdown
          label={t('Primary color')}
          disabled={current.id !== 'ramu-default'}
          value={draft.accent}
          options={[
            { value: 'blue', label: t('Blue') },
            { value: 'violet', label: t('Violet') },
            { value: 'teal', label: t('Teal') },
          ]}
          onChange={(accent) => onChange({ ...draft, accent: accent as AppPreferences['accent'] })}
        />
      </SettingsRow>
      <SettingsRow setting="fontFamily">
        <SettingsLabel title={t('Interface font')} help={t('Choose the font used throughout Ramu.')} />
        <Dropdown
          label={t('Interface font')}
          value={draft.fontFamily}
          options={[
            { value: 'theme', label: t('Theme’s font') },
            { value: 'system', label: t('System') },
            { value: 'geist', label: 'Geist' },
          ]}
          onChange={(fontFamily) => onChange({ ...draft, fontFamily: fontFamily as AppPreferences['fontFamily'] })}
        />
      </SettingsRow>
      <SettingsRow setting="fontSize">
        <SettingsTitle>{t('Interface font size')}</SettingsTitle>
        <Dropdown
          label={t('Interface font size')}
          value={String(draft.fontSize)}
          options={sizeOptions(12, 18)}
          onChange={(value) => onChange({ ...draft, fontSize: Number(value) })}
        />
      </SettingsRow>
      <ToggleRow
        {...toggleProps}
        setting="reduceMotion"
        title="Reduce motion"
        description="Turn off interface animations. Your system’s reduced motion setting always applies."
      />
      {/* Font smoothing is a macOS rendering control; other systems draw text the same either way. */}
      {navigator.userAgent.includes('Mac') && (
        <ToggleRow
          {...toggleProps}
          setting="fontSmoothing"
          title="Crisper text"
          description="Use lighter text rendering on macOS."
        />
      )}
      <SettingsRow>
        <SettingsLabel
          title={t('Layout sizes')}
          help={t(
            'Return the sidebar, editor/thread split and terminal height to their default sizes in every workspace.',
          )}
        />
        <Button variant="secondary" className={SECONDARY_BUTTON_CLASS} onClick={onResetSizes}>
          {sizesReset ? t('Sizes reset') : t('Reset sizes')}
        </Button>
      </SettingsRow>
      <div className="settings-appearance-sample flex items-center gap-2.5 p-3.5 [border:1px_solid_transparent] rounded-(--radius-s) flex-wrap mt-4 bg-fill">
        <span
          className={`accent-swatch w-4 h-4 rounded-full accent-${draft.accent} [&.accent-blue]:bg-[#0a84ff] [&.accent-violet]:bg-[#5b47e6] [&.accent-teal]:bg-[#087f7b]`}
        />
        <span>{t('Project workspace')}</span>
        <span className="muted text-muted-foreground">{t('Preview of your primary accent')}</span>
      </div>
    </div>
  )
}
