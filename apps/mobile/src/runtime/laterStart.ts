import { currentBranchChoice, resolveCheckoutMode } from '@ramu/shared/workspaceDefaults'
import type { RamuMethods } from '@ramu/shared/api'
import type { OutboxItem } from './store'

type Options = ReturnType<RamuMethods['tasks.workspaceOptions']>

/** What a thread started while its host was away left for the host, asked once it is back. */
export interface LaterHost {
  /** The host's own id of the project the message belongs to, or null when no single project does. */
  route(): Promise<string | null>
  options(projectId: string): Promise<Options>
}

export type LaterStart = Pick<
  OutboxItem,
  'projectId' | 'checkout' | 'branchNaming' | 'branchChoice' | 'branchPrefix' | 'later'
>

/**
 * Decides what was left for the host: the project when it was Auto (none when no single one fits, as on the desktop),
 * and where the thread works, as the host's settings say now. It only reads, so it can be asked again until its answer
 * is saved; the thread is made from that saved answer.
 */
export async function settleLater(
  item: Pick<OutboxItem, 'later' | 'projectId' | 'text'>,
  host: LaterHost,
  ids: { none: string; raw(id: string): string; scoped(id: string): string },
): Promise<LaterStart> {
  const routed = item.later === 'project' ? await host.route() : null
  const projectId = item.later === 'project' ? (routed ? ids.scoped(routed) : ids.none) : item.projectId!
  if (projectId === ids.none) return { projectId, checkout: 'current', later: undefined }
  const options = await host.options(ids.raw(projectId))
  const { mode } = resolveCheckoutMode({
    defaultMode: options.defaultCheckoutMode ?? 'current',
    worktreeUnavailable: options.worktreeUnavailable,
  })
  if (mode === 'current') return { projectId, checkout: 'current', later: undefined }
  const branchNaming = {
    strategy: options.branchNaming ?? ('fixed' as const),
    instructions: options.branchInstructions ?? '',
    prompt: item.text.slice(0, 6000),
  }
  return {
    projectId,
    checkout: 'worktree',
    branchNaming,
    branchChoice: currentBranchChoice(
      undefined,
      item.text.split('\n')[0]!.slice(0, 60) || 'Discuss attachments',
      branchNaming,
    ),
    branchPrefix: options.branchPrefix ?? 'ramu/',
    later: undefined,
  }
}
