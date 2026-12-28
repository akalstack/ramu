import { useState, type CSSProperties } from 'react'
import { choosesSpeed } from '@ramu/shared/providers/routing'
import type { AgentModel, AgentSettings } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { StepSlider } from '@/components/step-slider'
import { Zap } from '@/icons'
import { t, useLanguage } from '../i18n'
import { effortDisplayName } from './ModelSets'

/**
 * The chosen model's effort in one row that is always there: its levels on a slider, which fits the longest set of them
 * in any language, and the level's name. A model without levels says so in the same height, so nothing under the list
 * moves while models are compared. Changing it applies at once.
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
  const name = level ? effortDisplayName(level, settings.provider) : t('Default')
  const fraction = efforts.length > 1 && index >= 0 ? index / (efforts.length - 1) : 0
  const speeds = choosesSpeed(settings.provider, model)
  const fast = speeds && settings.serviceTier === 'fast'
  return (
    <div
      role="group"
      aria-label={t('Effort')}
      data-effort-row
      className="flex h-11 flex-none items-center gap-3 border-t border-(--line) px-3 text-control"
    >
      <span className="flex-none text-muted-foreground">{t('Effort')}</span>
      {efforts.length === 0 ? (
        <span className="min-w-0 flex-1 truncate text-right text-muted-foreground">{t('No effort setting')}</span>
      ) : (
        <>
          <div
            className="model-bar-track [&_input]:relative [&_input]:z-1 [&_input]:block [&_input]:[appearance:none] [&_input]:w-full [&_input]:h-[18px] [&_input]:p-0 [&_input]:m-0 [&_input]:[border:0] [&_input]:bg-transparent [&_input]:cursor-default [&_input::-webkit-slider-runnable-track]:h-[18px] [&_input::-webkit-slider-runnable-track]:bg-transparent [&_input::-webkit-slider-thumb]:[appearance:none] [&_input::-webkit-slider-thumb]:w-6 [&_input::-webkit-slider-thumb]:h-6 [&_input::-webkit-slider-thumb]:mt-[-3px] [&_input::-webkit-slider-thumb]:rounded-full [&_input::-webkit-slider-thumb]:[background:var(--text)] [&_input::-webkit-slider-thumb]:[border:1px_solid_rgba(0,0,0,.12)] [&_input::-webkit-slider-thumb]:[box-shadow:0_1px_3px_rgba(0,0,0,.2)] [&_[data-slot='slider']]:relative [&_[data-slot='slider']]:h-8 [&_[data-slot='slider']]:z-2 [&_[data-slot='slider-track']]:h-8 [&_[data-slot='slider-track']]:bg-transparent [&_[data-slot='slider-range']]:bg-transparent [&_[data-slot='slider-thumb']]:w-7 [&_[data-slot='slider-thumb']]:h-7 [&_[data-slot='slider-thumb']]:[background:#fff] [&_[data-slot='slider-thumb']]:[border:0] [&_[data-slot='slider-thumb']]:[box-shadow:0_1px_4px_rgba(0,_0,_0,_0.45),_0_0_0_1px_rgba(0,_0,_0,_0.08)] [&_[data-slot='slider-thumb']]:[transition:inset-inline-start_160ms_var(--ease)] [&::before]:[content:''] [&::before]:absolute [&::before]:left-0 [&::before]:top-[3px] [&::before]:h-[26px] [&::before]:rounded-full [&::before]:right-0 [&::before]:[background:rgb(var(--ink)_/_0.12)] [&::after]:[content:''] [&::after]:absolute [&::after]:left-0 [&::after]:top-[3px] [&::after]:h-[26px] [&::after]:rounded-full [&::after]:w-[var(--bar-fill)] [&::after]:[background:var(--primary)] [&::after]:[transition:width_160ms_var(--ease)] [&_[data-slot='slider-thumb']:focus-visible]:[outline:2px_solid_var(--line-2)] [&_[data-slot='slider-thumb']:focus-visible]:[outline-offset:2px] [&_[data-slot='slider']:not([data-slider-ready])_[data-slot='slider-thumb']]:[transition:none] relative h-8 min-w-0 flex-1 [border-radius:0] bg-transparent [box-shadow:none]"
            style={{ '--bar-fill': `calc(${fraction * 100}% + ${14 - 28 * fraction}px)` } as CSSProperties}
          >
            <div
              className="model-bar-dots [&_span]:rounded-full [&_span]:w-1 [&_span]:h-1 [&_span]:[background:rgb(var(--ink)_/_0.5)] [&_span.unavailable]:[opacity:0.25] absolute flex items-center justify-between pointer-events-none inset-[0_14px] z-1"
              aria-hidden="true"
            >
              {efforts.map((effort) => (
                <span key={effort} />
              ))}
            </div>
            <StepSlider
              thumbLabel={t('Reasoning effort level')}
              valueText={name}
              min={0}
              max={Math.max(1, efforts.length - 1)}
              step={1}
              value={Math.max(0, index)}
              disabled={disabled || efforts.length < 2}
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
          </div>
          <span className="w-20 flex-none truncate text-right font-medium" title={name}>
            {name}
          </span>
        </>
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
