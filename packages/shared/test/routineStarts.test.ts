import { describe, expect, it } from 'vitest'
import type { InstalledConnector } from '../src/builtInConnectors'
import { applyStart, filledFields, replacesTyped, routineStarts, startStanding, undoStart } from '../src/routineStarts'
import { BUILT_IN_ROUTINE_TEMPLATES } from '../src/routineTemplates'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type RoutineInput } from '../src/types'

const blank: RoutineInput = {
  name: '',
  prompt: '',
  projectId: NO_PROJECT,
  workspaceId: null,
  timezone: 'Asia/Jakarta',
  rule: { kind: 'daily', time: '09:00' },
  missedPolicy: 'latest',
  settings: DEFAULT_AGENT_SETTINGS,
}
const starts = routineStarts(BUILT_IN_ROUTINE_TEMPLATES)
const start = (id: string) => starts.find((entry) => entry.id === id)!

describe('applying a routine template', () => {
  it('fills the task, timing and name, and Undo puts the blank form back', () => {
    const { input, applied } = applyStart(blank, start('issue-assigned'), null)
    expect(input).toMatchObject({ name: 'Work on issues assigned to me', rule: { event: 'issue-assigned' } })
    expect(filledFields(input, applied)).toEqual(['prompt', 'name', 'rule'])
    expect(undoStart(input, applied)).toEqual(blank)
  })

  it('asks before replacing a task the person wrote, keeps their name, and Undo restores both', () => {
    const mine = { ...blank, name: 'Mine', prompt: 'My task' }
    expect(replacesTyped(mine, start('new-mail'), null)).toBe(true)
    const { input, applied } = applyStart(mine, start('new-mail'), null)
    expect(input).toMatchObject({ name: 'Mine', prompt: start('new-mail').prompt, readOnly: true })
    expect(undoStart(input, applied)).toEqual(mine)
  })

  it('swaps one template for another without asking, but asks once its text was edited', () => {
    const first = applyStart(blank, start('issue-assigned'), null)
    expect(replacesTyped(first.input, start('new-mail'), first.applied)).toBe(false)
    const second = applyStart(first.input, start('new-mail'), first.applied)
    expect(second.input.name).toBe('Summarize new mail')
    expect(undoStart(second.input, second.applied)).toEqual(blank)
    expect(replacesTyped({ ...second.input, prompt: 'Changed' }, start('check-failed'), second.applied)).toBe(true)
  })

  it('leaves what the person changed afterwards when undone', () => {
    const { input, applied } = applyStart(blank, start('issue-assigned'), null)
    expect(undoStart({ ...input, prompt: 'Edited' }, applied)).toEqual({ ...blank, prompt: 'Edited' })
  })
})

describe('a template that needs a connector', () => {
  const jira = start('ramu/jira-worklog')
  const connector = (signedIn: boolean) =>
    ({ name: 'jira', enabled: true, credentials: [], accounts: [{ signedIn }] }) as unknown as InstalledConnector

  it('waits for it until it is signed in, and is left usable when the host cannot say', () => {
    expect(startStanding(jira, null, [])).toEqual({ state: 'connect', connector: 'jira' })
    expect(startStanding(jira, null, [connector(false)])).toEqual({ state: 'connect', connector: 'jira' })
    expect(startStanding(jira, null, [connector(true)])).toEqual({ state: 'ready' })
    expect(startStanding(jira, null, null)).toEqual({ state: 'ready' })
  })
})
