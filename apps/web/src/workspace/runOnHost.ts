import { useEffect, useState } from 'react'
import { prepareRunOn } from '@ramu/shared/runOnHost'
import { providerName } from '@ramu/shared/providers/providers'
import type { AgentProvider, Computer } from '@ramu/shared/types'
import { notify } from '@/components/app-toaster'
import { notifyError } from '../chat/Notifications'
import { t } from '../i18n'
import { invoke, invokeOn } from '../ipc'
import { errorText } from '../lib/errors'

const newCloneId = () => `runon-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
const callOn = (host: string, method: string, ...args: unknown[]) =>
  (invokeOn as (host: string, method: string, ...args: unknown[]) => Promise<unknown>)(host, method, ...args)

/** Aliases from this computer's ~/.ssh/config not added as hosts yet; empty where the app can't read them. */
export function useSshAliases(computers: readonly Computer[] | undefined): string[] {
  const [aliases, setAliases] = useState<string[]>([])
  useEffect(() => {
    void invoke('computers.sshHosts').then(
      (found) => setAliases(found.filter((alias) => !alias.startsWith('wsl:'))),
      () => setAliases([]),
    )
  }, [])
  const added = new Set((computers ?? []).map((computer) => computer.ssh).filter(Boolean))
  return aliases.filter((alias) => !added.has(alias))
}

/** Adds an SSH host, starting Ramu there through the person's own ssh setup, and returns its id. Null when it failed. */
export async function connectSshHost(alias: string): Promise<string | null> {
  const toast = notify.add({ type: 'loading', title: t('Connecting to {host}…', { host: alias }), timeout: 0 })
  try {
    const listed = await invoke('computers.pairSsh', alias)
    return listed.computers.find((computer) => computer.ssh === alias)?.id ?? null
  } catch (error) {
    notifyError(errorText(error), alias)
    return null
  } finally {
    notify.close(toast)
  }
}

/**
 * The project's counterpart on `target`, cloned there first when that host lacks it, after checking the agent CLI the
 * thread would run. Null when it can't run there; the reason is shown.
 */
export async function bringProjectTo(input: {
  from: string
  project: { id: string; name: string; repository?: string | null }
  target: { id: string; name: string }
  provider: AgentProvider
}): Promise<string | null> {
  const cloneId = newCloneId()
  const toast = notify.add({
    type: 'loading',
    title: t('Getting {project} ready on {host}…', { project: input.project.name, host: input.target.name }),
    timeout: 0,
  })
  const timer = setInterval(
    () =>
      void callOn(input.target.id, 'folders.cloneProgress', cloneId).then(
        (step) => {
          const progress = step as { percent: number | null } | null
          if (progress?.percent != null)
            notify.update(toast, {
              title: t('Cloning {project} on {host}… {percent}%', {
                project: input.project.name,
                host: input.target.name,
                percent: progress.percent,
              }),
            })
        },
        () => {},
      ),
    1000,
  )
  try {
    const outcome = await prepareRunOn(callOn, {
      from: input.from,
      project: input.project,
      target: input.target.id,
      provider: input.provider,
      cloneId,
    })
    if (outcome.kind === 'ready') return outcome.projectId
    notifyError(
      outcome.kind === 'missing-provider'
        ? outcome.installCommand
          ? t('{agent} is not installed on {host}. Install it there with: {command}', {
              agent: providerName(outcome.provider),
              host: input.target.name,
              command: outcome.installCommand,
            })
          : t('{agent} is not installed on {host}. Install it there, then try again.', {
              agent: providerName(outcome.provider),
              host: input.target.name,
            })
        : t('{project} has no remote to clone it from, so it can’t run on {host}. Push it to a Git server first.', {
            project: input.project.name,
            host: input.target.name,
          }),
      input.target.name,
    )
    return null
  } catch (error) {
    notifyError(errorText(error), input.target.name)
    return null
  } finally {
    clearInterval(timer)
    notify.close(toast)
  }
}
