import { InlineAction } from '@/components/inline-action'
import { useContext } from 'react'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import type { AppPreferences } from '@ramu/shared/types'
import {
  LIMIT_CHOICE_HELP,
  LIMIT_CHOICE_TITLE,
  limitChoiceOf,
  limitChoiceOptions,
  limitChoicePatch,
  type LimitChoice,
} from '@ramu/shared/chat/limitPolicy'
import { t, useLanguage } from '../i18n'
import { differsText } from '@ramu/shared/settingScopes'
import { Dropdown } from '../Menu'
import { SettingsScopeContext } from './SettingsScope'
import { changeWithUndo } from './applyNow'
import { errorText } from '../lib/errors'

/** The two stored values behind the one choice. Both are edited, saved and compared across hosts together. */
export const LIMIT_CHOICE_PATHS = ['defaultAutoFallback', 'fallback.autoResume'] as const

/** What a settings draft looks like after picking an option: both stored values written. */
export function withLimitChoice(draft: AppPreferences, choice: LimitChoice): AppPreferences {
  const { defaultAutoFallback, autoResume } = limitChoicePatch(choice)
  return { ...draft, defaultAutoFallback, fallback: { ...draft.fallback, autoResume } }
}

/**
 * Settings > Access > "When a usage limit is reached": Switch to another model, Wait on this model, or Stop and let me
 * decide, writing `defaultAutoFallback` and `fallback.autoResume`, both marked edited by a pick. When either value differs
 * on a host, it says on how many, and **Make all match** gives those hosts the values most hosts share.
 */
export function LimitChoiceRow({
  draft,
  onChange,
  busy,
}: {
  draft: AppPreferences
  onChange: (next: AppPreferences) => void
  busy: boolean
}) {
  useLanguage()
  const scope = useContext(SettingsScopeContext)
  const fields = scope ? LIMIT_CHOICE_PATHS.map((path) => scope.field(path)) : []
  const differing = scope ? LIMIT_CHOICE_PATHS.flatMap((path) => scope.differing(path)) : []
  const names = [...new Set(differing.map((host) => host.name))]
  const canMatch = differing.some((host) => !host.locked)
  const unsupported = !!scope?.ready && fields.some((field) => !field.schema)
  const markBoth = () => {
    for (const path of LIMIT_CHOICE_PATHS) scope?.mark(path)
  }
  const choice = limitChoiceOf(draft)
  const matchBoth = () => {
    if (!scope) return
    void changeWithUndo(t('Every host matches'), () => scope.match(LIMIT_CHOICE_PATHS)).catch((reason: unknown) =>
      scope.setError(errorText(reason)),
    )
  }
  const options = limitChoiceOptions(choice).map((option) => ({ value: option.value, label: t(option.label) }))
  return (
    <SettingsRow>
      <span>
        <SettingsLabel title={t(LIMIT_CHOICE_TITLE)} help={t(LIMIT_CHOICE_HELP)} />
        {unsupported ? (
          <span className="block mt-1 text-caption text-muted-foreground">{t('Not supported by this host.')}</span>
        ) : names.length ? (
          <span className="flex flex-wrap items-center gap-2 mt-1 text-caption text-muted-foreground" role="status">
            <span title={names.join(', ')}>{differsText(names.length, t)}</span>
            {canMatch && <InlineAction onClick={matchBoth}>{t('Make all match')}</InlineAction>}
          </span>
        ) : null}
      </span>
      <Dropdown
        label={t(LIMIT_CHOICE_TITLE)}
        value={choice}
        options={options}
        disabled={busy || fields.some((field) => field.disabled)}
        onChange={(next) => {
          markBoth()
          onChange(withLimitChoice(draft, next as LimitChoice))
        }}
      />
    </SettingsRow>
  )
}
