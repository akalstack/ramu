import { useState } from 'react'
import { choosesSpeed } from '@ramu/shared/providers/routing'
import type { AgentModel, AgentSettings } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { StepSlider } from '@/components/step-slider'
import { Zap } from '@/icons'
import { t, useLanguage } from '../i18n'
import { effortDisplayName } from './ModelSets'

/**
 * The chosen model's effort in one row that is always there: the level's name on the left and its levels on a slider of
 * one width on the right, so neither a longer name nor another model moves it. A model without levels says so in the same
 * height, so nothing under the list moves while models are compared. Changing it applies at once.
 */
export function EffortRow({
  settings,
  model,
  disabled = false,
  onChange,
}: {
  settings: AgentSettings
  model: AgentModel | undefined
  disabled?: boolean
  onChange: (settings: AgentSettings) => void
}) {
  useLanguage()
  // While the slider is held the row names the level under the thumb; it is chosen when it is let go.
  const [held, setHeld] = useState<number | null>(null)
  const efforts = model?.efforts ?? []
  const chosen = settings.effort ?? model?.defaultEffort ?? null
  const index = held ?? (chosen ? efforts.indexOf(chosen) : -1)
  const level = efforts[index] ?? null
  // A model that is not on the list yet still runs at its own effort, which the row names without offering others.
  const shown = level ?? (model ? null : settings.effort)
  const name = shown ? effortDisplayName(shown, settings.provider) : t('Default')
  const speeds = choosesSpeed(settings.provider, model)
  const fast = speeds && settings.serviceTier === 'fast'
  return (
    <div
      role="group"
      aria-label={t('Effort')}
      data-effort-row
      className="flex h-11 flex-none items-center gap-3 border-t border-(--line) px-3 text-control"
    >
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="flex-none text-muted-foreground">{t('Effort')}</span>
        {model && efforts.length === 0 ? (
          <span className="truncate text-muted-foreground">{t('No effort setting')}</span>
        ) : (
          <span className="truncate" title={name}>
            {name}
          </span>
        )}
      </span>
      {/* First in the tab order, so Tab goes from the list to the effort, and drawn last, so it keeps its place whether or
          not the model also has the fast mode button. */}
      {efforts.length > 1 && (
        <StepSlider
          compact
          className="order-1 flex-none data-horizontal:w-36"
          thumbLabel={t('Reasoning effort level')}
          valueText={name}
          min={0}
          max={efforts.length - 1}
          step={1}
          value={Math.max(0, index)}
          disabled={disabled}
          onKeyDown={(event) => {
            // Escape still closes the menu; the arrows are the slider's.
            if (event.key !== 'Escape') event.stopPropagation()
          }}
          onValueChange={(next) => setHeld(next)}
          onValueCommitted={(next) => {
            setHeld(null)
            const effort = efforts[next]
            if (effort) onChange({ ...settings, effort })
          }}
        />
      )}
      {speeds && (
        <Button
          variant="ghost"
          size="icon-sm"
          className={`flex-none ${fast ? 'text-brand' : 'text-muted-foreground'}`}
          disabled={disabled}
          aria-label={t('Fast mode')}
          aria-pressed={fast}
          title={
            fast
              ? t('Fast mode on · Higher usage · Apply on send')
              : t('Enable Fast mode · Higher usage · Apply on send')
          }
          onClick={() => onChange({ ...settings, serviceTier: fast ? 'standard' : 'fast' })}
        >
          <Zap size={15} />
        </Button>
      )}
    </div>
  )
}
