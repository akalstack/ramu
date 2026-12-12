import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { addsSummary, indexFolder, readIndex } from '../src/lib/plugins.ts'

function fixture(files: Record<string, unknown>) {
  const root = mkdtempSync(join(tmpdir(), 'ramu-plugins-'))
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), typeof content === 'string' ? content : JSON.stringify(content))
  }
  return root
}

const root = fixture({
  '.claude-plugin/marketplace.json': {
    name: 'ramu-plugins',
    plugins: [
      { name: 'fly-cli', source: './plugins/fly-cli', description: 'From the index', category: 'deploy' },
      {
        name: 'render',
        source: { source: 'github', repo: 'acme/render-plugin' },
        description: 'Deploy to Render.',
        category: 'not-a-category',
        extensions: {
          'dev.getramu': { trust: 'community', adds: { connectors: ['Render'], skills: 2, cli: 'render' } },
        },
      },
      { name: 'Not A Name', source: './plugins/x' },
    ],
  },
  'plugins/fly-cli/.claude-plugin/plugin.json': {
    name: 'fly-cli',
    version: '2.0.0',
    description: 'Deploy apps on Fly.io.',
    license: 'MIT',
    extensions: {
      'dev.getramu': {
        category: 'deploy',
        network: ['api.fly.io'],
        signals: ['fly.toml'],
        connectors: [
          {
            name: 'fly',
            label: 'Fly.io',
            key: { id: 'token', label: 'Fly API token', env: 'FLY_API_TOKEN', kind: 'token' },
            skills: ['fly-deploy'],
          },
        ],
        cli: { binaries: ['fly', 'flyctl'], reads: [['status'], ['apps', 'list']], connector: 'fly' },
        routines: [
          {
            id: 'fly-check',
            name: 'Morning Fly check',
            prompt: 'Check apps',
            schedule: { kind: 'weekly', time: '09:00', weekdays: [5, 1, 2, 3, 4] },
            readOnly: true,
          },
        ],
      },
    },
  },
  'plugins/fly-cli/.mcp.json': { mcpServers: { 'fly-docs': { type: 'http', url: 'https://docs.fly.io/mcp' } } },
  'plugins/fly-cli/skills/fly-deploy/SKILL.md':
    '---\nname: fly-deploy\ndescription: "Deploy with flyctl."\n---\n\nSteps.\n',
  'plugins/fly-cli/CHANGELOG.md': '# Changelog\n\n## 2.0.0\n\n- Connector sign-in\n\n## 1.0.0\n\nFirst.\n',
})

test('reads an official plugin from its manifest, with the permissions Ramu asks for', async () => {
  const [fly] = await readIndex(indexFolder(root))
  assert.equal(fly?.trust, 'official')
  assert.equal(fly?.title, 'Fly CLI')
  assert.equal(fly?.description, 'Deploy apps on Fly.io.')
  assert.equal(fly?.detailed, true)
  assert.deepEqual(fly?.skills, [{ name: 'fly-deploy', description: 'Deploy with flyctl.' }])
  assert.deepEqual(fly?.commands, ['fly status', 'fly apps list'])
  assert.deepEqual(fly?.network, ['api.fly.io', 'docs.fly.io'])
  assert.deepEqual(fly?.secrets, ['Fly API token'])
  assert.deepEqual(fly?.mcpServers, [{ name: 'fly-docs', detail: 'https://docs.fly.io/mcp' }])
  assert.equal(fly?.routines[0]?.schedule, 'Weekdays at 09:00')
  assert.equal(fly?.changes, '## 2.0.0\n\n- Connector sign-in')
  assert.deepEqual(addsSummary(fly!), ['1 connector', '1 skill', '1 MCP server', 'fly CLI', '1 routine'])
})

test('shows an entry it cannot read from the index summary, with why Ramu refuses it', async () => {
  const plugins = await readIndex(indexFolder(root))
  // An entry whose name no plugin can have is left out.
  assert.deepEqual(
    plugins.map((plugin) => plugin.name),
    ['fly-cli', 'render'],
  )
  const render = plugins[1]!
  assert.equal(render.trust, 'community')
  assert.equal(render.category, 'other')
  assert.equal(render.detailed, false)
  assert.match(render.refusal ?? '', /not pinned to a commit/)
  assert.equal(render.source, 'https://github.com/acme/render-plugin')
  assert.deepEqual(addsSummary(render), ['1 connector', '2 skills', 'render CLI'])
})

test('fails when the index has no marketplace', async () => {
  await assert.rejects(readIndex(indexFolder(fixture({ 'README.md': 'x' }))), /marketplace\.json/)
})
