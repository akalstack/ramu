import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { GET as servedLatest } from '../../../apps/site/src/pages/schema/ramu.json'
import { GET as servedV1 } from '../../../apps/site/src/pages/schema/v1/ramu.json'
import { applyChecksChange } from '../src/checkSetup'
import {
  PROJECT_CONFIG_SCHEMA_URL,
  PROJECT_CONFIG_SCHEMA_V1_URL,
  projectConfigJsonSchema,
  projectConfigSchema,
  unknownProjectConfigKeys,
} from '../src/projectConfig'

const repo = join(import.meta.dirname, '../../..')
const served = async (get: () => Response) => (await get().json()) as Record<string, unknown>
// Checks a file against the JSON Schema itself, as an editor would, not against the zod schema it came from.
const validator = async (get: () => Response) => z.fromJSONSchema(await served(get))

/** Every JSON block in the guides that the paragraph before it introduces as a `ramu.json`. */
function docExamples(): { at: string; value: unknown }[] {
  const dir = join(repo, 'docs/guide')
  return readdirSync(dir)
    .filter((file) => file.endsWith('.md'))
    .flatMap((file) => {
      const blocks = readFileSync(join(dir, file), 'utf8').split(/^```json\n/m)
      return blocks.slice(1).flatMap((block, index) => {
        const before = blocks[index]!.trimEnd().split('\n\n').at(-1) ?? ''
        if (!before.includes('`ramu.json`')) return []
        return [{ at: `${file} block ${index + 1}`, value: JSON.parse(block.slice(0, block.indexOf('```'))) }]
      })
    })
}

describe('ramu.json JSON Schema', () => {
  it('is served at both addresses exactly as generated', async () => {
    expect(await served(servedLatest)).toEqual(projectConfigJsonSchema())
    expect(await served(servedV1)).toEqual(projectConfigJsonSchema(PROJECT_CONFIG_SCHEMA_V1_URL))
    const { $id: latestId, ...latest } = await served(servedLatest)
    const { $id: v1Id, ...v1 } = await served(servedV1)
    expect([latestId, v1Id]).toEqual([PROJECT_CONFIG_SCHEMA_URL, PROJECT_CONFIG_SCHEMA_V1_URL])
    expect(v1).toEqual(latest)
  })

  it('accepts this repository’s ramu.json, every example in the guides and what Set up checks writes', async () => {
    const schema = await validator(servedLatest)
    const examples = [
      { at: 'ramu.json', value: JSON.parse(readFileSync(join(repo, 'ramu.json'), 'utf8')) as unknown },
      ...docExamples(),
      { at: 'Set up checks', value: JSON.parse(applyChecksChange(null, { checks: ['pnpm test'], test: 'pnpm test' })) },
    ]
    expect(examples.length).toBeGreaterThan(3)
    for (const { at, value } of examples) {
      expect(schema.safeParse(value).error?.issues, at).toBeUndefined()
      expect(projectConfigSchema.safeParse(value).error?.issues, at).toBeUndefined()
    }
  })

  it('describes every field, flags unknown keys for editors and marks deprecated values', async () => {
    const schema = await served(servedLatest)
    const undescribed: string[] = []
    const walk = (node: Record<string, unknown>, path: string) => {
      const properties = node.properties as Record<string, Record<string, unknown>> | undefined
      if (properties) {
        expect(node.additionalProperties, path).toBe(false)
        for (const [key, child] of Object.entries(properties)) {
          if (!child.description) undescribed.push(`${path}.${key}`)
          walk(child, `${path}.${key}`)
        }
      }
      if (node.items) walk(node.items as Record<string, unknown>, `${path}[]`)
    }
    walk(schema, '')
    expect(undescribed).toEqual([])
    expect((await validator(servedLatest)).safeParse({ delivr: {} }).success).toBe(false)
    expect(JSON.stringify(schema)).toContain('"const":"summary-slug","deprecated":true')
    expect(projectConfigSchema.parse({ workspace: { branchNaming: 'summary-slug' } }).workspace?.branchNaming).toBe(
      'fixed',
    )
  })
})

describe('reading a file written for a newer Ramu', () => {
  it('ignores keys this release does not know and names them', () => {
    const file = {
      $schema: PROJECT_CONFIG_SCHEMA_URL,
      future: true,
      deliver: { mode: 'push', later: 1 },
      actions: [{ id: 'a', name: 'A', command: 'x', extra: 1 }],
    }
    expect(projectConfigSchema.parse(file)).toEqual({
      $schema: PROJECT_CONFIG_SCHEMA_URL,
      deliver: { mode: 'push' },
      actions: [{ id: 'a', name: 'A', command: 'x' }],
    })
    expect(unknownProjectConfigKeys(file)).toEqual(['future', 'deliver.later', 'actions[0].extra'])
    expect(unknownProjectConfigKeys({ $schema: PROJECT_CONFIG_SCHEMA_V1_URL, stack: { quickCheck: 'x' } })).toEqual([])
  })
})
