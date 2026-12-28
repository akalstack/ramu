import { t, useLanguage } from '../i18n'
import { GitBranch, RepositoryGlyph } from '@/icons'
import { useEffect } from 'react'
import type { GitBranchInfo } from '@ramu/shared/types'
import { branchSections, worktreePlaces } from '@ramu/shared/branchSections'
import type { ComboboxOption } from '@/components/combobox'

/**
 * The branch picker's rows: the branch checked out here first, then the branches to switch to, then the ones another
 * worktree has checked out, which are shown with where they are but cannot be chosen, since Git would refuse.
 */
export function branchOptions(
  branches: readonly GitBranchInfo[],
  current: string | null,
  cwd: string,
): ComboboxOption[] {
  const sections = branchSections(branches, current)
  const places = worktreePlaces(
    sections.elsewhere.map((branch) => branch.worktree),
    cwd,
  )
  const row = (branch: GitBranchInfo, group?: string): ComboboxOption => ({
    value: branch.name,
    label: branch.name,
    title: branch.name,
    icon: <GitBranch size={13} className="text-muted-foreground" aria-hidden />,
    ...(group ? { group } : {}),
  })
  return [
    ...(sections.current ? [row(sections.current)] : []),
    ...sections.branches.map((branch) => row(branch, t('Branches'))),
    ...sections.elsewhere.map((branch) => {
      const place = places.get(branch.worktree) ?? branch.worktree
      const detail = t('Checked out in {0}', { '0': place })
      return {
        ...row(branch, t('In other worktrees')),
        detail,
        icon: <RepositoryGlyph size={13} className="text-muted-foreground" aria-hidden />,
        title: `${branch.name}\n${t('Checked out in {0}. Open that worktree to work on it.', { '0': branch.worktree })}`,
        ariaLabel: `${branch.name}, ${detail}`,
        disabled: true,
      }
    }),
  ]
}

/**
 * Tells the host this repository is in view: on opening, on window focus and each minute while focused. The host decides
 * whether a fetch is due, so these visits stay cheap and switching projects repeats nothing. Failures stay quiet.
 */
export function useAutoFetch(visit: ((opening: boolean) => Promise<unknown>) | null) {
  useLanguage()
  useEffect(() => {
    if (!visit) return
    const run = (opening: boolean) => {
      if (document.hasFocus()) void visit(opening).catch(() => {})
    }
    const tick = () => run(false)
    run(true)
    const timer = setInterval(tick, 60_000)
    window.addEventListener('focus', tick)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', tick)
    }
  }, [visit])
}
