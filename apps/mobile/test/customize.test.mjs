import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addMcpServer,
  directoryQuery,
  directoryRows,
  directorySearch,
  emptyMcpForm,
  mcpDefinition,
  mcpFormProblem,
  mcpFormsFromJson,
  optimistic,
  saveSkillDraft,
  skillDraftProblem,
  skillName,
} from '../src/runtime/customize.ts'

const commandForm = {
  ...emptyMcpForm('/Users/me/code'),
  name: ' github ',
  command: '/usr/local/bin/npx',
  args: ['-y', ' ', '@modelcontextprotocol/server-github '],
  secrets: [
    { name: 'GITHUB_TOKEN', value: 'ghp_secret' },
    { name: '', value: '' },
  ],
}

test('a command form saves as a stdio server for every agent, its environment kept out of the definition', () => {
  const { definition, secrets } = mcpDefinition(commandForm)
  assert.equal(definition.name, 'github')
  assert.deepEqual(definition.scope, { hostWide: true, projectIds: [] })
  assert.equal(definition.enabled, true)
  assert.deepEqual(definition.providers, ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity'])
  assert.deepEqual(definition.transport, {
    type: 'stdio',
    command: '/usr/local/bin/npx',
    args: ['-y', '@modelcontextprotocol/server-github'],
    cwd: '/Users/me/code',
    envSecretRefs: {},
  })
  assert.ok(!JSON.stringify(definition).includes('ghp_secret'), 'the token never rides in the definition')
  assert.deepEqual(secrets, [{ kind: 'env', name: 'GITHUB_TOKEN', value: 'ghp_secret' }])
})

test('an address form saves as an http server whose headers become header secrets', () => {
  const form = {
    ...emptyMcpForm(),
    name: 'Linear',
    kind: 'address',
    url: 'https://mcp.linear.app/mcp',
    secrets: [{ name: 'Authorization', value: 'Bearer x' }],
  }
  const { definition, secrets } = mcpDefinition(form)
  assert.deepEqual(definition.transport, { type: 'http', url: 'https://mcp.linear.app/mcp', headerSecretRefs: {} })
  assert.deepEqual(secrets, [{ kind: 'header', name: 'Authorization', value: 'Bearer x' }])
})

test('the form says what to fix before the host refuses it', () => {
  assert.equal(mcpFormProblem(commandForm), null)
  assert.equal(mcpFormProblem({ ...commandForm, name: ' ' }), 'Name the server.')
  assert.equal(
    mcpFormProblem({ ...commandForm, command: 'npx' }),
    'Use the command’s full path on the host, such as /usr/local/bin/npx.',
  )
  assert.equal(
    mcpFormProblem({ ...commandForm, folder: '~/code' }),
    'Enter the folder it runs in by its full path on the host.',
  )
  const address = { ...emptyMcpForm(), name: 'x', kind: 'address' }
  assert.equal(
    mcpFormProblem({ ...address, url: 'http://example.com' }),
    'Ramu connects only to https:// addresses, also on this network. A server on the host itself can run as a local command.',
  )
  assert.equal(
    mcpFormProblem({ ...address, url: 'https://example.com/mcp?key=1' }),
    'Remove everything from the ? on. If that is a key, add it as a header instead.',
  )
  assert.equal(mcpFormProblem({ ...address, url: 'https://example.com/mcp' }), null)
  assert.equal(
    mcpFormProblem({ ...commandForm, secrets: [{ name: '1TOKEN', value: 'x' }] }),
    'A name starts with a letter and uses letters, digits, - and _.',
  )
  assert.equal(
    mcpFormProblem({ ...commandForm, secrets: [{ name: 'TOKEN', value: '' }] }),
    'Enter a value for each name, or remove its row.',
  )
  assert.equal(
    mcpFormProblem({
      ...commandForm,
      secrets: [
        { name: 'A', value: '1' },
        { name: 'A', value: '2' },
      ],
    }),
    'Use each name once.',
  )
})

test('adding a server saves it, stores each secret on the host, then turns it on for the signed-in logins', async () => {
  const calls = []
  const call = async (method, ...args) => {
    calls.push([method, ...args])
    if (method === 'mcpConnectors.save') return { id: 'c1', ...args[0] }
    return null
  }
  const result = await addMcpServer(call, commandForm, (connection) =>
    connection.providers.includes('codex') ? [{ provider: 'codex', accountId: 'default' }] : [],
  )
  assert.deepEqual(
    calls.map(([method]) => method),
    ['mcpConnectors.save', 'mcpConnectors.setSecret', 'mcpConnectors.turnOn'],
  )
  assert.deepEqual(calls[1], ['mcpConnectors.setSecret', 'c1', 'env', 'GITHUB_TOKEN', 'ghp_secret'])
  assert.deepEqual(calls[2], ['mcpConnectors.turnOn', 'c1', [{ provider: 'codex', accountId: 'default' }]])
  assert.equal(result.on, true)
})

test('a server that cannot turn on yet (it needs a sign-in) stays added; no login means no turn-on call', async () => {
  const methods = []
  const call = async (method, ...args) => {
    methods.push(method)
    if (method === 'mcpConnectors.save') return { id: 'c2', ...args[0] }
    if (method === 'mcpConnectors.turnOn') throw new Error('Sign in first')
  }
  const failed = await addMcpServer(call, { ...commandForm, secrets: [] }, () => [
    { provider: 'codex', accountId: 'a' },
  ])
  assert.equal(failed.on, false)
  assert.equal(failed.connection.id, 'c2')
  methods.length = 0
  const none = await addMcpServer(call, { ...commandForm, secrets: [] }, () => [])
  assert.deepEqual(methods, ['mcpConnectors.save'])
  assert.equal(none.on, false)
})

test('a pasted config reads Claude’s, VS Code’s and a lone server’s shapes', () => {
  const claude = mcpFormsFromJson(
    JSON.stringify({
      mcpServers: {
        github: { command: '/usr/bin/npx', args: ['-y', 'gh', 3], env: { TOKEN: 'abc', PORT: 8080 } },
        linear: { url: 'https://mcp.linear.app/mcp', headers: { Authorization: 'Bearer y' } },
      },
    }),
    '/home/me',
  )
  assert.equal(claude.length, 2)
  assert.deepEqual(claude[0], {
    name: 'github',
    kind: 'command',
    command: '/usr/bin/npx',
    args: ['-y', 'gh'],
    folder: '/home/me',
    url: '',
    secrets: [
      { name: 'TOKEN', value: 'abc' },
      { name: 'PORT', value: '8080' },
    ],
  })
  assert.equal(claude[1].kind, 'address')
  assert.deepEqual(claude[1].secrets, [{ name: 'Authorization', value: 'Bearer y' }])
  const vscode = mcpFormsFromJson('{"servers":{"docs":{"type":"http","url":"https://docs.example/mcp"}}}')
  assert.equal(vscode[0].name, 'docs')
  const lone = mcpFormsFromJson('{"command":"/bin/srv","cwd":"/srv"}', '/home/me')
  assert.equal(lone[0].name, '')
  assert.equal(lone[0].folder, '/srv', 'the config’s own folder wins over the default')
  assert.throws(() => mcpFormsFromJson('not json'), /not a JSON config/)
  assert.throws(() => mcpFormsFromJson('{"mcpServers":{"x":{"args":[]}}}'), /No MCP server/)
  assert.throws(() => mcpFormsFromJson('[1,2]'), /No MCP server/)
})

test('a switch shows its new value at once and rolls back with the reason when the host refuses', async () => {
  let shown = false
  const said = []
  let release
  const pending = optimistic({
    apply: () => (shown = true),
    revert: () => (shown = false),
    save: () => new Promise((_, reject) => (release = reject)),
    failed: (error) => said.push(error.message),
  })
  assert.equal(shown, true, 'the switch moves before the host answers')
  release(new Error('Change this on the host'))
  assert.equal(await pending, false)
  assert.equal(shown, false, 'it goes back to what the host has')
  assert.deepEqual(said, ['Change this on the host'])
  const kept = await optimistic({
    apply: () => (shown = true),
    revert: () => (shown = false),
    save: async () => {},
    failed: () => assert.fail('nothing to say'),
  })
  assert.equal(kept, true)
  assert.equal(shown, true)
})

test('skills.sh is searched from two letters, after typing pauses, and only the newest answer shows', async () => {
  assert.equal(directoryQuery(' a '), null)
  assert.equal(directoryQuery(' pdf '), 'pdf')
  assert.equal(directoryQuery('x'.repeat(150)).length, 100)
  const asked = []
  const answers = {}
  const shown = []
  const search = directorySearch(
    (query) => {
      asked.push(query)
      return new Promise((resolve) => (answers[query] = resolve))
    },
    (results) => shown.push(results && results.query),
    () => assert.fail('no failure'),
    5,
  )
  search.change('p')
  assert.deepEqual(shown, [null], 'one letter goes back to the popular list')
  search.change('pd')
  search.change('pdf')
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(asked, ['pdf'], 'a pause sends only the last text')
  search.change('pdfs')
  await new Promise((resolve) => setTimeout(resolve, 20))
  answers.pdf([{ id: 'a', name: 'old' }])
  answers.pdfs([{ id: 'b', name: 'new' }])
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.deepEqual(shown, [null, 'pdfs'], 'a slow answer to an older query is dropped')
  search.stop()
})

test('the directory leaves out skills this host already has', () => {
  const popular = [
    { id: 'o/r/pdf', name: 'pdf', source: 'o/r', skill: 'pdf', installs: 10 },
    { id: 'o/r/docx', name: 'docx', source: 'o/r', skill: 'docx', installs: 5 },
  ]
  assert.deepEqual(
    directoryRows(null, popular, [{ name: 'pdf' }]).map((row) => row.name),
    ['docx'],
  )
  assert.deepEqual(
    directoryRows({ skills: [popular[1]] }, popular, []).map((row) => row.name),
    ['docx'],
    'a search’s answer replaces the popular list',
  )
  assert.deepEqual(directoryRows(null, null, []), [])
})

test('a skill draft is named for the host, checked, and saved as a new skill or a new revision', async () => {
  assert.equal(skillName('Release Notes!'), 'release-notes-')
  assert.equal(
    skillDraftProblem({ name: 'release-notes-', description: 'When releasing', content: 'Steps' }),
    null,
    'a hyphen left while typing is dropped on save',
  )
  assert.equal(
    skillDraftProblem({ name: '', description: 'x', content: 'y' }),
    'Name it in lowercase with hyphens, like review-checklist.',
  )
  assert.equal(skillDraftProblem({ name: 'a', description: ' ', content: 'y' }), 'Say when an agent should use it.')
  assert.equal(
    skillDraftProblem({ name: 'a', description: 'x', content: '' }),
    'Write the instructions an agent follows.',
  )
  assert.equal(skillDraftProblem({ id: 's', name: 'Anything', description: 'x', content: 'y' }), null)
  const calls = []
  const call = async (...args) => {
    calls.push(args)
    return {}
  }
  await saveSkillDraft(call, { name: 'release-notes-', description: 'd', content: 'c' })
  await saveSkillDraft(call, { id: 's1', revision: 4, name: 'kept', description: 'd2', content: 'c2' })
  assert.deepEqual(calls, [
    ['skills.create', { name: 'release-notes', description: 'd', content: 'c', projectId: null }],
    ['skills.edit', 's1', { description: 'd2', content: 'c2' }, 4],
  ])
})

test('a sign-in that returns to the host’s own address asks the phone to paste where it ended', async () => {
  const { signInNeedsPaste } = await import('../src/runtime/customize.ts')
  const page = (redirect) => `https://auth.example/authorize?client_id=x&redirect_uri=${encodeURIComponent(redirect)}`
  assert.equal(signInNeedsPaste(page('http://127.0.0.1:7417/callback')), true)
  assert.equal(signInNeedsPaste(page('https://host.example.ts.net/mcp/callback')), false)
  assert.equal(signInNeedsPaste('https://auth.example/authorize'), true)
  assert.equal(signInNeedsPaste('https://auth.example/authorize?redirect_uri=%E0%A4%A'), true)
})
