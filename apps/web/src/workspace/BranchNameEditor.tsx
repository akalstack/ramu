import { useCallback, useEffect, useRef, useState } from 'react'
import {
  branchKindOptions,
  branchKindValue,
  retypedBranch,
  validBranchName,
  type BranchChoice,
  type BranchDefaults,
  type BranchKind,
  type BranchNamingIntent,
} from '@ramu/shared/workspaceDefaults'
import { Input } from '@/components/desktop-input'
import { Button } from '@/components/desktop-button'
import { t } from '../i18n'
import { Dropdown } from '../Menu'
import { useHost } from './HostProvider'
import type { WorkModel } from '@ramu/shared/providers/workModel'
import { errorText } from './TaskPane'

export function BranchNameEditor({
  projectId: projectScope,
  title,
  intent,
  choice,
  defaults,
  kind,
  onChange,
  onKindChange,
  busy,
  threadModel,
}: {
  projectId: string
  title: string
  intent: BranchNamingIntent
  choice?: BranchChoice
  /** How the repository names branches, which `kind` replaces for this thread. */
  defaults: BranchDefaults
  kind?: BranchKind
  onChange: (choice?: BranchChoice) => void
  /** Another kind of branch, with the name typed so far moved under it; undefined goes back to the repository's. */
  onKindChange: (kind?: BranchKind, choice?: BranchChoice) => void
  busy: boolean
  /** The model and login the thread will run on, which a branch named Same as thread is named with. */
  threadModel?: WorkModel
}) {
  const { invoke } = useHost()
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const epoch = useRef(0)
  const pending = useRef<string | null>(null)
  const cancel = useCallback(() => {
    epoch.current++
    const requestId = pending.current
    pending.current = null
    if (requestId) void invoke('tasks.cancelBranch', requestId).catch(() => {})
  }, [invoke])
  const intentKey = JSON.stringify([intent, title])
  useEffect(() => {
    cancel()
    setGenerating(false)
    setError(null)
    return () => {
      cancel()
    }
  }, [intentKey, projectScope, cancel])
  useEffect(() => {
    if (busy) {
      cancel()
      setGenerating(false)
    }
  }, [busy, cancel])
  const typed = choice?.source === 'manual' ? choice.name : undefined
  const kinds = branchKindOptions(defaults, kind)
  const pickKind = (value: string) => {
    const next = kinds.find((option) => option.value === value)?.kind
    if (!next) return
    cancel()
    setGenerating(false)
    setError(null)
    const name = typed === undefined ? undefined : retypedBranch(defaults, kind, next, typed)
    onKindChange(
      value === branchKindValue(defaults) ? undefined : next,
      name === undefined ? undefined : { name, source: 'manual' },
    )
  }
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <Dropdown
          className="w-36! shrink-0"
          label={t('Kind of branch')}
          disabled={busy}
          value={branchKindValue(defaults, kind, typed)}
          options={kinds.map((option) => ({
            value: option.value,
            label:
              option.kind.strategy === 'semantic'
                ? t('By type of work')
                : option.kind.strategy === 'custom'
                  ? t('Your own rule')
                  : option.kind.prefix || t('No prefix'),
          }))}
          onChange={pickKind}
        />
        <Input
          className="min-w-0 flex-1"
          aria-label={t('Branch name')}
          maxLength={160}
          disabled={busy}
          value={choice?.name ?? ''}
          placeholder={t('Automatic branch name')}
          aria-invalid={!!choice && !validBranchName(choice.name)}
          onChange={(event) => {
            cancel()
            setGenerating(false)
            setError(null)
            onChange(event.target.value ? { name: event.target.value, source: 'manual' } : undefined)
          }}
        />
      </div>
      {intent.strategy !== 'fixed' && (
        <>
          {!choice && (
            <p>{t('This preview may change until a name is generated. Sending generates one automatically.')}</p>
          )}
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || generating || !title}
            title={title ? undefined : t('Write the first message, then generate a name from it.')}
            onClick={async () => {
              const token = ++epoch.current
              const requestId = crypto.randomUUID()
              pending.current = requestId
              setGenerating(true)
              setError(null)
              try {
                const result = await invoke('tasks.generateBranch', projectScope, title, intent, requestId, threadModel)
                if (token === epoch.current) onChange(result)
              } catch (cause) {
                if (token === epoch.current) setError(errorText(cause))
              } finally {
                if (token === epoch.current) {
                  pending.current = null
                  setGenerating(false)
                }
              }
            }}
          >
            {t(generating ? 'Generating…' : 'Generate name')}
          </Button>
          {generating && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                cancel()
                setGenerating(false)
              }}
            >
              {t('Cancel')}
            </Button>
          )}
        </>
      )}
      {choice?.source === 'fallback' && <p role="status">{t('Used default branch name')}</p>}
      {error && (
        <p role="alert" className="text-bad">
          {error}
        </p>
      )}
    </div>
  )
}
