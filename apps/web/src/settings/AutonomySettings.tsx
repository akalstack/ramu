import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AUTONOMY_POLICY,
  EVERY_REPOSITORY,
  cleanAutonomy,
  defaultTier,
  overrideChoices,
  overridesFor,
  type AutonomyGroupId,
  type AutonomyTier,
} from '@ramu/shared/autonomy'
import type { AutonomyActivityEntry } from '@ramu/shared/autonomyActivity'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Button } from '@/components/desktop-button'
import { notifyError } from '../chat/Notifications'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { Dropdown } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import type { DraftProps } from './ToggleRow'
import { onHostChanges } from '../workspace/hostChanges'

const TIER_LABEL: Record<AutonomyTier, string> = {
  automatic: 'By itself',
  undo: 'By itself, with Undo',
  ask: 'Ask me',
}

/** Recent actions shown under the table; the rest stay on the host. */
const SHOWN = 8

/**
 * What agents do by themselves, with Undo, or only after asking: the shared policy table, the person's choices for
 * every repository or one (ask more, or drop Undo; what always asks stays that way) and what agents did lately, with Undo.
 */
export function AutonomySettings({ draft, onChange, busy }: DraftProps) {
  const ws = useWorkspace()
  const projects = ws.projects
  const [projectId, setProjectId] = useState('')
  const every = overridesFor(draft.autonomy, null)
  const chosen = overridesFor(draft.autonomy, projectId || null)
  const choose = (id: AutonomyGroupId, tier: AutonomyTier) => {
    const key = projectId || EVERY_REPOSITORY
    onChange({
      ...draft,
      autonomy: cleanAutonomy({ ...draft.autonomy, [key]: { ...draft.autonomy?.[key], [id]: tier } }),
    })
  }
  return (
    <>
      <SettingsGroupTitle>{t('What agents do by themselves')}</SettingsGroupTitle>
      <SettingsRow setting="autonomy">
        <SettingsLabel
          title={t('Autonomy')}
          help={t(
            'Agents do the thread’s own work by themselves, show an Undo for lasting changes, and always ask before reaching other people, spending money, publishing or deleting what cannot come back. Change what you like for every repository, or choose one that differs; what always asks stays that way.',
          )}
        />
        <Dropdown
          label={t('Repository')}
          value={projectId}
          options={[
            { value: '', label: t('Every repository') },
            ...projects.map((project) => ({ value: project.id, label: project.name })),
          ]}
          onChange={setProjectId}
        />
      </SettingsRow>
      {AUTONOMY_POLICY.map((group) => {
        const tier = chosen[group.id] ?? group.tier
        const standing = defaultTier(group.id, projectId ? every : {})
        const choices = overrideChoices(group.id)
        return (
          <SettingsRow key={group.id}>
            <SettingsLabel title={t(group.label)} help={t(group.detail)} />
            {choices.length > 1 ? (
              <Dropdown
                label={t(group.label)}
                value={tier}
                disabled={busy}
                options={choices.map((choice) => ({
                  value: choice,
                  label:
                    choice === standing ? t('{0} (default)', { 0: t(TIER_LABEL[choice]) }) : t(TIER_LABEL[choice]),
                }))}
                onChange={(value) => choose(group.id, value as AutonomyTier)}
              />
            ) : (
              <span className="text-caption text-muted-foreground">{t('Always asks')}</span>
            )}
          </SettingsRow>
        )
      })}
      <AutonomyActivityList />
    </>
  )
}

function AutonomyActivityList() {
  const { invoke } = useHost()
  const { on } = useHostRuntime()
  const ws = useWorkspace()
  const [entries, setEntries] = useState<AutonomyActivityEntry[] | null>(null)
  const [undoing, setUndoing] = useState<string | null>(null)
  const latest = useRef(0)
  const load = useCallback(() => {
    const request = ++latest.current
    void invoke('autonomy.activity').then(
      (next) => request === latest.current && setEntries(next),
      () => {},
    )
  }, [invoke])
  useEffect(() => {
    load()
    return onHostChanges(on, ['autonomy:changed'], load)
  }, [load, on])
  if (!entries?.length) return null
  const undo = (id: string) => {
    setUndoing(id)
    void invoke('autonomy.undo', id)
      .then(load)
      .catch((error) => notifyError(errorText(error), t('Undo')))
      .finally(() => setUndoing(null))
  }
  return (
    <>
      <SettingsGroupTitle>{t('Done by agents lately')}</SettingsGroupTitle>
      {entries.slice(0, SHOWN).map((entry) => {
        const group = AUTONOMY_POLICY.find((item) => item.id === entry.group)
        const thread = ws.task(entry.taskId)?.title
        return (
          <SettingsRow key={entry.id}>
            <SettingsLabel
              title={
                entry.summary ? `${t(group?.label ?? entry.tool)}: ${entry.summary}` : t(group?.label ?? entry.tool)
              }
              help={[new Date(entry.at).toLocaleString(), thread].filter(Boolean).join(' · ')}
            />
            {entry.undoneAt ? (
              <span className="text-caption text-muted-foreground">{t('Undone')}</span>
            ) : entry.undoable ? (
              <Button variant="secondary" size="xs" disabled={undoing === entry.id} onClick={() => undo(entry.id)}>
                {t('Undo')}
              </Button>
            ) : null}
          </SettingsRow>
        )
      })}
    </>
  )
}
