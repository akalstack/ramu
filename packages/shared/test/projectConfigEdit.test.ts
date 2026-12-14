import { describe, expect, it } from 'vitest'
import { translate } from '../src/i18n'
import {
  editProjectConfig,
  projectSettingEditSchema,
  projectSettingRows,
  projectSettingValues,
} from '../src/projectConfigEdit'
import { viewerMayInvoke } from '../src/viewerAccess'

const en = (key: string, values?: Record<string, string | number>) => translate('en', key, values)
const id = (key: string, values?: Record<string, string | number>) => translate('id', key, values)

const FILE = `{
    "$schema": "https://example.test/ramu.schema.json",
    "stack": { "test": "pnpm test" },
    "deliver": {
        "mode": "push",
        "checks": ["pnpm lint"]
    }
}
`

describe('editing ramu.json', () => {
  it('changes one value and leaves every other byte', () => {
    expect(editProjectConfig(FILE, { key: 'deliver.mode', value: 'pr' })).toBe(FILE.replace('"push"', '"pr"'))
  })

  it('adds a key or a section in the file’s own indentation', () => {
    const added = editProjectConfig(FILE, { key: 'deliver.autoFix', value: true })
    expect(added).toBe(FILE.replace('"checks": ["pnpm lint"]', '"checks": ["pnpm lint"],\n        "autoFix": true'))
    const section = editProjectConfig(FILE, { key: 'ship.autoMerge', value: false })
    expect(section).toContain('    },\n    "ship": {\n        "autoMerge": false\n    }\n}')
    expect(JSON.parse(section)).toMatchObject({ stack: { test: 'pnpm test' }, ship: { autoMerge: false } })
  })

  it('removes a key, and a section left empty, without touching the rest', () => {
    const removed = editProjectConfig(FILE, { key: 'deliver.mode', value: null })
    expect(removed).toBe(FILE.replace('        "mode": "push",\n', ''))
    const only = '{\n  "$schema": "x",\n  "ship": {\n    "push": false\n  }\n}\n'
    expect(editProjectConfig(only, { key: 'ship.push', value: null })).toBe('{\n  "$schema": "x"\n}\n')
    expect(editProjectConfig(FILE, { key: 'ship.push', value: null })).toBe(FILE)
  })

  it('creates a missing file with its schema, and nothing for a removal', () => {
    const created = editProjectConfig(null, { key: 'ship.finishLine', value: 'review' })
    expect(JSON.parse(created)).toEqual({ $schema: expect.any(String), ship: { finishLine: 'review' } })
    expect(editProjectConfig(null, { key: 'ship.finishLine', value: null })).toBe('')
  })

  it('keeps CRLF line endings and changes the copy of a doubled key that is read', () => {
    const crlf = '{\r\n  "deliver": {\r\n    "mode": "pr"\r\n  }\r\n}\r\n'
    expect(editProjectConfig(crlf, { key: 'deliver.autoFix', value: false }).replaceAll('\r\n', '')).not.toContain('\n')
    const doubled = '{ "deliver": { "mode": "pr", "mode": "push" } }'
    expect(JSON.parse(editProjectConfig(doubled, { key: 'deliver.mode', value: 'merge' })).deliver.mode).toBe('merge')
  })

  it('refuses a file it cannot read as a JSON object', () => {
    for (const text of ['{ "deliver": ', '[]', '{ "deliver": "push" }', '// note\n{}'])
      expect(() => editProjectConfig(text, { key: 'deliver.mode', value: 'pr' })).toThrow()
  })

  it('takes a permission setting only to turn it off', () => {
    for (const name of ['autoShip', 'sendReplies', 'autoMerge', 'autoDeploy', 'push', 'archive']) {
      expect(projectSettingEditSchema.safeParse({ key: `ship.${name}`, value: true }).success).toBe(false)
      expect(projectSettingEditSchema.safeParse({ key: `ship.${name}`, value: false }).success).toBe(true)
      expect(projectSettingEditSchema.safeParse({ key: `ship.${name}`, value: null }).success).toBe(true)
    }
    expect(projectSettingEditSchema.safeParse({ key: 'deliver.checks', value: 'rm -rf /' }).success).toBe(false)
    expect(projectSettingValues({ ship: { autoMerge: true, push: false } })).toEqual({ 'ship.push': false })
  })

  it('is closed to view-only access', () => {
    expect(viewerMayInvoke('ship.previewProjectEdit')).toBe(false)
    expect(viewerMayInvoke('ship.applyProjectEdit')).toBe(false)
  })

  it('shows what is set and what the default branch does not have yet, in the person’s language', () => {
    const repository = {
      repoId: 'repo',
      repo: 'shop',
      file: 'ramu.json' as const,
      exists: true,
      error: null,
      errorDetail: null,
      values: { 'deliver.mode': 'pr', 'ship.maxCiFixes': 7 },
      committed: { 'deliver.mode': 'push', 'ship.maxCiFixes': 7 },
      edited: true,
      defaultBranch: 'origin/main',
    }
    const rows = projectSettingRows(repository, en)
    expect(rows.find((row) => row.key === 'deliver.mode')).toMatchObject({
      value: 'pr',
      set: true,
      pending: 'Not committed yet. It applies once origin/main has it.',
    })
    const rounds = rows.find((row) => row.key === 'ship.maxCiFixes')!
    expect(rounds).toMatchObject({ value: '7', pending: null })
    expect(rounds.choices.map((choice) => choice.value)).toContain(7)
    expect(rows.find((row) => row.key === 'ship.finishLine')).toMatchObject({ value: '', set: false })
    expect(projectSettingRows({ ...repository, edited: false }, en)[0]!.pending).toBe(
      'Not on origin/main yet. It applies once it is there.',
    )
    expect(projectSettingRows(repository, id)[0]!.title).toBe('Cara pengiriman')
  })
})
