import { expect, it } from 'vitest'
import { commandSections, fieldLanguage, fileLanguage, inputSections, textLanguage } from '../src/chat/toolLanguage'
import { toolAsk } from '../src/chat/toolLog'

const languages = (input: object, tool = '') => {
  const { fields } = toolAsk(JSON.stringify(input), false)!
  return Object.fromEntries(fields.map((field) => [field.name, fieldLanguage(field, fields, tool)]))
}

it('reads a command as shell, and a script fed to a program or a file in its own language', () => {
  const command = [
    "cd app && python3 - <<'E'",
    'print(1)',
    'E',
    "cat > src/app.ts <<'EOF'",
    'const a = 1',
    'EOF',
    'pnpm test',
  ].join('\n')
  const sections = commandSections(command)
  expect(sections).toEqual([
    { text: "cd app && python3 - <<'E'", language: 'sh' },
    { text: 'print(1)', language: 'py' },
    { text: "E\ncat > src/app.ts <<'EOF'", language: 'sh' },
    { text: 'const a = 1', language: 'ts' },
    { text: 'EOF\npnpm test', language: 'sh' },
  ])
  expect(sections.map(({ text }) => text).join('\n')).toBe(command)
})

it('keeps every line of a command whose script nothing names or whose end was cut', () => {
  for (const command of [
    "cat <<'E'\nplain words\nE\nls",
    'node <<E',
    "psql <<'E'\nselect 1",
    'echo "a << b"\nls',
    '',
  ]) {
    const sections = commandSections(command)
    expect(sections.map(({ text }) => text).join('\n')).toBe(command)
  }
  expect(commandSections("cat <<'E'\nplain words\nE")).toHaveLength(1)
  expect(commandSections("psql <<'E'\nselect 1").at(-1)).toEqual({ text: 'select 1', language: 'sql' })
})

it('colours a field by its file, its language field, its own name or its tool, and never by a guess', () => {
  expect(languages({ file_path: '/a/app.py', content: 'x = 1' })).toEqual({ 'File path': undefined, Content: 'py' })
  expect(languages({ path: 'notes.md', content: '# const a = 1' }).Content).toBeUndefined()
  expect(languages({ language: 'typescript', code: 'let a = 1' }).Code).toBe('ts')
  expect(languages({ code: 'let a = 1' }).Code).toBeUndefined()
  expect(languages({ code: 'print(1)' }, 'mcp__lab__run_python').Code).toBe('py')
  expect(languages({ function: '() => 1' }, 'mcp__playwright__browser_evaluate').Function).toBe('js')
  expect(languages({ query: 'select 1' }, 'mcp__db__execute_sql').Query).toBe('sql')
  expect(languages({ query: 'select a colour' }, 'WebSearch').Query).toBeUndefined()
  expect(languages({ sql: 'select 1' }).Sql).toBe('sql')
  expect(languages({ command: 'npm run dev' }, 'start_process').Command).toBe('sh')
  expect(languages({ command: 'view' }, 'text_editor').Command).toBeUndefined()
  expect(languages({ edits: [{ a: 1 }], limit: 5 })).toEqual({ Edits: 'json', Limit: undefined })
  // A message or a prompt is words, whatever it is about.
  expect(languages({ prompt: 'const a = 1', message: 'SELECT the best' })).toEqual({
    Prompt: undefined,
    Message: undefined,
  })
})

it('reads JSON only where it parses, and lays a list out on its own lines', () => {
  expect(textLanguage('{"a":1}')).toBe('json')
  expect(textLanguage('{"a":')).toBeUndefined()
  expect(textLanguage('5')).toBeUndefined()
  expect(textLanguage('[info] started')).toBeUndefined()
  expect(textLanguage(`["${'x'.repeat(300_000)}"]`)).toBeUndefined()
  expect(toolAsk('[{"a":1}]', false)).toEqual({
    fields: [],
    text: '[\n  {\n    "a": 1\n  }\n]',
    source: '[{"a":1}]',
  })
})

it('takes an input still arriving as plain text, never as a command', () => {
  expect(toolAsk('{"command":"pnpm te', true)).toEqual({ fields: [], text: '{"command":"pnpm te' })
  expect(textLanguage('{"command":"pnpm te', 'Bash')).toBeUndefined()
  expect(toolAsk('{ make; }', true)).toEqual({ command: '{ make; }', fields: [] })
})

it('reads a patch as a diff, and a file’s language from its name alone', () => {
  expect(textLanguage('*** Begin Patch\n+a', 'apply_patch')).toBe('diff')
  expect(textLanguage('*** Begin Patch\n+a', 'say')).toBeUndefined()
  expect(fileLanguage('/a/Dockerfile')).toBe('dockerfile')
  expect(fileLanguage('C:\\a\\b.TSX')).toBe('tsx')
  expect(fileLanguage('constructor')).toBeUndefined()
})

it('keeps the options under a command plain in the whole input', () => {
  const text = 'ls\n\ntimeout: 5'
  const sections = inputSections(text, 'ls')
  expect(sections).toEqual([{ text: 'ls', language: 'sh' }, { text: '\ntimeout: 5' }])
  expect(sections.map((section) => section.text).join('\n')).toBe(text)
})
