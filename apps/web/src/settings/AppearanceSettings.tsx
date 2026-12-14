import { SettingsLabel, SettingsRow, SettingsTitle } from '@/components/settings-row'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import type { AppPreferences } from '@ramu/shared/types'
import { t, useLanguage } from '../i18n'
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
import { CurrencyRow } from '../usage/currency'
import { openOn, setOpenOn, type OpenOn } from '../openOn'
import { SETTINGS_FORM_CLASS, sizeOptions } from './constants'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { ToggleRow, type DraftProps } from './ToggleRow'
import { Switch } from '@/components/ui/switch'
import { setToolCallDisplay, useToolCallDisplay } from '../chat/toolCallDisplay'
import { setThreadCostShown, useThreadCostShown } from '../usage/threadCostDisplay'

/** Ramu Default's primary colours, each with the dot its choice and the preview show. */
const ACCENTS: { value: AppPreferences['accent']; label: string; color: string }[] = [
  { value: 'blue', label: 'Blue', color: '#0a84ff' },
  { value: 'violet', label: 'Violet', color: '#5b47e6' },
  { value: 'teal', label: 'Teal', color: '#087f7b' },
]

function AccentSwatch({ accent, size = 10 }: { accent: AppPreferences['accent']; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="accent-swatch flex-none rounded-full"
      style={{ width: size, height: size, background: ACCENTS.find((entry) => entry.value === accent)?.color }}
    />
  )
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
  const toolCalls = useToolCallDisplay()
  const [stagedToolCalls, stageToolCalls] = useStagedValue('toolCalls', toolCalls, setToolCallDisplay)
  const [stagedThreadCost, stageThreadCost] = useStagedValue('threadCost', useThreadCostShown(), setThreadCostShown)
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
  return (
    <div className={SETTINGS_FORM_CLASS}>
      <SettingsRow setting="language">
        <SettingsLabel title={t('Language')} help={t('Choose the language Ramu uses.')} />
        <Dropdown
          label={t('App language')}
          value={draft.language}
          options={[
            { value: 'system', label: t('Follow system') },
            { value: 'id', label: 'Bahasa Indonesia' },
            { value: 'en', label: 'English' },
          ]}
          onChange={(value) => onChange({ ...draft, language: value as AppPreferences['language'] })}
        />
      </SettingsRow>
      <SettingsRow setting="nickname">
        <SettingsLabel
          title={t('Preferred nickname')}
          help={t('What Ramu calls you in chats and replies. Leave empty to use your full name.')}
        />
        <Input
          maxLength={40}
          value={draft.nickname}
          aria-label={t('Preferred nickname')}
          placeholder={t('For example: Andi')}
          onChange={(event) => onChange({ ...draft, nickname: event.target.value })}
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
            { value: 'threads', label: t('Work') },
          ]}
          onChange={(value) => stageOpenOn(value as OpenOn)}
        />
      </SettingsRow>
      <CurrencyRow />
      <SettingsRow>
        <SettingsLabel
          title={t('Show cost on threads')}
          help={t(
            'Shows what each thread used so far in its header. The Cost page shows costs either way. Saved on this device only.',
          )}
        />
        <Switch aria-label={t('Show cost on threads')} checked={stagedThreadCost} onCheckedChange={stageThreadCost} />
      </SettingsRow>
      <SettingsRow>
        <SettingsLabel
          title={t('Show tool calls')}
          help={t(
            'Turn off to read only the conversation: your messages, the agent’s replies and what needs you. Saved on this device only.',
          )}
        />
        <Switch
          aria-label={t('Show tool calls')}
          checked={stagedToolCalls === 'shown'}
          onCheckedChange={(checked) => stageToolCalls(checked ? 'shown' : 'hidden')}
        />
      </SettingsRow>
      <SettingsRow>
        <SettingsLabel
          title={t('Theme')}
          help={t('Choose light or dark, or follow your device. Saved on this device only.')}
        />
        <SegmentedControl
          aria-label={t('Theme')}
          value={[stagedAppearance]}
          onValueChange={(values) => values[0] && stageAppearance(values[0] as Appearance)}
        >
          <SegmentedItem value="system">{t('Match device')}</SegmentedItem>
          <SegmentedItem value="light">{t('Light')}</SegmentedItem>
          <SegmentedItem value="dark">{t('Dark')}</SegmentedItem>
        </SegmentedControl>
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
        <SegmentedControl
          aria-label={t('Primary color')}
          disabled={current.id !== 'ramu-default'}
          value={[draft.accent]}
          onValueChange={(values) => values[0] && onChange({ ...draft, accent: values[0] as AppPreferences['accent'] })}
        >
          {ACCENTS.map((accent) => (
            <SegmentedItem key={accent.value} value={accent.value}>
              <AccentSwatch accent={accent.value} />
              {t(accent.label)}
            </SegmentedItem>
          ))}
        </SegmentedControl>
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
        <Button variant="outline" onClick={onResetSizes}>
          {sizesReset ? t('Sizes reset') : t('Reset sizes')}
        </Button>
      </SettingsRow>
      <div className="settings-appearance-sample mt-3 flex h-10 items-center gap-2.5 rounded-(--radius-row) bg-(--sunken) px-3 shadow-[inset_0_0_0_1px_var(--line)]">
        <AccentSwatch accent={draft.accent} size={14} />
        <span>{t('Project workspace')}</span>
        <span className="min-w-0 truncate text-(--text-3)">{t('Preview of your primary accent')}</span>
      </div>
    </div>
  )
}
