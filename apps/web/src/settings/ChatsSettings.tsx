import { SettingsAdvanced, SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { EfficiencySettings } from './IntelligenceSettings'
import { Input } from '@/components/desktop-input'
import { t } from '../i18n'
import { Dropdown } from '../Menu'
import { SETTINGS_FORM_CLASS } from './constants'
import { ToggleRow, type DraftProps } from './ToggleRow'
import { AutonomySettings } from './AutonomySettings'

export function ChatsSettings({ draft, onChange, busy }: DraftProps) {
  const toggleProps = { draft, onChange, busy }
  const setIntelligence = (intelligence: typeof draft.intelligence) => onChange({ ...draft, intelligence })
  return (
    <div className={SETTINGS_FORM_CLASS}>
      <SettingsGroupTitle>{t('Sending messages')}</SettingsGroupTitle>
      <SettingsRow setting="busyMessageAction">
        <SettingsLabel
          title={t('Messages while working')}
          help={t(
            'Steer adds your message after the current tools finish. Queue waits for the whole turn. Cmd/Ctrl+Enter does the other one.',
          )}
        />
        <Dropdown
          label={t('Messages while working')}
          value={draft.busyMessageAction}
          options={[
            { value: 'steer', label: t('Steer') },
            { value: 'queue', label: t('Queue') },
          ]}
          onChange={(value) => onChange({ ...draft, busyMessageAction: value === 'steer' ? 'steer' : 'queue' })}
        />
      </SettingsRow>
      <ToggleRow
        {...toggleProps}
        setting="autoTitles"
        title="Name threads automatically"
        description="Gives each new thread a short title from its first exchange. Off keeps the first message as the title; Rename with AI still works."
      />
      <ToggleRow
        {...toggleProps}
        setting="includeTabContext"
        title="Include open tabs as context"
        description="Send the active file or selection with each message, plus the paths of other open tabs. Unsaved edits are included."
      />
      <SettingsGroupTitle>{t('While agents work')}</SettingsGroupTitle>
      <SettingsRow setting="hostDescription" className="settings-stack">
        <SettingsLabel
          title={t('Describe this host')}
          help={t(
            'A few words such as GPU box or office network. Continue on another host suggests it when a request mentions them.',
          )}
        />
        <Input
          aria-label={t('Describe this host')}
          maxLength={80}
          value={draft.hostDescription}
          onChange={(event) => onChange({ ...draft, hostDescription: event.target.value })}
        />
      </SettingsRow>
      <ToggleRow
        {...toggleProps}
        setting="threadsStartThreads"
        title="Let threads start threads"
        description="Ramu's chat and threads can start threads in any project, here or on a linked host, and a linked host's threads can start them here. Turn off so only you start threads: Ramu's chat then asks you to start project work yourself."
      />
      <SettingsRow setting="threadsPerRequest">
        <SettingsLabel
          title={t('Threads per request without asking')}
          help={t(
            'Agents start threads for one message of yours by themselves up to this many, then ask before starting more.',
          )}
        />
        <Dropdown
          label={t('Threads per request without asking')}
          value={String(draft.threadsPerRequest)}
          options={[
            { value: '4', label: '4' },
            { value: '8', label: '8' },
            { value: '12', label: '12' },
            { value: '20', label: '20' },
            { value: '0', label: t('No limit') },
          ]}
          onChange={(value) => onChange({ ...draft, threadsPerRequest: Number(value) })}
        />
      </SettingsRow>
      <ToggleRow
        {...toggleProps}
        setting="threadsAnswerQuestions"
        title="Let agents answer their threads' questions"
        description="A thread's question goes first to the thread or Ramu's chat that started it, which answers what it can decide and leaves the rest for you. Approvals and what always asks still come to you."
      />
      <ToggleRow
        {...toggleProps}
        setting="liveViewDesktop"
        title="Float on desktop"
        description="Adds Float to the Browser, Computer and test device chips: a small live view you open yourself, in a corner or a window above other apps. It follows what the agent uses and never opens by itself. Stop stays in reach."
      />
      <ToggleRow
        {...toggleProps}
        setting="resumeChatsOnRestart"
        title="Continue threads after restart"
        description="Resume unfinished threads when the service restarts. Stopped and completed threads stay stopped."
      />
      <ToggleRow
        {...toggleProps}
        setting="asyncQuestions"
        title="Keep working while asking questions"
        description="Let the agent continue independent work while it waits for your answer or for an MCP connector call you approve. Applies when a thread starts or restarts."
      />
      <ToggleRow
        {...toggleProps}
        setting="suggestNextMessage"
        title="Suggest next message"
        description="After a turn, show a likely next message in the empty message box: Enter sends it, Tab edits it. Each one is a small extra request on your plan, made only for a thread you have open."
      />
      <ToggleRow
        {...toggleProps}
        setting="suggestTools"
        title="Suggest tools while threads run"
        description="Show a card in a thread when the agent or a link you share points to a tool that isn’t on. Turning one on is up to you."
      />
      <AutonomySettings {...toggleProps} />

      <EfficiencySettings value={draft.intelligence} onChange={setIntelligence} />
      <SettingsAdvanced>
        <SettingsGroupTitle>{t('Thread history')}</SettingsGroupTitle>

        <SettingsRow setting="cleanupArchivedDays">
          <SettingsLabel
            title={t('Delete archived threads after')}
            help={t('Their worktrees go too once everything in them is committed and pushed. Branches are kept.')}
          />
          <Dropdown
            label={t('Delete archived threads after')}
            value={String(draft.cleanupArchivedDays)}
            options={[
              { value: '0', label: t('Never') },
              { value: '7', label: t('7 days') },
              { value: '30', label: t('30 days') },
              { value: '90', label: t('90 days') },
              { value: '365', label: t('1 year') },
            ]}
            onChange={(value) => onChange({ ...draft, cleanupArchivedDays: Number(value) || 0 })}
          />
        </SettingsRow>
        <SettingsRow setting="autoBackgroundSeconds">
          <SettingsLabel
            title={t('Move slow commands to background')}
            help={t('Let the agent keep working when a command runs longer than this.')}
          />
          <Dropdown
            label={t('Move slow commands to background')}
            value={String(draft.autoBackgroundSeconds)}
            options={[
              { value: '0', label: t('Never') },
              { value: '30', label: t('After 30 seconds') },
              { value: '60', label: t('After 1 minute') },
              { value: '120', label: t('After 2 minutes') },
              { value: '300', label: t('After 5 minutes') },
            ]}
            onChange={(value) => onChange({ ...draft, autoBackgroundSeconds: Number(value) })}
          />
        </SettingsRow>
      </SettingsAdvanced>
    </div>
  )
}
