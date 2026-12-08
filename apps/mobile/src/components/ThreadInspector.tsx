import { useCallback, useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { goalRowStatus } from '@ramu/shared/chat/goalHold'
import {
  INSPECTOR_CHECKS_SHOWN,
  INSPECTOR_FILES_SHOWN,
  WORK_CHECK_LABELS,
  WORK_GOAL_LABELS,
  checkSummary,
  inspectorChecks,
  type WorkCard,
  type WorkCheckVerdict,
} from '@ramu/shared/workCards'
import type { StatusKind } from '@ramu/shared/tokens'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, space } from '../theme'
import { StatusGlyph } from './StatusGlyph'
import { Button, ClampedText, Sheet, T } from './ui'

const CHECK_GLYPH: Record<WorkCheckVerdict, StatusKind> = {
  passed: 'done',
  failed: 'failed',
  running: 'running',
  masked: 'idle',
  stale: 'needs-you',
  'no-tests': 'needs-you',
}

const FILE_MARK: Record<WorkCard['files'][number]['status'], string> = { added: 'A', modified: 'M', deleted: 'D' }

/**
 * The thread's inspector (DIRECTION.md change #6), the desktop's right pane as a sheet: its goal, every check the host
 * saw by exit code, and the files it changed, with Review changes. Read from the same card the main chat's strip reads.
 */
export function ThreadInspector({ chat, open, onClose }: { chat: Chat; open: boolean; onClose: () => void }) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const [card, setCard] = useState<WorkCard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [allChecks, setAllChecks] = useState(false)
  const [allFiles, setAllFiles] = useState(false)
  const online = store.isOnline(chat.computerId)
  const load = useCallback(() => {
    if (!chat.taskId || !online) return
    void store
      .invoke(chat.computerId, 'threads.card', chat.taskId)
      .then((answer) => {
        setCard('card' in answer ? answer.card : null)
        setError(null)
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))
  }, [store, chat.computerId, chat.taskId, online])
  // Read when it opens and again when the thread's state changes while it is open.
  useEffect(() => {
    if (open) load()
    else {
      setAllChecks(false)
      setAllFiles(false)
    }
  }, [open, load, chat.status])
  const goal = chat.goal
  const checks = card ? inspectorChecks(card.checks) : []
  const shownChecks = allChecks ? checks : checks.slice(0, INSPECTOR_CHECKS_SHOWN)
  const hiddenChecks = checks.length - shownChecks.length
  const files = card?.files ?? []
  const shownFiles = allFiles ? files : files.slice(0, INSPECTOR_FILES_SHOWN)
  const hiddenFiles = files.length - shownFiles.length
  const tone = (verdict: WorkCheckVerdict) =>
    verdict === 'passed'
      ? 'ok'
      : verdict === 'failed'
        ? 'bad'
        : verdict === 'running' || verdict === 'masked'
          ? 'text2'
          : 'need'
  const section = (title: string, right?: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingTop: space.m, paddingBottom: space.xs }}>
      <T size={font.caption} weight="600" tone="text2" style={{ flex: 1 }}>
        {title}
      </T>
      {right ? (
        <T size={font.caption} tone="text3">
          {right}
        </T>
      ) : null}
    </View>
  )
  return (
    <Sheet open={open} onClose={onClose} title={say('Goal, checks and changes')}>
      <View style={{ paddingHorizontal: space.l, paddingBottom: space.l }}>
        {section(say('Goal'), goal ? say(goalRowStatus(goal).label) : undefined)}
        {goal ? (
          <View style={{ gap: space.xs }}>
            <ClampedText text={goal.objective} size={font.control} />
            <T
              size={font.caption}
              tone={goal.status === 'blocked' ? 'need' : goal.status === 'completed' ? 'ok' : 'text2'}
            >
              {say(WORK_GOAL_LABELS[goal.status])}
            </T>
          </View>
        ) : (
          <T size={font.caption} tone="text2">
            {say('No goal set')}
          </T>
        )}
        {section(
          say('Checks'),
          checks.length
            ? checkSummary(checks)
                .map((part) => say(part.label, { 0: part.count }))
                .join(' · ')
            : undefined,
        )}
        {error ? (
          <T size={font.caption} tone="bad">
            {error}
          </T>
        ) : !card ? (
          <T size={font.caption} tone="text2">
            {online ? say('Loading…') : say('Reconnect to use these controls.')}
          </T>
        ) : checks.length ? (
          <>
            {shownChecks.map((check) => (
              <View
                key={check.command}
                style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 28 }}
              >
                <StatusGlyph status={CHECK_GLYPH[check.verdict]} size={13} label={null} />
                <T size={font.caption} mono numberOfLines={1} style={{ flex: 1 }}>
                  {check.command}
                </T>
                <T size={font.caption} tone={tone(check.verdict)}>
                  {say(WORK_CHECK_LABELS[check.verdict])}
                </T>
              </View>
            ))}
            {checks.length > INSPECTOR_CHECKS_SHOWN ? (
              <Pressable
                accessibilityRole="button"
                hitSlop={6}
                onPress={() => setAllChecks((shown) => !shown)}
                style={{ alignSelf: 'flex-start', paddingVertical: 4 }}
              >
                <T size={font.caption} tone="accent" weight="500">
                  {allChecks ? say('Show less') : say('Show {0} more', { 0: hiddenChecks })}
                </T>
              </Pressable>
            ) : null}
          </>
        ) : (
          <T size={font.caption} tone="text2">
            {say('No checks ran yet')}
          </T>
        )}
        {section(say('Changes'), files.length ? String(files.length) : undefined)}
        {files.length ? (
          <View style={{ gap: 2 }}>
            {shownFiles.map((file) => (
              <View
                key={`${file.repoName}/${file.path}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 26 }}
              >
                <T
                  size={font.caption}
                  mono
                  tone={file.status === 'added' ? 'ok' : file.status === 'deleted' ? 'bad' : 'text2'}
                >
                  {FILE_MARK[file.status]}
                </T>
                <T size={font.caption} mono numberOfLines={1} ellipsizeMode="head" style={{ flex: 1 }}>
                  {file.path}
                </T>
              </View>
            ))}
            {files.length > INSPECTOR_FILES_SHOWN ? (
              <Pressable
                accessibilityRole="button"
                hitSlop={6}
                onPress={() => setAllFiles((shown) => !shown)}
                style={{ alignSelf: 'flex-start', paddingVertical: 4 }}
              >
                <T size={font.caption} tone="accent" weight="500">
                  {allFiles ? say('Show less') : say('Show {0} more', { 0: hiddenFiles })}
                </T>
              </Pressable>
            ) : null}
          </View>
        ) : card ? (
          <T size={font.caption} tone="text2">
            {say('No changes yet')}
          </T>
        ) : null}
        <View style={{ paddingTop: space.m, alignItems: 'flex-start' }}>
          <Button
            kind="secondary"
            title={say('Review changes')}
            onPress={() => {
              onClose()
              router.push({ pathname: '/chat/[id]/changes', params: { id: chat.id } })
            }}
          />
        </View>
      </View>
    </Sheet>
  )
}
