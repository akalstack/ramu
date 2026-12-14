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
      {/* Archived is a place, not a preference, so it stands on its own above them. */}
      <SettingsRow>
        <SettingsLabel
          title={t('Archived')}
          help={t('Chats and threads you archived. Open, unarchive or delete them here.')}
        />
        <Button size="sm" variant="secondary" onClick={showArchivedThreads}>
          {t('Open')}
        </Button>
      </SettingsRow>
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
      <CleanupSettings draft={draft} onChange={onChange} />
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
        <EfficiencySettings value={draft.intelligence} onChange={setIntelligence} />
        <ToggleRow
          {...toggleProps}
          setting="liveViewDesktop"
          title="Float on desktop"
          description="Adds Float to the Browser, Computer and test device chips: a small live view you open yourself, in a corner or a window above other apps. It follows what the agent uses and never opens by itself. Stop stays in reach."
        />
      </SettingsAdvanced>
    </div>
  )
}

const dayOptions = (values: readonly number[], never = t('Never')) =>
  values.map((days) => ({
    value: String(days),
    label: days === 0 ? never : days === 365 ? t('1 year') : t('{0} days', { 0: days }),
  }))

/** Everything Ramu removes or archives by itself after a while, in one place. */
function CleanupSettings({ draft, onChange }: Pick<DraftProps, 'draft' | 'onChange'>) {
  const row = (
    setting: string,
    title: string,
    help: string,
    value: number,
    options: ReturnType<typeof dayOptions>,
    set: (days: number) => void,
  ) => (
    <SettingsRow setting={setting}>
      <SettingsLabel title={title} help={help} />
      <Dropdown label={title} value={String(value)} options={options} onChange={(next) => set(Number(next))} />
    </SettingsRow>
  )
  // A value set by an agent or another device stays listed beside the usual ones.
  const unused = (current: number) => dayOptions([...new Set([30, 60, 90, 180, 365, current])].sort((a, b) => a - b))
  return (
    <>
      <SettingsGroupTitle>{t('Cleanup')}</SettingsGroupTitle>
      {row(
        'doneArchiveDays',
        t('Archive done threads after'),
        t(
          'Moves done threads you haven’t opened for this long to Archived. Nothing is deleted. Pinned, running and Kept threads stay, as do threads with work not committed or pushed. Never leaves them in Done; routine runs past the newest 20 are still archived.',
        ),
        draft.doneArchiveDays,
        dayOptions([3, 7, 14, 30, 0]),
        (days) => onChange({ ...draft, doneArchiveDays: days }),
      )}
      {row(
        'cleanupArchivedDays',
        t('Delete archived threads after'),
        t(
          'Deletes archived threads and their worktrees. Branches are kept, as are pinned, running and Kept threads and any with work not committed or pushed. Below 10% free disk space, finished threads go sooner, oldest first; Never stops that too.',
        ),
        draft.cleanupArchivedDays,
        dayOptions([0, 7, 30, 90, 365]),
        (days) => onChange({ ...draft, cleanupArchivedDays: days }),
      )}
      {row(
        'toolDetailsDays',
        t('Clear tool details after'),
        t(
          'Deletes tool calls, their output and thinking from every thread, pinned and Kept ones too. Messages, replies, cards, changes and reviews stay. Nothing is cleared before the agent has summarized it.',
        ),
        draft.toolDetailsDays,
        dayOptions([7, 30, 0]),
        (days) => onChange({ ...draft, toolDetailsDays: days }),
      )}
      {row(
        'chatHistoryDays',
        t('Keep chat history for'),
        t(
          'Older messages in your chats and chat app conversations are deleted. The newest 50 messages, anything waiting on you and what Ramu has not yet summarized or learned from always stay.',
        ),
        draft.chatHistoryDays,
        dayOptions([30, 7, 90, 0], t('Forever')),
        (days) => onChange({ ...draft, chatHistoryDays: days }),
      )}
      {draft.memory.enabled &&
        row(
          'memory.staleAfterDays',
          t('Archive unused memories after'),
          t(
            'Archives project notes that were never used; you can restore them. Notes you wrote and essential memories are kept.',
          ),
          draft.memory.staleAfterDays,
          unused(draft.memory.staleAfterDays),
          (days) => onChange({ ...draft, memory: { ...draft.memory, staleAfterDays: days } }),
        )}
      {row(
        'intelligence.archiveSkillDays',
        t('Archive unused skills after'),
        t('Only skills Ramu created are archived. Pinned skills are kept.'),
        draft.intelligence.archiveSkillDays,
        unused(draft.intelligence.archiveSkillDays),
        (days) => onChange({ ...draft, intelligence: { ...draft.intelligence, archiveSkillDays: days } }),
      )}
    </>
  )
}
