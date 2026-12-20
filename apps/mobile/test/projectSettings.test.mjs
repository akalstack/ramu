import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SETTINGS_MENU } from '@ramu/shared/settingsMenu'
import { PROJECT_SETTINGS } from '@ramu/shared/projectSettings'
import {
  PROJECT_SETTING_EDITORS,
  phoneProjectSettingGroups,
  projectSettingsHref,
  projectWriteBlock,
} from '../src/runtime/projectSettingsModel.ts'
import { SETTINGS_SECTIONS, settingsRouteFor } from '../src/runtime/settingsModel.ts'

const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('every Settings section marked for the phone has a phone page, and Projects is one of them', () => {
  for (const entry of SETTINGS_MENU.filter((item) => item.phone)) {
    assert.ok(
      SETTINGS_SECTIONS.some((section) => section.id === entry.id),
      `${entry.id} has no phone section`,
    )
    const route = settingsRouteFor(entry.id)
    assert.ok(
      route.kind === 'section' ? route.section === entry.id : ['usage', 'customize'].includes(route.kind),
      `${entry.id} opens nowhere on the phone`,
    )
  }
  assert.deepEqual(settingsRouteFor('projects'), { kind: 'section', section: 'projects' })
})

test('every project setting marked for the phone has an editor, and each one left out says why', () => {
  const phone = PROJECT_SETTINGS.filter((entry) => entry.phone).map((entry) => entry.id)
  assert.deepEqual(Object.keys(PROJECT_SETTING_EDITORS).sort(), [...phone].sort())
  for (const entry of PROJECT_SETTINGS.filter((item) => !item.phone)) assert.ok(entry.why)
  const drawn = phoneProjectSettingGroups().flatMap((group) => group.ids)
  assert.deepEqual(drawn.sort(), [...phone].sort())
})

test('the page leaves out a group the host cannot offer', () => {
  const groups = phoneProjectSettingGroups((id) => id !== 'finished-work').map((entry) => entry.group)
  assert.ok(!groups.includes('Finished work'))
  assert.ok(groups.includes('Identity'))
})

test('this phone changes a project only while its host is online and not view-only', () => {
  assert.equal(projectWriteBlock(undefined), 'offline')
  assert.equal(projectWriteBlock({ status: 'offline' }), 'offline')
  assert.equal(projectWriteBlock({ status: 'online', access: 'viewer' }), 'viewer')
  assert.equal(projectWriteBlock({ status: 'online', access: 'owner' }), null)
  assert.equal(projectWriteBlock({ status: 'online' }), null)
})

test('the screen is registered and every way into it uses the project’s phone id', () => {
  assert.deepEqual(projectSettingsHref({ id: 'host:p1' }), {
    pathname: '/project-settings',
    params: { project: 'host:p1' },
  })
  assert.match(source('../src/app/_layout.tsx'), /name="project-settings"/)
  for (const file of [
    '../src/components/ChatActions.tsx',
    '../src/app/explorer.tsx',
    '../src/components/WorkThreads.tsx',
    '../src/components/ProjectsSettings.tsx',
  ])
    assert.match(source(file), /projectSettingsHref\(/, `${file} does not open Project settings`)
})
