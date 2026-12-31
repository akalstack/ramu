import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Switch } from '@/components/ui/switch'
import { EfficiencySettings } from './IntelligenceSettings'
import { t } from '../i18n'
import { Dropdown } from '../Menu'
import { SETTINGS_FORM_CLASS } from './constants'
import { ToggleRow, type DraftProps } from './ToggleRow'
import { Button } from '@/components/desktop-button'
import { setToolCallDisplay, useToolCallDisplay } from '../chat/toolCallDisplay'
import { useStagedValue } from './stagedChanges'
import { showArchivedThreads } from '../work/showArchivedThreads'
import { CleanUpNow } from './CleanUpNow'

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
          help={t('Projects and threads you archived. Open, unarchive or delete them here.')}
        />
        <Button size="sm" variant="secondary" onClick={showArchivedThreads}>
          {t('Open')}
        </Button>
      </SettingsRow>
      <TranscriptSettings />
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
      <CleanupSettings {...toggleProps} />
      <SettingsGroupTitle>{t('While agents work')}</SettingsGroupTitle>
      <ToggleRow
        {...toggleProps}
        setting="threadsStartThreads"
        title="Let threads start threads"
        description="Threads can start threads in any repository, here or on a linked host, and a linked host's threads can start them here. Turn off so only you start threads: a thread then asks you to start that work yourself."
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
    </div>
  )
}

/** What chats and threads show on this device, each with its own choice. */
function TranscriptSettings() {
  const savedChats = useToolCallDisplay('chats')
  const savedThreads = useToolCallDisplay('threads')
  const [chats, stageChats] = useStagedValue('chatToolCalls', savedChats, (display) =>
    setToolCallDisplay('chats', display),
  )
  const [threads, stageThreads] = useStagedValue('toolCalls', savedThreads, (display) =>
    setToolCallDisplay('threads', display),
  )
  return (
    <>
      <SettingsGroupTitle>{t('Transcript')}</SettingsGroupTitle>
      <SettingsRow>
        <SettingsLabel
          title={t('Show tool calls in projects')}
          help={t(
            'Off by default. Each reply keeps one line you can open to see the steps. Saved on this device only.',
          )}
        />
        <Switch
          aria-label={t('Show tool calls in projects')}
          checked={chats === 'shown'}
          onCheckedChange={(checked) => stageChats(checked ? 'shown' : 'hidden')}
        />
      </SettingsRow>
      <SettingsRow>
        <SettingsLabel
          title={t('Show tool calls in threads')}
          help={t(
            'Turn off to read only the conversation in threads: your messages, the agent’s replies and what needs you. Saved on this device only.',
          )}
        />
        <Switch
          aria-label={t('Show tool calls in threads')}
          checked={threads === 'shown'}
          onCheckedChange={(checked) => stageThreads(checked ? 'shown' : 'hidden')}
        />
      </SettingsRow>
    </>
  )
}

const dayOptions = (values: readonly number[], never = t('Never')) =>
  values.map((days) => ({
    value: String(days),
    label: days === 0 ? never : days === 365 ? t('1 year') : t('{0} days', { 0: days }),
  }))

/** Everything Ramu removes or archives by itself after a while, in one place. */
function CleanupSettings({ draft, onChange, busy }: DraftProps) {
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
      <SettingsRow>
        <SettingsLabel
          title={t('Clean up now')}
          help={t('Shows what can be removed and the space freed, then asks first.')}
        />
        <CleanUpNow />
      </SettingsRow>
      {row(
        'doneArchiveDays',
        t('Archive done threads after'),
        t('Moves done threads you haven’t opened to Archived. Nothing is deleted.'),
        draft.doneArchiveDays,
        dayOptions([3, 7, 14, 30, 0]),
        (days) => onChange({ ...draft, doneArchiveDays: days }),
      )}
      {row(
        'cleanupArchivedDays',
        t('Delete archived threads after'),
        t('Deletes threads and worktrees, sooner on a low disk. Can’t be undone.'),
        draft.cleanupArchivedDays,
        dayOptions([0, 7, 30, 90, 365]),
        (days) => onChange({ ...draft, cleanupArchivedDays: days }),
      )}
      {row(
        'toolDetailsDays',
        t('Clear tool details after'),
        t('Deletes tool output and thinking from all threads. Can’t be undone.'),
        draft.toolDetailsDays,
        dayOptions([7, 30, 0]),
        (days) => onChange({ ...draft, toolDetailsDays: days }),
      )}
      {row(
        'worktreeCleanupDays',
        t('Remove finished worktrees after'),
        t('Removes pushed or merged worktrees of finished threads. Branches stay.'),
        draft.worktreeCleanupDays,
        [
          { value: '1', label: t('1 day') },
          { value: '3', label: t('3 days') },
          { value: '7', label: t('7 days') },
          { value: '30', label: t('30 days') },
          { value: '0', label: t('Never') },
        ],
        (value) => onChange({ ...draft, worktreeCleanupDays: value }),
      )}
      {row(
        'cacheCleanupHours',
        t('Clear build caches after'),
        t('Removes node_modules and build folders; the next build remakes them.'),
        draft.cacheCleanupHours,
        [
          { value: '1', label: t('1 hour') },
          { value: '24', label: t('1 day') },
          { value: '168', label: t('7 days') },
          { value: '720', label: t('30 days') },
          { value: '0', label: t('Never') },
        ],
        (value) => onChange({ ...draft, cacheCleanupHours: value }),
      )}
      {row(
        'scratchpadCapMb',
        t('Scratchpad size per thread'),
        t('How much a thread’s scratchpad may hold. At the cap, its agent is told to clear room.'),
        draft.scratchpadCapMb,
        [
          { value: '100', label: t('100 MB') },
          { value: '500', label: t('500 MB') },
          { value: '2048', label: t('2 GB') },
          { value: '10240', label: t('10 GB') },
          { value: '0', label: t('No limit') },
        ],
        (value) => onChange({ ...draft, scratchpadCapMb: value }),
      )}
      <ToggleRow
        draft={draft}
        onChange={onChange}
        busy={busy}
        setting="deleteMergedBranches"
        title="Delete merged branches"
        description="Deletes Ramu’s local branches already merged into the default branch."
      />
      {row(
        'chatHistoryDays',
        t('Keep conversation history for'),
        t('Deletes older messages. Can’t be undone.'),
        draft.chatHistoryDays,
        dayOptions([30, 7, 90, 0], t('Forever')),
        (days) => onChange({ ...draft, chatHistoryDays: days }),
      )}
      {row(
        'mediaCleanupDays',
        t('Delete old screenshots and recordings after'),
        t('Deletes media in done and archived threads. Can’t be undone.'),
        draft.mediaCleanupDays,
        [
          { value: '30', label: t('30 days') },
          { value: '90', label: t('90 days') },
          { value: '365', label: t('1 year') },
          { value: '0', label: t('Never') },
        ],
        (value) => onChange({ ...draft, mediaCleanupDays: value }),
      )}
      {row(
        'appFilesCleanupDays',
        t('Delete old app files after'),
        t('Deletes old updates, runtimes and logs. Can’t be undone.'),
        draft.appFilesCleanupDays,
        [
          { value: '7', label: t('7 days') },
          { value: '30', label: t('30 days') },
          { value: '90', label: t('90 days') },
          { value: '0', label: t('Never') },
        ],
        (value) => onChange({ ...draft, appFilesCleanupDays: value }),
      )}
      {row(
        'trashDays',
        t('Empty Ramu’s trash after'),
        t('Only Ramu’s own trash, where backups and files from disks without a trash go. Can’t be undone.'),
        draft.trashDays,
        [
          { value: '7', label: t('7 days') },
          { value: '30', label: t('30 days') },
          { value: '90', label: t('90 days') },
          { value: '0', label: t('Never') },
        ],
        (value) => onChange({ ...draft, trashDays: value }),
      )}
      {draft.memory.enabled &&
        row(
          'memory.staleAfterDays',
          t('Archive unused memories after'),
          t('Archives never-used repository notes; you can restore them.'),
          draft.memory.staleAfterDays,
          unused(draft.memory.staleAfterDays),
          (days) => onChange({ ...draft, memory: { ...draft.memory, staleAfterDays: days } }),
        )}
      {row(
        'intelligence.archiveSkillDays',
        t('Archive unused skills after'),
        t('Archives unused skills Ramu created.'),
        draft.intelligence.archiveSkillDays,
        unused(draft.intelligence.archiveSkillDays),
        (days) => onChange({ ...draft, intelligence: { ...draft.intelligence, archiveSkillDays: days } }),
      )}
    </>
  )
}
