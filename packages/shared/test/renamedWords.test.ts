import { expect, it } from 'vitest'
import { projectConfigSchema } from '../src/projectConfig'
import { parsePromptLink } from '../src/promptLink'
import { RPC_RESULTS } from '../src/rpcResults.generated'
import { SETTINGS_CATALOG } from '../src/settingsCatalog'
import { pageLabel, searchSettings } from '../src/settingsSearch'
import { settingsSectionOf } from '../src/settingsMenu'
import type { AppPreferences } from '../src/types/settings'

it('keeps the names older apps, hosts and files use', () => {
  // An older phone calls a newer host by these, and a newer app calls an older host by the same ones.
  for (const method of ['chats.start', 'chats.pause', 'chats.resume', 'projects.list', 'tasks.archive'])
    expect(RPC_RESULTS.methods, method).toHaveProperty([method])
  const saved: (keyof AppPreferences)[] = ['inAppChat', 'chatHistoryDays']
  for (const path of saved) expect(SETTINGS_CATALOG.some((entry) => entry.path === path)).toBe(true)
  for (const section of ['projects', 'chat-apps', 'threads']) expect(settingsSectionOf(section)).toBe(section)
  expect(parsePromptLink('ramu://new?project=shop&prompt=Fix')).toEqual({ prompt: 'Fix', project: 'shop' })
  expect(projectConfigSchema.parse({ version: 1, name: 'Shop' })).toMatchObject({ name: 'Shop' })
})

it('finds each setting by its old name and its new one', () => {
  const found = (query: string) => searchSettings(query, (text) => text, pageLabel).map((hit) => hit.target)
  expect(found('add project')).toContain('Add repository')
  expect(found('add repository')).toContain('Add repository')
  expect(found('chat in ramu')).toContain('Projects in Ramu')
  expect(found('projects in ramu')).toContain('Projects in Ramu')
  expect(found('keep chat history')).toContain('Keep conversation history for')
})
