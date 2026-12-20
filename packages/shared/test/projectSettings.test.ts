import { describe, expect, it } from 'vitest'
import { indonesian } from '../src/locales/id'
import {
  FINISHED_WORK_CHOICES,
  HOST_ONLY_PROJECT_SETTINGS,
  PROJECT_SETTINGS,
  PROJECT_SETTING_GROUPS,
  finishedWorkSource,
} from '../src/projectSettings'

describe('project settings', () => {
  it('lists each setting once, under a known group', () => {
    const ids: string[] = PROJECT_SETTINGS.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const entry of PROJECT_SETTINGS) expect(PROJECT_SETTING_GROUPS).toContain(entry.group)
  })

  it('says why the phone leaves a setting out, and leaves out only what needs the host’s own screen', () => {
    expect(HOST_ONLY_PROJECT_SETTINGS.map((entry) => entry.id)).toEqual(['reveal'])
    for (const entry of HOST_ONLY_PROJECT_SETTINGS) expect('why' in entry && entry.why.length).toBeGreaterThan(20)
  })

  it('keeps the project’s shared commands in ramu.json and everything else on its host', () => {
    expect(PROJECT_SETTINGS.filter((entry) => entry.store === 'ramu.json').map((entry) => entry.id)).toEqual([
      'commands',
    ])
  })

  it('reads a finished-work choice as the default until the project makes its own', () => {
    expect(finishedWorkSource({ choice: null, fallback: 'branch' })).toEqual({ value: 'branch', own: false })
    expect(finishedWorkSource({ choice: 'pull-request', fallback: 'branch' })).toEqual({
      value: 'pull-request',
      own: true,
    })
    expect(FINISHED_WORK_CHOICES.map((choice) => choice.value)).toEqual(['pull-request', 'branch'])
  })

  it('has Indonesian copy for every label, group and choice both apps draw', () => {
    const copy = [
      ...PROJECT_SETTINGS.map((entry) => entry.label),
      ...PROJECT_SETTING_GROUPS,
      ...FINISHED_WORK_CHOICES.flatMap((choice) => [choice.label, choice.help]),
    ]
    expect(copy.filter((text) => !Object.hasOwn(indonesian, text))).toEqual([])
  })
})
