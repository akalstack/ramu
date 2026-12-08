import { useRef, useState } from 'react'
import { Button } from '@/components/desktop-button'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { StepSlider } from '@/components/step-slider'
import type { RamuTheme } from '@ramu/shared/theme'
import {
  DEFAULT_BACKDROP,
  MAX_BLUR,
  MAX_DIM,
  MIN_PANEL,
  readableBackdrop,
  type BackdropForm,
  type BackdropPanel,
  type ThemeBackdrop,
} from '@ramu/shared/themeBackdrop'
import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { t } from '../i18n'
import { canSeeThrough, keepBackdropImage, preparePicture, useBackdropImage } from './backdrop'

type Source = 'none' | 'image' | 'window'

const PANELS: { panel: BackdropPanel; label: string }[] = [
  { panel: 'sidebar', label: 'Window and sidebar' },
  { panel: 'canvas', label: 'Main surface' },
  { panel: 'code', label: 'Code and terminal' },
]

function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  format: (value: number) => string
  onChange: (value: number) => void
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-caption text-muted-foreground">
        <span>{t(label)}</span>
        <span>{format(value)}</span>
      </div>
      <StepSlider
        value={value}
        min={min}
        max={max}
        step={step}
        thumbLabel={t(label)}
        valueText={format(value)}
        onValueChange={(next) => onChange(Array.isArray(next) ? next[0]! : next)}
      />
    </div>
  )
}

const panelsKey = (backdrop: ThemeBackdrop) => JSON.stringify(backdrop.panels)
const percent = (value: number) => `${Math.round(value * 100)}%`

/**
 * A theme's background for one form factor. Every change passes through the readability guard, so a panel slider stops
 * where text would become hard to read and says so, instead of letting an unreadable theme be made.
 */
export function BackgroundEditor({ draft, onChange }: { draft: RamuTheme; onChange: (next: RamuTheme) => void }) {
  const [form, setForm] = useState<BackdropForm>('desktop')
  const [busy, setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const backdrop = draft.backgrounds?.[form]
  const source: Source = backdrop?.source ?? 'none'
  const preview = useBackdropImage(backdrop?.image)
  const [raised, setRaised] = useState(false)

  const write = (next: ThemeBackdrop | undefined) => {
    // Kept as chosen; each appearance is drawn only as solid as its own colors need.
    setRaised(!!next && panelsKey(next) !== panelsKey(readableBackdrop(next, draft.light, draft.dark)))
    const backgrounds = { ...draft.backgrounds, [form]: next }
    if (!next) delete backgrounds[form]
    const theme: RamuTheme = { ...draft, backgrounds }
    if (!Object.keys(backgrounds).length) delete theme.backgrounds
    onChange(theme)
  }
  const change = (patch: Partial<ThemeBackdrop>) => backdrop && write({ ...backdrop, ...patch })

  const choosePicture = async (file: File) => {
    setBusy(true)
    try {
      const { dataUrl, tones } = await preparePicture(file)
      const image = await keepBackdropImage(dataUrl)
      write({ ...(backdrop?.source === 'image' ? backdrop : DEFAULT_BACKDROP), source: 'image', image, tones })
    } catch (error) {
      notifyError(t(errorText(error)), t('Background'))
    } finally {
      setBusy(false)
    }
  }
  const setSource = (next: Source) => {
    if (next === 'none') return write(undefined)
    if (next === 'window') return write({ ...DEFAULT_BACKDROP, ...backdrop, source: 'window', image: undefined })
    // A picture source needs a picture: reuse the other form factor's, or ask for one.
    const other = draft.backgrounds?.[form === 'desktop' ? 'phone' : 'desktop']
    if (other?.source === 'image' && other.image)
      return write({ ...DEFAULT_BACKDROP, ...backdrop, source: 'image', image: other.image, tones: other.tones })
    picker.current?.click()
  }

  return (
    <section className="mb-3 flex flex-col gap-2">
      <h4 className="m-0 text-muted-foreground text-caption font-semibold">{t('Background')}</h4>
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          size="sm"
          aria-label={t('Background for')}
          value={[form]}
          onValueChange={(values) => {
            if (values[0] === 'desktop' || values[0] === 'phone') setForm(values[0])
          }}
        >
          <SegmentedItem value="desktop">{t('Desktop')}</SegmentedItem>
          <SegmentedItem value="phone">{t('Phone')}</SegmentedItem>
        </SegmentedControl>
        <SegmentedControl
          size="sm"
          aria-label={t('Background')}
          value={[source]}
          onValueChange={(values) => {
            const next = values[0]
            if (next === 'none' || next === 'image' || next === 'window') setSource(next)
          }}
        >
          <SegmentedItem value="none">{t('None')}</SegmentedItem>
          <SegmentedItem value="image">{t('Picture')}</SegmentedItem>
          {form === 'desktop' && canSeeThrough() && (
            <SegmentedItem value="window">{t('See-through window')}</SegmentedItem>
          )}
        </SegmentedControl>
        <input
          ref={picker}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void choosePicture(file)
          }}
        />
        {source === 'image' && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => picker.current?.click()}>
            {busy ? t('Adding…') : t('Choose picture')}
          </Button>
        )}
      </div>
      <p className="m-0 text-caption text-muted-foreground">
        {form === 'phone'
          ? t('The phone shows its own picture, framed for a tall screen.')
          : source === 'window'
            ? t('What is behind the window shows through, blurred. Anyone who sees your screen can see it too.')
            : t('Pictures stay on your devices and travel inside exported theme files.')}
      </p>
      {backdrop && (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-4 gap-y-2">
          {backdrop.source === 'image' && preview && (
            <div
              aria-hidden="true"
              className={`col-span-2 rounded-(--radius-s) bg-no-repeat ${form === 'phone' ? 'h-40 w-20 justify-self-center' : 'h-24'}`}
              style={{
                backgroundImage: `url("${preview}")`,
                backgroundSize: backdrop.fit === 'tile' ? 'auto' : backdrop.fit,
                backgroundRepeat: backdrop.fit === 'tile' ? 'repeat' : 'no-repeat',
                backgroundPosition: `${backdrop.focus[0] * 100}% ${backdrop.focus[1] * 100}%`,
              }}
            />
          )}
          {backdrop.source === 'image' && (
            <>
              <SegmentedControl
                size="sm"
                className="col-span-2 justify-self-start"
                aria-label={t('Fit')}
                value={[backdrop.fit]}
                onValueChange={(values) => {
                  const fit = values[0]
                  if (fit === 'cover' || fit === 'contain' || fit === 'tile') change({ fit })
                }}
              >
                <SegmentedItem value="cover">{t('Fill')}</SegmentedItem>
                <SegmentedItem value="contain">{t('Fit')}</SegmentedItem>
                <SegmentedItem value="tile">{t('Tile')}</SegmentedItem>
              </SegmentedControl>
              <Slider
                label="Focus left to right"
                value={backdrop.focus[0]}
                min={0}
                max={1}
                step={0.05}
                format={percent}
                onChange={(x) => change({ focus: [x, backdrop.focus[1]] })}
              />
              <Slider
                label="Focus top to bottom"
                value={backdrop.focus[1]}
                min={0}
                max={1}
                step={0.05}
                format={percent}
                onChange={(y) => change({ focus: [backdrop.focus[0], y] })}
              />
              <Slider
                label="Blur"
                value={backdrop.blur}
                min={0}
                max={MAX_BLUR}
                step={1}
                format={(value) => `${value}px`}
                onChange={(blur) => change({ blur })}
              />
            </>
          )}
          <Slider
            label="Darken"
            value={backdrop.dim}
            min={0}
            max={MAX_DIM}
            step={0.05}
            format={percent}
            onChange={(dim) => change({ dim })}
          />
          {PANELS.map(({ panel, label }) => (
            <Slider
              key={panel}
              label={label}
              value={backdrop.panels[panel]}
              min={MIN_PANEL}
              max={1}
              step={0.05}
              format={(value) => `${t('Solid')} ${percent(value)}`}
              onChange={(value) => change({ panels: { ...backdrop.panels, [panel]: value } })}
            />
          ))}
          {raised && (
            <p className="col-span-2 m-0 text-caption text-muted-foreground" role="status">
              {t('Some panels stay more solid so text remains readable over this background.')}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
