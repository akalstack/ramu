import { useEffect, useState } from 'react'
import { ciSetupPrompt, type CiPreview } from '@ramu/shared/ciWorkflow'
import type { Project, Repository } from '@ramu/shared/types'
import { Checkbox } from '@/components/desktop-checkbox'
import { RowButton } from '@/components/row-button'
import { Dialog } from '../../Menu'
import { t, useLanguage } from '../../i18n'
import { errorText } from '../../lib/errors'
import { useModelSets } from '../../models/ModelSets'
import { useHost } from '../../workspace/HostProvider'
import { useWorkspace, useWorkspaceOf } from '../../workspace/workspace'

/** Set up CI for one repository of a project by starting an agent thread that writes and verifies the workflow. */
function useCiSetup(
  projectId: string,
  repos: Repository[],
  repoId: string | null,
  onClose: () => void,
  onOpened?: (taskId: string, sessionId: string) => void,
) {
  const host = useHost()
  const ws = useWorkspace()
  const hostWs = useWorkspaceOf(host.id) ?? ws
  const { initialSettings } = useModelSets()
  const [preview, setPreview] = useState<{ repoId: string; value: CiPreview } | null>(null)
  const [problem, setProblem] = useState<{ repoId: string; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** The person's choice for the selected repository; until they make one, the repository's default applies. */
  const [requireChoice, setRequireChoice] = useState<{ repoId: string; value: boolean } | null>(null)

  useEffect(() => {
    if (!repoId) return
    let current = true
    host.invoke('ci.preview', projectId, repoId).then(
      (value) => current && setPreview({ repoId, value }),
      (reason) => current && setProblem({ repoId, message: errorText(reason) }),
    )
    return () => {
      current = false
    }
  }, [host, projectId, repoId])

  const current = preview?.repoId === repoId ? preview.value : null
  const repo = repos.find((entry) => entry.id === repoId) ?? null
  const chosen = requireChoice?.repoId === repoId ? requireChoice.value : null
  const requireCi = (current?.forge === 'github' || current?.forge === 'gitlab') && (chosen ?? current.requireByDefault)

  const setUp = async () => {
    if (!repoId || !current || !repo) return
    setBusy(true)
    setError(null)
    const title = repos.length > 1 ? t('Set up CI for {0}', { 0: repo.name }) : t('Set up CI')
    const prompt = ciSetupPrompt({
      repoName: repo.name,
      forge: current.forge,
      path: current.path,
      defaultBranch: current.defaultBranch,
      exists: current.exists,
      requireCi,
      multiRepo: repos.length > 1,
    })
    let taskId: string | null = null
    try {
      const task = await host.invoke('tasks.create', {
        projectId,
        title,
        mode: 'worktree',
      })
      taskId = task.id
      const bindings = await host.invoke('tasks.setup', task.id)
      const failed = bindings.find((binding) => binding.setupState === 'failed')
      if (failed) throw new Error(failed.setupError || t('Workspace setup failed'))
      if (requireCi) await host.invoke('ci.requireOnPullRequest', task.id, projectId, repoId)
      const session = await host.invoke('agent.start', task.id, prompt, initialSettings, [], [])
      await hostWs.refresh()
      onClose()
      if (onOpened) {
        onOpened(task.id, session.id)
      } else {
        ws.openTask(task.id)
        ws.openView(task.id, { kind: 'agent', sessionId: session.id })
      }
    } catch (reason) {
      if (taskId) {
        await host.invoke('tasks.delete', taskId, true).catch(() => {})
        await hostWs.refresh().catch(() => {})
      }
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }

  return {
    preview: current,
    problem: problem?.repoId === repoId ? problem.message : null,
    requireCi,
    setRequireCi: (value: boolean) => repoId && setRequireChoice({ repoId, value }),
    busy,
    error,
    setUp,
  }
}

type CiSetupState = ReturnType<typeof useCiSetup>

function CiSummary({ state }: { state: CiSetupState }) {
  const { preview, problem } = state
  if (problem) return <p className="text-caption text-muted-foreground">{problem}</p>
  if (!preview) return <p className="text-caption text-muted-foreground">{t('Checking…')}</p>
  return (
    <>
      <p className="text-caption">
        {preview.exists
          ? t(
              '{0} already has {1}. An agent can inspect it, update the workflow in a pull request, and make sure CI passes.',
              { 0: preview.defaultBranch, 1: preview.path },
            )
          : t(
              'An agent will inspect the repository, write {0}, open a pull request into {1}, and fix the workflow until CI passes.',
              { 0: preview.path, 1: preview.defaultBranch },
            )}
      </p>
      {(preview.forge === 'github' || preview.forge === 'gitlab') && (
        <label className="mt-3 flex items-center gap-2 text-caption">
          <Checkbox checked={state.requireCi} onCheckedChange={(checked) => state.setRequireCi(checked === true)} />
          {t('Require CI to pass before merging into {0}', { 0: preview.defaultBranch })}
        </label>
      )}
    </>
  )
}

export function CiSetupDialog({
  project,
  repos,
  onClose,
  onOpened,
}: {
  project: Pick<Project, 'id' | 'name'>
  repos: Repository[]
  onClose: () => void
  onOpened?: (taskId: string, sessionId: string) => void
}) {
  useLanguage()
  const [repoId, setRepoId] = useState<string | null>(repos[0]?.id ?? null)
  const state = useCiSetup(project.id, repos, repoId, onClose, onOpened)
  const ready = !!state.preview
  return (
    <Dialog
      title={t('Set up CI for {0}', { 0: project.name })}
      confirmLabel={state.busy ? t('Starting…') : ready ? t('Set up with AI') : t('Done')}
      confirmDisabled={!state.preview && !state.problem && !!repoId}
      busy={state.busy}
      error={state.error}
      onCancel={onClose}
      onConfirm={() => (ready ? void state.setUp() : onClose())}
    >
      {repos.length > 1 && (
        <div role="radiogroup" aria-label={t('Repository')} className="mb-3 flex flex-col gap-0.5">
          {repos.map((repo) => (
            <RowButton
              key={repo.id}
              role="radio"
              aria-checked={repoId === repo.id}
              aria-pressed={repoId === repo.id}
              onClick={() => setRepoId(repo.id)}
            >
              <span className="flex-1 text-foreground">{repo.name}</span>
            </RowButton>
          ))}
        </div>
      )}
      {repoId ? (
        <CiSummary state={state} />
      ) : (
        <p className="text-caption text-muted-foreground">{t('Connect a repository to this project first.')}</p>
      )}
    </Dialog>
  )
}
