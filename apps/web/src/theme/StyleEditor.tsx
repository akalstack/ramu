import { useState } from 'react'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { Input } from '@/components/desktop-input'
import type { RamuTheme } from '@ramu/shared/theme'
import { FONT_NAME, canonicalStyle, type ThemeStyle } from '@ramu/shared/themeStyle'
import { t } from '../i18n'
import { useOptionalAppSettings } from '../settings/AppSettings'

function FontField({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string
  value: string | undefined
  placeholder: string
  onChange: (value: string | undefined) => void
}) {
  // A name being typed stays in the field; only a usable family name reaches the theme.
  const [text, setText] = useState<string | null>(null)
  return (
    <label className="flex items-center gap-2 min-h-8">
      <span className="flex-1 min-w-0 truncate">{t(label)}</span>
      <Input
        value={text ?? value ?? ''}
        placeholder={placeholder}
        maxLength={60}
        spellCheck={false}
        className="w-56"
        style={{ fontFamily: value ? `'${value}', inherit` : undefined }}
        onChange={(event) => {
          const next = event.target.value
          setText(next)
          if (!next.trim()) onChange(undefined)
          else if (FONT_NAME.test(next.trim())) onChange(next.trim())
        }}
        onBlur={() => setText(null)}
      />
    </label>
  )
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div className="flex items-center gap-2 min-h-8">
      <span className="flex-1 min-w-0 truncate">{t(label)}</span>
      <SegmentedControl
        size="sm"
        aria-label={t(label)}
        value={[value]}
        onValueChange={(values) => {
          const next = options.find((option) => option.value === values[0])
          if (next) onChange(next.value)
        }}
      >
        {options.map((option) => (
          <SegmentedItem key={option.value} value={option.value}>
            {t(option.label)}
          </SegmentedItem>
        ))}
      </SegmentedControl>
    </div>
  )
}

/** Fonts, icon style and the logo's tint. The logo's shape is fixed; only its color follows the theme. */
export function StyleEditor({ draft, onChange }: { draft: RamuTheme; onChange: (next: RamuTheme) => void }) {
  const fontChoice = useOptionalAppSettings()?.preferences.fontFamily
  const style = draft.style ?? {}
  const write = (patch: Partial<ThemeStyle>) => {
    const next = canonicalStyle({ ...style, ...patch })
    const theme: RamuTheme = { ...draft, style: next }
    if (!next) delete theme.style
    onChange(theme)
  }
  return (
    <section className="mb-3">
      <h4 className="m-0 mb-1 text-muted-foreground text-caption font-semibold">{t('Fonts and icons')}</h4>
      <FontField
        label="Interface font"
        value={style.font}
        placeholder={t('System')}
        onChange={(font) => write({ font })}
      />
      {style.font && fontChoice && fontChoice !== 'theme' && (
        <p className="m-0 mb-1 text-caption text-muted-foreground">
          {t('Your Interface font setting is used instead. Choose “Theme’s font” in Appearance to use this one.')}
        </p>
      )}
      <FontField
        label="Code font"
        value={style.codeFont}
        placeholder="SF Mono"
        onChange={(codeFont) => write({ codeFont })}
      />
      <p className="m-0 mb-1 text-caption text-muted-foreground">
        {t('Type the name of a font installed on this computer. Devices without it use the default.')}
      </p>
      <Choice
        label="Icon lines"
        value={style.iconWeight ?? 'regular'}
        options={[
          { value: 'thin', label: 'Thin' },
          { value: 'regular', label: 'Regular' },
          { value: 'bold', label: 'Bold' },
        ]}
        onChange={(iconWeight) => write({ iconWeight })}
      />
      <Choice
        label="Icon shape"
        value={style.iconShape ?? 'classic'}
        options={[
          { value: 'classic', label: 'Classic' },
          { value: 'soft', label: 'Soft' },
          { value: 'sharp', label: 'Sharp' },
        ]}
        onChange={(iconShape) => write({ iconShape })}
      />
      <Choice
        label="Quiet icons"
        value={style.iconTint ?? 'muted'}
        options={[
          { value: 'muted', label: 'Muted' },
          { value: 'accent', label: 'Accent' },
        ]}
        onChange={(iconTint) => write({ iconTint })}
      />
      <Choice
        label="Logo"
        value={style.logoTint ?? 'text'}
        options={[
          { value: 'text', label: 'Text color' },
          { value: 'accent', label: 'Accent' },
        ]}
        onChange={(logoTint) => write({ logoTint })}
      />
    </section>
  )
}
