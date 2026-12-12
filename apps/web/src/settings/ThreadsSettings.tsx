import { SettingsAdvanced, SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { EfficiencySettings } from './IntelligenceSettings'
import { t } from '../i18n'
import { Dropdown } from '../Menu'
import { SETTINGS_FORM_CLASS } from './constants'
import { ToggleRow, type DraftProps } from './ToggleRow'
import { Button } from '@/components/desktop-button'
import { showArchivedThreads } from '../work/showArchivedThreads'

/**
 * Settings → Threads: sending messages, how threads start other threads, and what happens while agents work. Autonomy
 * and default access are on Permissions.
 */
export function ThreadsSettings({ draft, onChange, busy }: DraftProps) {
  const toggleProps = { draft, onChange, busy }
  const setIntelligence = (intelligence: typeof draft.intelligence) => onChange({ ...draft, intelligence })
  return (
    <div className={SETTINGS_FORM_CLASS}>
      <SettingsGroupTitle>{t('Sending messages')}</SettingsGroupTitle>
      <SettingsRow setting="busyMessageAction">
        <SettingsLabel
          title={t('Messages while working')}
          help={t(
            'Send now adds your message after the current tools finish. Send when done waits for the whole turn. Cmd/Ctrl+Enter does the other one.',
          )}
        />
        <Dropdown
          label={t('Messages while working')}
          value={draft.busyMessageAction}
          options={[
            { value: 'steer', label: t('Send now') },
            { value: 'queue', label: t('Send when done') },
          ]}
          onChange={(value) => onChange({ ...draft, busyMessageAction: value === 'steer' ? 'steer' : 'queue' })}
        />
      </SettingsRow>
      <ToggleRow
        {...toggleProps}
        setting="autoTitles"
        title="Name threads automatically"
        description="Gives each new thread a short title from its first exchange. Off keeps the first message as the title; Suggest a name in Rename still works."
      />
      <ToggleRow
        {...toggleProps}
        setting="includeTabContext"
        title="Include open tabs as context"
        description="Send the active file or selection with each message, plus the paths of other open tabs. Unsaved edits are included."
      />
      <SettingsGroupTitle>{t('While agents work')}</SettingsGroupTitle>
      <ToggleRow
        {...toggleProps}
        setting="threadsStartThreads"
        title="Let threads start threads"
        description="Threads can start threads in any project, here or on a linked host, and a linked host's threads can start them here. Turn off so only you start threads: a thread then asks you to start that work yourself."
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
        description="The agent keeps working on other parts while it waits for your answer."
      />
      <ToggleRow
        {...toggleProps}
        setting="suggestNextMessage"
        title="Suggest next message"
        description="After a reply, suggests what you might send next. Enter sends, Tab edits."
      />
      <ToggleRow
        {...toggleProps}
        setting="suggestTools"
        title="Suggest tools while threads run"
        description="Show a card in a thread when the agent or a link you share points to a tool that isn’t on. Turning one on is up to you."
      />
      <SettingsRow>
        <SettingsLabel
          title={t('Archived threads')}
          help={t('Archived threads are in no list. Open, unarchive or delete them here.')}
        />
        <Button size="sm" variant="secondary" onClick={showArchivedThreads}>
          {t('Open')}
        </Button>
      </SettingsRow>
      <SettingsAdvanced>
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
          title="Let parent threads answer their helpers"
          description="A thread's question goes first to the thread that started it, which answers what it can decide and leaves the rest for you. Approvals and what always asks still come to you."
        />
        <EfficiencySettings value={draft.intelligence} onChange={setIntelligence} />
        <ToggleRow
          {...toggleProps}
          setting="liveViewDesktop"
          title="Float on desktop"
          description="Adds Float to the Browser, Computer and test device chips: a small live view you open yourself, in a corner or a window above other apps. It follows what the agent uses and never opens by itself. Stop stays in reach."
        />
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
        <SettingsRow setting="toolDetailsDays">
          <SettingsLabel
            title={t('Clear tool details after')}
            help={t(
              'Tool calls, their output and thinking are deleted from threads after this long; messages, replies, cards, changes and reviews stay until the thread is deleted. Nothing is cleared before the agent has summarized it.',
            )}
          />
          <Dropdown
            label={t('Clear tool details after')}
            value={String(draft.toolDetailsDays)}
            options={[
              { value: '7', label: t('7 days') },
              { value: '30', label: t('30 days') },
              { value: '0', label: t('Never') },
            ]}
            onChange={(value) => onChange({ ...draft, toolDetailsDays: Number(value) || 0 })}
          />
        </SettingsRow>
      </SettingsAdvanced>
    </div>
  )
}
