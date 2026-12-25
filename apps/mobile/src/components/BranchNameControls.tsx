import { ActionError } from './Screen'
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { GitBranch } from '../icons'
import type { RamuMethods } from '@ramu/shared/api'
import type { WorktreePlanEntry } from '@ramu/shared/types'
import {
  branchKindOptions,
  branchKindValue,
  retypedBranch,
  validBranchName,
  type BranchChoice,
  type BranchDefaults,
  type BranchKind,
  type BranchKindOption,
  type BranchNamingIntent,
} from '@ramu/shared/workspaceDefaults'
import { useStore } from '../runtime/store'
import { useSay, useT } from '../i18n'
import { space } from '../theme'
import { Button, T, TextField } from './ui'
import { SheetGroup, SheetOption } from './SheetOptions'
import { correlationId } from '../runtime/correlationId'

/** Optional details in the existing workspace picker. Neither action allocates a thread or worktree. */
export function BranchNameControls({
  host,
  projectId,
  title,
  intent,
  branchPrefix,
  defaults,
  kind,
  choice,
  online,
  onChange,
  onKindChange,
  onReview,
}: {
  host: string
  projectId: string
  title: string
  intent: BranchNamingIntent
  branchPrefix: string
  /** How the repository names branches, which `kind` replaces for this thread. */
  defaults: BranchDefaults
  kind?: BranchKind
  choice?: BranchChoice
  online: boolean
  onChange: (choice?: BranchChoice) => void
  /** Another kind of branch, with the name typed so far moved under it; undefined goes back to the repository's. */
  onKindChange: (kind?: BranchKind, choice?: BranchChoice) => void
  onReview: (plan: WorktreePlanEntry[]) => void
}) {
  const t = useT()
  const say = useSay()
  const [pickingKind, setPickingKind] = useState(false)
  const store = useStore()
  const latest = useRef(store)
  latest.current = store
  const [busy, setBusy] = useState<'generate' | 'preview' | null>(null)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<{ key: string; rows: WorktreePlanEntry[] } | null>(null)
  const running = useRef(false)
  const epoch = useRef(0)
  const pending = useRef<{ host: string; id: string } | null>(null)
  const inputKey = JSON.stringify([host, projectId, title, intent, branchPrefix, choice, online])
  const plan = preview?.key === inputKey ? preview.rows : null
  // Invalidate during render, before effect cleanup, so an old response cannot win a scope switch.
  const scope = useRef(inputKey)
  if (scope.current !== inputKey) {
    scope.current = inputKey
    epoch.current++
  }
  const cancel = () => {
    epoch.current++
    running.current = false
    const request = pending.current
    pending.current = null
    if (request) void latest.current.invoke(request.host, 'tasks.cancelBranch', request.id).catch(() => {})
  }
  useEffect(() => {
    cancel()
    setBusy(null)
    setError('')
    setPreview(null)
    return cancel
    // Cancellation uses refs so it stays bound to the host that owns the request.
  }, [inputKey])
  const invalid = !!choice && !validBranchName(choice.name)
  const run = async (action: 'generate' | 'preview') => {
    if (!online || running.current || !title.trim() || (action === 'preview' && invalid)) return
    cancel()
    running.current = true
    const token = epoch.current
    const key = inputKey
    setBusy(action)
    setError('')
    setPreview(null)
    const active = () => token === epoch.current && scope.current === key
    try {
      if (action === 'generate') {
        const id = correlationId()
        pending.current = { host, id }
        const result = await latest.current.invoke(host, 'tasks.generateBranch', projectId, title, intent, id)
        if (active()) {
          if (!validBranchName(result.name) || result.name.length > 160) throw new Error(t.branchNameInvalid)
          onChange(result)
        }
      } else {
        const repos = await latest.current.invoke(host, 'repos.list', projectId)
        if (!active()) return
        const args: Parameters<RamuMethods['tasks.plan']> = [
          projectId,
          title,
          repos.map((repo) => repo.id),
          choice,
          { branchPrefix, strategy: intent.strategy },
        ]
        const result = await latest.current.invoke(host, 'tasks.plan', ...args)
        if (active()) setPreview({ key, rows: result })
      }
    } catch (reason) {
      if (active()) setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      if (active()) {
        pending.current = null
        running.current = false
        setBusy(null)
      }
    }
  }
  const typed = choice?.source === 'manual' ? choice.name : undefined
  const kinds = branchKindOptions(defaults, kind)
  const picked = branchKindValue(defaults, kind, typed)
  const kindLabel = ({ kind: option }: BranchKindOption) =>
    option.strategy === 'semantic'
      ? say('By type of work')
      : option.strategy === 'custom'
        ? say('Your own rule')
        : option.prefix || say('No prefix')
  const current = kinds.find((option) => option.value === picked)
  return (
    <View style={{ paddingHorizontal: space.l, gap: space.m }}>
      <SheetGroup>
        <SheetOption
          icon={GitBranch}
          title={say('Kind of branch')}
          help={current ? kindLabel(current) : undefined}
          onPress={() => setPickingKind((open) => !open)}
        />
        {pickingKind
          ? kinds.map((option) => (
              <SheetOption
                key={option.value}
                title={kindLabel(option)}
                selected={option.value === picked}
                onPress={() => {
                  setPickingKind(false)
                  const name = typed === undefined ? undefined : retypedBranch(defaults, kind, option.kind, typed)
                  onKindChange(
                    option.value === branchKindValue(defaults) ? undefined : option.kind,
                    name === undefined ? undefined : { name, source: 'manual' },
                  )
                }}
              />
            ))
          : null}
      </SheetGroup>
      <T weight="500">{t.branchName}</T>
      <TextField
        value={choice?.name ?? ''}
        maxLength={160}
        accessibilityLabel={t.branchName}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={t.branchNameAutomatic}
        onChangeText={(name) => {
          cancel()
          setBusy(null)
          setPreview(null)
          setError('')
          onChange(name ? { name, source: 'manual' } : undefined)
        }}
      />
      {invalid ? (
        <T tone="bad" accessibilityRole="alert">
          {t.branchNameInvalid}
        </T>
      ) : null}
      {choice?.source === 'fallback' ? <T tone="text2">{t.branchNameFallback}</T> : null}
      {!online ? <T tone="text2">{t.branchNameOffline}</T> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.m }}>
        {intent.strategy !== 'fixed' ? (
          <Button
            title={t.branchNameGenerate}
            disabled={!online || !!busy || !title.trim()}
            onPress={() => void run('generate')}
          />
        ) : null}
        <Button
          title={t.branchNamePreview}
          kind="ghost"
          disabled={!online || !!busy || invalid || !title.trim()}
          onPress={() => void run('preview')}
        />
        {busy ? (
          <Button
            title={t.cancel}
            kind="ghost"
            onPress={() => {
              cancel()
              setBusy(null)
            }}
          />
        ) : null}
      </View>
      {error ? <ActionError>{error}</ActionError> : null}
      {plan ? (
        <View style={{ gap: space.s }}>
          <T tone="text2">{t.branchNameProvisional}</T>
          <Button
            title={t.branchKeepBases}
            disabled={!plan.length || plan.some((entry) => !entry.baseOid)}
            onPress={() => {
              if (scope.current === inputKey) onReview(plan.map((entry) => ({ ...entry })))
            }}
          />
          {plan.map((entry) => (
            <View key={entry.repoId}>
              <T weight="500">
                {entry.repoName}: {entry.taskBranch}
              </T>
              <T tone="text2">
                {entry.baseRef} · {entry.baseOid?.slice(0, 12)}
              </T>
              <T tone="text2" selectable>
                {entry.path}
              </T>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  )
}
