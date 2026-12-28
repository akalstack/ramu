import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

it('renders the desktop Threads section as a flat list without project folder groups', () => {
  const sidebar = source('navigation/SidebarThreads.tsx')
  expect(sidebar).toContain('<ThreadRows')
  expect(sidebar).not.toContain('ProjectFolder')
  expect(sidebar).not.toContain('ProjectThreads')
})

it('draws the shared project menu everywhere a project has one', () => {
  expect(source('settings/ProjectSettings.tsx')).toContain('useProjectMenu(project, { leave })')
  // The title bar's ⋯ adds nothing; it only lists the worktrees in the window's own dialog.
  expect(
    source('workspace/ProjectActions.tsx').match(
      /= useProjectMenu\(project, \{ manageWorktrees: openWorktreeManager \}\)/g,
    ),
  ).toHaveLength(1)
})
