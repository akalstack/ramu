import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

it('renders the desktop Threads section as a flat list without project folder groups', () => {
  const sidebar = source('navigation/SidebarThreads.tsx')
  expect(sidebar).toContain('<ThreadRows tasks={rest} {...props} />')
  expect(sidebar).not.toContain('ProjectFolder')
  expect(sidebar).not.toContain('ProjectThreads')
  expect(sidebar).toContain('list.doneCount > 1')
})

it('draws the shared project menu everywhere a project has one', () => {
  expect(source('settings/ProjectSettings.tsx')).toContain('useProjectMenu(project, { leave })')
  // The title bar's ⋯ draws `useProjectMenu(project)`, with nothing added.
  expect(source('workspace/ProjectActions.tsx').match(/= useProjectMenu\(project\)/g)).toHaveLength(1)
})
