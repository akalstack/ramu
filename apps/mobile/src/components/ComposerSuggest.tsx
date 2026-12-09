import { Spinner } from './Spinner'
import { useSay } from '../i18n'
import { useEffect, useMemo, useState } from 'react'
import { Alert, Pressable, ScrollView, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Command, FileText, Sparkles } from '../icons'
import type { AgentProvider, ProviderCatalog, SkillInfo } from '@ramu/shared/types'
import { acceptComposerTrigger, composerTrigger } from '@ramu/shared/chat/composerTrigger'
import { modelHandle } from '@ramu/shared/chat/modelChoice'
import { skillHelperLabel } from '@ramu/shared/chat/skillHelper'
import { modelLabel } from '@ramu/shared/providers/modelLabel'
import type { TranslationValues } from '@ramu/shared/i18n'
import { font, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { workHref } from '../runtime/places'
import { ProviderIcon } from './Logos'
import { T, tap } from './ui'

export interface Choice {
  id: string
  label: string
  description: string
  kind: 'Command' | 'Skill' | 'Learned skill' | 'File' | 'Model'
  insertion?: string
  file?: { repoId: string; path: string }
  /** A model's provider, whose mark the row shows. */
  provider?: AgentProvider
  run?: () => void
}

/**
 * What `@` and a name asks as a helper: the host's models by handle, then its skills, each run with the rest of the
 * message. A model's handle wins over a skill of the same name, so that skill is left out. Nothing until a letter is typed,
 * so `@` alone still lists files first.
 */
export function helperChoices(
  query: string,
  catalogs: readonly ProviderCatalog[],
  skills: readonly SkillInfo[],
  say: (text: string, values?: TranslationValues) => string,
): Choice[] {
  if (!query) return []
  const models = catalogs.flatMap((catalog) => catalog.models)
  const handles = new Set<string>()
  const modelChoices: Choice[] = []
  for (const model of models) {
    const handle = modelHandle(model)
    if (model.isLegacy || handles.has(handle)) continue
    handles.add(handle)
    if (!handle.includes(query)) continue
    modelChoices.push({
      id: `model:${handle}`,
      label: `@${handle}`,
      description: `${modelLabel(model).name} · ${say('Ask this model as a helper')}`,
      kind: 'Model',
      insertion: `@${handle} `,
      provider: model.provider,
    })
  }
  const skillChoices = skills
    .filter((skill) => !handles.has(skill.name) && skill.name.toLowerCase().includes(query))
    .map((skill): Choice => {
      const runs = skillHelperLabel(skill, models, say)
      return {
        id: `helper:${skill.path}`,
        label: `@${skill.name}`,
        description: [
          runs ? say('Runs as a helper on {0}', { 0: runs }) : say('Runs as a helper on the thread’s model'),
          skill.readOnly ? say('Only reads') : null,
        ]
          .filter(Boolean)
          .join(' · '),
        kind: skill.learned ? 'Learned skill' : 'Skill',
        insertion: `@${skill.name} `,
      }
    })
  return [...modelChoices, ...skillChoices]
}

interface Loaded {
  computerId: string
  scope: string
  files: { repoId: string; path: string }[]
  skills: SkillInfo[]
  names: Record<string, string>
}

/**
 * The desktop composer's `/` and `@` pickers: commands and skills after a slash, files after an at-sign. The trigger is the
 * word at the caret; choosing an entry replaces it. Files and skills come from the computer for the chat's workspace.
 */
export function useComposerSuggest({
  computerId,
  scope,
  chatId,
  onMcp,
  compact,
  text,
  caret,
  onSecret,
}: {
  computerId: string
  scope?: string
  chatId?: string
  onMcp?: () => void
  /** The thread's provider summarizes its own context when sent `/compact`. */
  compact?: boolean
  text: string
  caret: number
  /** Opens the masked secret sheet for `/secret`; absent where the phone cannot send. */
  onSecret?: () => void
}) {
  const store = useStore()
  const say = useSay()
  const router = useRouter()
  const [loaded, setLoaded] = useState<Loaded>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [dismissed, setDismissed] = useState<string | null>(null)
  const trigger = composerTrigger(text, caret)
  const mode = trigger?.mode
  const query = (trigger?.query ?? '').toLowerCase()
  const signature = `${caret}:${mode}:${query}`
  const visible = Boolean(mode) && dismissed !== signature
  const online = store.isOnline(computerId)
  const offersSecret = !!onSecret
  useEffect(() => {
    setDismissed(null)
  }, [mode, query])
  useEffect(() => {
    if (!visible || !scope || (loaded?.scope === scope && loaded.computerId === computerId)) return
    if (!online) {
      setError(say('Reconnect this host to browse its files and skills.'))
      return
    }
    let alive = true
    setLoading(true)
    setError(undefined)
    void Promise.all([
      store.invoke(computerId, 'files.all', scope),
      store.invoke(computerId, 'skills.list', scope),
      store.invoke(computerId, 'tasks.bindings', scope),
    ])
      .then(
        ([files, skills, bindings]) => {
          if (alive)
            setLoaded({
              computerId,
              scope,
              files,
              skills,
              names: Object.fromEntries(bindings.map((b) => [b.repoId, b.repoName])),
            })
        },
        (e) => {
          if (alive) setError(e instanceof Error ? e.message : String(e))
        },
      )
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [visible, scope, online, computerId] by design; the values it reads beyond these are current as of that run
  }, [visible, scope, online, computerId])
  const data = loaded && loaded.scope === scope && loaded.computerId === computerId ? loaded : undefined

  const choices = useMemo<Choice[]>(() => {
    if (!mode) return []
    const go = (to: Parameters<typeof router.push>[0]) => () => router.push(to)
    // A tab is gone to, not pushed over the thread.
    const goTab = (to: Parameters<typeof router.navigate>[0]) => () => router.navigate(to)
    const commands: Choice[] = [
      { id: 'new', label: '/new', description: say('Start a new thread'), kind: 'Command', run: go('/new') },
      {
        id: 'goal',
        label: '/goal',
        description: say('Keep working until a goal is complete'),
        kind: 'Command',
        insertion: '/goal ',
      },
      ...(onSecret
        ? [
            {
              id: 'secret',
              label: '/secret',
              description: say('Give the agent a secret without putting it in the message'),
              kind: 'Command' as const,
              insertion: '',
              run: onSecret,
            },
          ]
        : []),
      ...(chatId
        ? [
            {
              id: 'goal-pause',
              label: '/goal pause',
              description: say('Pause goal'),
              kind: 'Command' as const,
              insertion: '/goal pause',
            },
            {
              id: 'goal-resume',
              label: '/goal resume',
              description: say('Resume goal'),
              kind: 'Command' as const,
              insertion: '/goal resume',
            },
            {
              id: 'goal-clear',
              label: '/goal clear',
              description: say('Clear goal'),
              kind: 'Command' as const,
              insertion: '/goal clear',
            },
          ]
        : []),
      ...(chatId
        ? [
            {
              id: 'mcp',
              label: '/mcp',
              description: say('Show MCP connection status'),
              kind: 'Command' as const,
              // The thread's own servers, where one is signed in, as the desktop's /mcp opens.
              run: onMcp ?? go({ pathname: '/settings/[section]', params: { section: 'connectors' } }),
            },
            {
              id: 'clear',
              label: '/clear',
              description: say('Start this thread over; the earlier conversation is kept under Archived'),
              kind: 'Command' as const,
              insertion: '/clear',
            },
            ...(compact
              ? [
                  {
                    id: 'compact',
                    label: '/compact',
                    description: say('Summarize the conversation to free up context'),
                    kind: 'Command' as const,
                    insertion: '/compact',
                  },
                ]
              : []),
            {
              id: 'aside',
              label: '/aside',
              description: say('Ask a side question without interrupting the thread'),
              kind: 'Command' as const,
              insertion: '/aside ',
            },
            {
              id: 'btw',
              label: '/btw',
              description: say('Same as /aside: ask without interrupting the thread'),
              kind: 'Command' as const,
              insertion: '/btw ',
            },
            {
              id: 'changes',
              label: '/changes',
              description: say('Open the thread’s changed files'),
              kind: 'Command' as const,
              run: go({ pathname: '/chat/[id]/changes', params: { id: chatId } }),
            },
          ]
        : []),
      {
        id: 'routine',
        label: '/routine',
        description: say('Create a routine through the agent'),
        kind: 'Command',
        insertion: say('Create a routine for: '),
      },
      {
        id: 'routines',
        label: '/routines',
        description: say('Open routines and run history'),
        kind: 'Command',
        run: goTab(workHref('routines')),
      },
      {
        id: 'settings',
        label: '/settings',
        description: say('Open app settings'),
        kind: 'Command',
        run: goTab('/settings'),
      },
      ...(store.appPreferences[computerId]?.memory.enabled === false
        ? []
        : [
            {
              id: 'remember',
              label: '/remember',
              description: say('Save something to shared memory'),
              kind: 'Command' as const,
              insertion: say('Remember this for future threads: '),
            },
            {
              id: 'forget',
              label: '/forget',
              description: say('Ask the agent to forget a memory'),
              kind: 'Command' as const,
              insertion: say('Forget this memory: '),
            },
            {
              id: 'memory',
              label: '/memory',
              description: say('Open saved memories'),
              kind: 'Command' as const,
              run: go({ pathname: '/settings/[section]', params: { section: 'memory' } }),
            },
          ]),
      {
        id: 'learn',
        label: '/learn',
        description: say('Review recent threads for lessons and skills now'),
        kind: 'Command',
        run: () => {
          store.invoke(computerId, 'learning.run').then(
            () => Alert.alert(say('Learning started'), say('Ramu is reviewing recent threads on the host.')),
            (e) => Alert.alert(say('Could not start learning'), e instanceof Error ? e.message : String(e)),
          )
        },
      },
    ]
    const names = data?.names ?? {}
    const options: Choice[] =
      mode === '@'
        ? [
            ...helperChoices(query, store.catalogs[computerId] ?? [], data?.skills ?? [], say),
            ...(data?.files ?? []).map((file) => ({
              id: `${file.repoId}:${file.path}`,
              label: `${names[file.repoId] ?? ''}${names[file.repoId] ? '/' : ''}${file.path}`,
              description: say('Add file context'),
              kind: 'File' as const,
              insertion: `@"${names[file.repoId] ? `${names[file.repoId]}/` : ''}${file.path}" `,
              file,
            })),
          ]
        : [
            ...(mode === '/' ? commands : []),
            ...(data?.skills ?? []).map((s): Choice => ({
              id: `skill:${s.path}`,
              label: `${mode}${s.name}`,
              description: s.description,
              kind: s.learned ? 'Learned skill' : 'Skill',
              insertion: `$${s.name} `,
            })),
          ]
    return options
      .filter((choice) => `${choice.label} ${choice.description}`.toLowerCase().includes(query))
      .slice(0, 30)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [mode, query, data, chatId, compact, computerId, the host's models, language, whether /secret is offered] by design; the values it reads beyond these are current as of that run
  }, [mode, query, data, chatId, compact, computerId, store.catalogs[computerId], store.language, offersSecret])

  return {
    // `$` is ordinary text unless a skill matches, so it never shows an empty picker.
    visible: visible && !(mode === '$' && !loading && choices.length === 0),
    choices,
    loading,
    error,
    dismiss: () => setDismissed(signature),
    /** Replaces the typed trigger with the choice; the caller stores the result. */
    choose(choice: Choice) {
      const insertion = choice.insertion ?? ''
      choice.run?.()
      setDismissed(signature)
      const next = trigger ? acceptComposerTrigger(text, caret, trigger, insertion) : { value: text, caret }
      return {
        text: next.value,
        caret: next.caret,
        file: choice.file,
        insertion,
      }
    },
  }
}

export function SuggestionList({
  choices,
  loading,
  error,
  onChoose,
}: {
  choices: Choice[]
  loading: boolean
  error?: string
  onChoose: (choice: Choice) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  return (
    <View style={{ maxHeight: 232, borderBottomWidth: 0.5, borderBottomColor: c.line2 }}>
      <ScrollView keyboardShouldPersistTaps="always" keyboardDismissMode="none" nestedScrollEnabled>
        {choices.map((choice) => (
          <Pressable
            key={choice.id}
            accessibilityRole="button"
            accessibilityLabel={`${choice.label}. ${choice.description}`}
            onPress={() => {
              tap()
              onChoose(choice)
            }}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.m,
              paddingHorizontal: space.l,
              paddingVertical: 9,
              backgroundColor: pressed ? c.pressed : 'transparent',
            })}
          >
            {choice.provider ? (
              <ProviderIcon provider={choice.provider} size={15} />
            ) : choice.kind === 'File' ? (
              <FileText size={15} color={c.text2} />
            ) : choice.kind === 'Skill' || choice.kind === 'Learned skill' ? (
              <Sparkles size={15} color={c.accent} />
            ) : (
              <Command size={15} color={c.text2} />
            )}
            <View style={{ flex: 1 }}>
              <T
                size={font.control}
                weight="500"
                mono={choice.kind === 'Command' || choice.kind === 'File'}
                numberOfLines={1}
              >
                {choice.label}
              </T>
              <T size={font.caption} tone="text2" numberOfLines={1}>
                {choice.description}
              </T>
            </View>
            <T size={font.caption} tone="text3">
              {say(choice.kind)}
            </T>
          </Pressable>
        ))}
        {loading ? <Spinner style={{ padding: space.m }} /> : null}
        {error ? (
          <T size={font.caption} tone="text2" style={{ padding: space.m }}>
            {error}
          </T>
        ) : null}
        {!loading && !error && !choices.length ? (
          <T size={font.caption} tone="text2" style={{ padding: space.m }}>
            {say('Nothing matches.')}
          </T>
        ) : null}
      </ScrollView>
    </View>
  )
}
