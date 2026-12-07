import { useContext } from 'react'
import { useQuery } from '@tanstack/react-query'
import { briefTimes } from '@ramu/shared/morningBrief'
import { briefAccountChoices } from '@ramu/shared/briefAccounts'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Input } from '@/components/desktop-input'
import { Switch } from '@/components/ui/switch'
import {
  DEFAULT_QUIET_UNTIL_NEEDED,
  NOTICE_KINDS,
  REACH_ME_ON,
  reachMeOnOptions,
  type NoticeKind,
  type NotificationPreferences,
  type ReachMeOn,
} from '@ramu/shared/chat/noticeRouting'
import { QUIET_CHECK_HOURS } from '@ramu/shared/goneQuiet'
import { t } from '../i18n'
import { Dropdown } from '../Menu'
import { SETTINGS_FORM_CLASS } from './constants'
import type { DraftProps } from './ToggleRow'
import { SettingsScopeContext, useSettingsInvoke } from './SettingsScope'

const KIND_LABELS: Record<NoticeKind, string> = {
  input: 'Approvals and questions',
  failed: 'Threads that failed',
  done: 'Threads that finished',
  scheduled: 'Routine runs',
  incident: 'Live app down',
  check: 'Failing checks on your pull requests',
  review: 'Reviews waiting on you',
  usage: 'Plans near their limit',
  artifacts: 'Artifact notifications',
  quiet: 'Pull requests, mail and threads that went quiet',
}

const CHECK_EVERY = QUIET_CHECK_HOURS.map((hours) => ({
  value: String(hours),
  label: hours === 24 ? 'Once a day' : hours === 1 ? 'Every hour' : 'Every {0} hours',
  hours,
}))
const AFTER_DAYS = [1, 2, 3, 5, 7, 14]

/** Settings → You → Notifications: the brief, where notices reach the person when away, and when they stay quiet. */
export function NotificationSettings({ draft, onChange, busy }: DraftProps) {
  const notifications = draft.notifications
  const invoke = useSettingsInvoke()
  const hostKey = useContext(SettingsScopeContext)?.primaryId ?? ''
  // The same read as Settings → Chat apps: a channel whose owner linked their account can carry notices.
  const channels = useQuery({ queryKey: ['channels', hostKey], queryFn: () => invoke('channels.list') })
  const reachOptions = reachMeOnOptions(channels.data?.channels ?? []).map((option) => ({
    value: option.value,
    label: t(option.label, option.values),
  }))
  // A channel unlinked since it was chosen: notices go to the phone, and the setting says so.
  const reachMeOn = reachOptions.some((option) => option.value === notifications.reachMeOn)
    ? notifications.reachMeOn
    : 'phone'
  const set = (next: Partial<NotificationPreferences>) =>
    onChange({ ...draft, notifications: { ...notifications, ...next } })
  const setQuiet = (next: Partial<NotificationPreferences['quietHours']>) =>
    set({ quietHours: { ...notifications.quietHours, ...next } })
  // A host from before Quiet until needed does not send it.
  const quiet = notifications.quietUntilNeeded ?? DEFAULT_QUIET_UNTIL_NEEDED
  const setQuietUntilNeeded = (next: Partial<NotificationPreferences['quietUntilNeeded']>) =>
    set({ quietUntilNeeded: { ...quiet, ...next } })
  const times = briefTimes(draft.morningBrief)
  // Signed-in Google and Microsoft accounts on this host; the brief reads none of them until the person turns it on.
  const plugins = useQuery({ queryKey: ['plugins', hostKey], queryFn: () => invoke('plugins.list') })
  const briefAccounts = briefAccountChoices(plugins.data ?? [])
  const setBriefAccount = (id: string, on: boolean) =>
    onChange({
      ...draft,
      morningBriefAccounts: on
        ? [...new Set([...draft.morningBriefAccounts, id])]
        : draft.morningBriefAccounts.filter((entry) => entry !== id),
    })
  return (
    <div className={SETTINGS_FORM_CLASS}>
      <SettingsRow setting="morningBrief">
        <SettingsLabel
          title={t('Morning brief')}
          help={t(
            'What finished, what waits on you, what is running and today’s routines, once a day at this time on the host.',
          )}
        />
        <Dropdown
          label={t('Morning brief')}
          value={draft.morningBrief}
          disabled={busy}
          options={[{ value: 'off', label: t('Off') }, ...times.map((time) => ({ value: time, label: time }))]}
          onChange={(value) => onChange({ ...draft, morningBrief: value })}
        />
      </SettingsRow>
      {draft.morningBrief !== 'off' &&
        briefAccounts.map((account, index) => {
          const label = [account.name, account.account].filter(Boolean).join(' · ')
          return (
            <SettingsRow key={account.id} {...(index === 0 ? { setting: 'morningBriefAccounts' } : {})}>
              <SettingsLabel
                title={t('Mail and calendar in the brief: {0}', { 0: label })}
                help={
                  index === 0
                    ? t(
                        'The brief lists email that waits on your reply, with a reply drafted and never sent, and today’s meetings that clash or have nothing to prepare from. One model call per brief.',
                      )
                    : undefined
                }
              />
              <Switch
                aria-label={t('Mail and calendar in the brief: {0}', { 0: label })}
                checked={draft.morningBriefAccounts.includes(account.id)}
                disabled={busy}
                onCheckedChange={(on) => setBriefAccount(account.id, on)}
              />
            </SettingsRow>
          )
        })}
      <SettingsRow setting="notifications.reachMeOn">
        <SettingsLabel
          title={t('Reach me on')}
          help={t(
            'Where a notice goes when you are not using Ramu on the desktop or phone: the phone, or your direct messages on a linked channel. Work you ask for in a channel is answered there.',
          )}
        />
        <Dropdown
          label={t('Reach me on')}
          value={reachMeOn}
          options={reachOptions}
          disabled={busy}
          onChange={(value) => REACH_ME_ON.test(value) && set({ reachMeOn: value as ReachMeOn })}
        />
      </SettingsRow>
      <SettingsRow setting="notifications.quietHours.enabled">
        <SettingsLabel
          title={t('Quiet hours')}
          help={t(
            'Hold notifications until quiet hours end. A reminder you set for a time inside them still arrives on time.',
          )}
        />
        <Switch
          aria-label={t('Quiet hours')}
          checked={notifications.quietHours.enabled}
          disabled={busy}
          onCheckedChange={(enabled) => setQuiet({ enabled })}
        />
      </SettingsRow>
      {notifications.quietHours.enabled && (
        <>
          <SettingsRow setting="notifications.quietHours.start">
            <SettingsLabel title={t('Quiet hours start')} />
            <Input
              type="time"
              aria-label={t('Quiet hours start')}
              value={notifications.quietHours.start}
              disabled={busy}
              onChange={(event) => event.target.value && setQuiet({ start: event.target.value })}
            />
          </SettingsRow>
          <SettingsRow setting="notifications.quietHours.end">
            <SettingsLabel title={t('Quiet hours end')} />
            <Input
              type="time"
              aria-label={t('Quiet hours end')}
              value={notifications.quietHours.end}
              disabled={busy}
              onChange={(event) => event.target.value && setQuiet({ end: event.target.value })}
            />
          </SettingsRow>
        </>
      )}
      <SettingsRow setting="notifications.quietUntilNeeded.onlyUrgent">
        <SettingsLabel
          title={t('Quiet until needed')}
          help={t(
            'Only urgent notices reach you: a question, an approval, a failure, a live app that is down or a failing check. Everything else waits in Needs you.',
          )}
        />
        <Switch
          aria-label={t('Quiet until needed')}
          checked={quiet.onlyUrgent}
          disabled={busy}
          onCheckedChange={(onlyUrgent) => setQuietUntilNeeded({ onlyUrgent })}
        />
      </SettingsRow>
      <SettingsRow setting="notifications.quietUntilNeeded.checkEveryHours">
        <SettingsLabel
          title={t('Look for what went quiet')}
          help={t(
            'How often the host looks for pull requests, sent mail and threads that went quiet, and tells you about new ones.',
          )}
        />
        <Dropdown
          label={t('Look for what went quiet')}
          value={String(quiet.checkEveryHours)}
          disabled={busy}
          options={CHECK_EVERY.map((option) => ({ value: option.value, label: t(option.label, { 0: option.hours }) }))}
          onChange={(value) => setQuietUntilNeeded({ checkEveryHours: Number(value) })}
        />
      </SettingsRow>
      <SettingsRow setting="notifications.quietUntilNeeded.afterDays">
        <SettingsLabel
          title={t('Gone quiet after')}
          help={t(
            'A pull request waiting on review or checks, or mail you sent without a reply, shows in Needs you after this many days. A thread waiting on you shows after a day.',
          )}
        />
        <Dropdown
          label={t('Gone quiet after')}
          value={String(quiet.afterDays)}
          disabled={busy}
          options={AFTER_DAYS.map((days) => ({
            value: String(days),
            label: t(days === 1 ? '1 day' : '{0} days', { 0: days }),
          }))}
          onChange={(value) => setQuietUntilNeeded({ afterDays: Number(value) })}
        />
      </SettingsRow>
      <SettingsRow setting="notifications.secondTry">
        <SettingsLabel
          title={t('Second try for approvals and questions')}
          help={t(
            'An approval or question unanswered for an hour is sent once more to the other place (the phone or a linked channel), then waits in Needs you.',
          )}
        />
        <Switch
          aria-label={t('Second try for approvals and questions')}
          checked={notifications.secondTry}
          disabled={busy}
          onCheckedChange={(secondTry) => set({ secondTry })}
        />
      </SettingsRow>
      <SettingsRow setting="notifications.muted" className="settings-stack">
        <SettingsLabel
          title={t('Muted notifications')}
          help={t('Kinds you asked not to be told about. They still show in Ramu.')}
        />
        {/* One switch for every kind: off mutes them all, on brings them all back; on while any kind still reaches you. */}
        <label className="flex w-full flex-row! items-center justify-between gap-4 border-b border-(--line) pb-2 font-medium">
          <span>{t('All notifications')}</span>
          <Switch
            aria-label={t('All notifications')}
            checked={notifications.muted.length < NOTICE_KINDS.length}
            disabled={busy}
            onCheckedChange={(on) => set({ muted: on ? [] : [...NOTICE_KINDS] })}
          />
        </label>
        {NOTICE_KINDS.map((kind) => (
          <label key={kind} className="flex w-full flex-row! items-center justify-between gap-4">
            <span>{t(KIND_LABELS[kind])}</span>
            <Switch
              aria-label={t(KIND_LABELS[kind])}
              checked={!notifications.muted.includes(kind)}
              disabled={busy}
              onCheckedChange={(on) =>
                set({
                  muted: on
                    ? notifications.muted.filter((entry) => entry !== kind)
                    : NOTICE_KINDS.filter((entry) => entry === kind || notifications.muted.includes(entry)),
                })
              }
            />
          </label>
        ))}
      </SettingsRow>
    </div>
  )
}
