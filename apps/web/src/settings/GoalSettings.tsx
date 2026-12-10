import { SettingsAdvanced, SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Input } from '@/components/desktop-input'
import { Dropdown } from '../Menu'
import { Switch } from '@/components/ui/switch'
import { t } from '../i18n'
import { useEffect, useState } from 'react'
import { NATIVE_GOAL_SUPPORT, type GoalPreferences, type NativeGoalChoice } from '@ramu/shared/types'
import { providerName } from '@ramu/shared/providers/providers'

const NATIVE_PROVIDERS = Object.keys(NATIVE_GOAL_SUPPORT) as (keyof typeof NATIVE_GOAL_SUPPORT)[]
/** The limits offered as you type; any whole number from 1 to 1000 works, and an empty field means no limit. */
const TURN_PRESETS = [3, 5, 10, 25, 50, 100]
const MAX_TURNS = 1000

/** Settings → Goals and advisor: how goals start, how far they go on their own, and which loop drives them. */
export function GoalSettings({
  value,
  onChange,
}: {
  value: GoalPreferences
  onChange: (value: GoalPreferences) => void
}) {
  return (
    <div className="settings-form [&_p]:m-[0_0_8px] [&_>_p.muted]:m-[12px_0] [&_>_p.muted]:leading-[1.55] flex flex-col gap-0">
      <SettingsGroupTitle>{t('Goals')}</SettingsGroupTitle>
      <SettingsRow setting="goals.mode">
        <SettingsLabel
          title={t('Automatic goals')}
          help={t('Let the agent set a goal for longer tasks. When off, start one with /goal.')}
        />
        <Switch
          aria-label={t('Automatic goals')}
          checked={value.mode === 'auto'}
          onCheckedChange={(checked) => onChange({ ...value, mode: checked ? 'auto' : 'manual' })}
        />
      </SettingsRow>
      <SettingsRow setting="goals.maxTurns">
        <SettingsLabel
          title={t('Steps a goal can take on its own')}
          help={`${t('How many times the agent keeps going without you.')} ${t('Leave it empty for no limit.')}`}
        />
        <TurnLimit value={value.maxTurns} onChange={(maxTurns) => onChange({ ...value, maxTurns })} />
      </SettingsRow>
      <SettingsRow setting="goals.native">
        <SettingsLabel
          title={t('Use the agent’s built-in goal mode')}
          help={t(
            'Codex, Claude Code and OpenCode then continue the work in their own loop. Ramu keeps the goal, its limits and its checks, and completes it only when they pass.',
          )}
        />
        <Switch
          aria-label={t('Use the agent’s built-in goal mode')}
          checked={value.native !== false}
          onCheckedChange={(checked) => onChange({ ...value, native: checked })}
        />
      </SettingsRow>
      <p className="muted text-muted-foreground small text-caption">
        {t(
          'Goals resume after a usage limit resets, and Stop pauses them. Changes also apply to goals already running.',
        )}
      </p>
      <SettingsAdvanced>
        {NATIVE_PROVIDERS.map((provider) => {
          const title = t('{0}’s own /goal', { '0': providerName(provider) })
          // Default follows the built-in goal mode switch, except for a provider whose own loop is still opt-in.
          const byDefault = NATIVE_GOAL_SUPPORT[provider] === 'opt-in' ? false : value.native !== false
          return (
            <SettingsRow key={provider} setting={`goals.providerOverrides.${provider}`}>
              <SettingsLabel
                title={title}
                help={
                  NATIVE_GOAL_SUPPORT[provider] === 'opt-in'
                    ? t('Off unless you turn it on here: its own goal loop is still unreliable.')
                    : t('Default follows the built-in goal mode setting; On or Off decides for this provider alone.')
                }
              />
              <Dropdown
                label={title}
                value={value.providerOverrides?.[provider] ?? 'default'}
                options={[
                  { value: 'default', label: byDefault ? t('Default (on)') : t('Default (off)') },
                  { value: 'on', label: t('On') },
                  { value: 'off', label: t('Off') },
                ]}
                onChange={(next) =>
                  onChange({
                    ...value,
                    providerOverrides: { ...value.providerOverrides, [provider]: next as NativeGoalChoice },
                  })
                }
              />
            </SettingsRow>
          )
        })}
      </SettingsAdvanced>
    </div>
  )
}

/**
 * One number field for a goal's turn limit, offering the usual limits as you type. Each whole number from 1 to 1000 is
 * taken as typed (Settings saves it when the field loses focus); an empty field is no limit; anything else waits.
 */
function TurnLimit({ value, onChange }: { value: number | null; onChange: (value: number | null) => void }) {
  const [text, setText] = useState(value === null ? '' : String(value))
  useEffect(() => setText(value === null ? '' : String(value)), [value])
  return (
    <>
      <Input
        type="number"
        inputMode="numeric"
        min={1}
        max={MAX_TURNS}
        list="goal-turn-presets"
        aria-label={t('Steps a goal can take on its own')}
        placeholder={t('Unlimited')}
        value={text}
        onChange={(event) => {
          const typed = event.target.value
          setText(typed)
          if (!typed.trim()) return onChange(null)
          const turns = Number(typed)
          if (Number.isInteger(turns) && turns >= 1 && turns <= MAX_TURNS) onChange(turns)
        }}
        onBlur={() => setText(value === null ? '' : String(value))}
      />
      <datalist id="goal-turn-presets">
        {TURN_PRESETS.map((turns) => (
          <option key={turns} value={turns} />
        ))}
      </datalist>
    </>
  )
}
