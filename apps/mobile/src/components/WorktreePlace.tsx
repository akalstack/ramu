import type { ReactNode } from 'react'
import { View } from 'react-native'
import type { WorktreeWorkspace } from '@ramu/shared/types'
import { worktreeBranch, worktreePath } from '@ramu/shared/workspace/worktreePath'
import { useSay } from '../i18n'
import { Folder, GitBranch } from '../icons'
import { font, space, useTheme } from '../theme'
import { T } from './ui'

function Line({ icon, children }: { icon: ReactNode; children: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
      {icon}
      <T tone="text2" size={font.caption} numberOfLines={1} ellipsizeMode="middle" style={{ flexShrink: 1 }}>
        {children}
      </T>
    </View>
  )
}

/** Where a worktree is, and its branch when that says more, the same as on the desktop (`worktreePath`). */
export function WorktreePlace({ worktree }: { worktree: WorktreeWorkspace }) {
  const say = useSay()
  const { c } = useTheme()
  const path = worktreePath(worktree)
  const branch = worktreeBranch(worktree)
  if (!path)
    return (
      <T tone="text2" size={font.caption}>
        {worktree.branch ?? say('Existing isolated worktree')}
      </T>
    )
  return (
    <>
      <Line icon={<Folder size={12} color={c.text2} />}>{path.start ? `…/${path.end}` : path.end}</Line>
      {branch && (
        <Line icon={<GitBranch size={12} color={c.text2} />}>
          {branch.detached ? say('Detached HEAD') : branch.name}
        </Line>
      )}
    </>
  )
}
