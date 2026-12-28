import { expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { currentToolCall, currentToolName } from '@ramu/shared/toolNames'
import { CHAT_APP_GUIDANCE, IN_APP_CHAT_GUIDANCE } from '../src/agent/guidance'
import { THREADS_GUIDE, threadStartDescription } from '../src/agent/threadGuide'

const SOURCE = join(import.meta.dirname, '../src')

/**
 * Where "project" means one of the person's long conversations, or is somebody else's word. Anything else in a tool's
 * text is taken for a code folder, which is a repository: reword the text, or add the phrase here when it is right.
 */
const CONVERSATION = [
  /\b(?:in|from|of|this|another|new|a|to) (?:a )?project(?:'s|’s)?\b(?! (?:name|id|folder|root|directory|path|scope)\b)/gi,
  /\bperson(?:'s|’s) projects\b|\bone of the person(?:'s|’s) (?:long )?projects\b/gi,
  /\bthe Project folder\b|\bthe project's details\b/g,
  // A kind of note, a page made of several files, and Asana's own word.
  /\bproject: ongoing work\b|\bmulti-file projects\b/g,
]
const codeFolder = (text: string) => {
  const left = CONVERSATION.reduce((rest, phrase) => rest.replace(phrase, ''), text)
  return /.{0,60}\bprojects?(?:Ids?|Names?)?\b.{0,40}/i.exec(left)?.[0]
}

interface ListedTool {
  name: string
  file: string
  texts: string[]
  inputs: string[]
}

/** Every tool the server registers, read from its source: most need a running host before they can be listed. */
function listedTools(): ListedTool[] {
  const files = readdirSync(SOURCE, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.includes('assets'))
    .map((file) => ts.createSourceFile(file, readFileSync(join(SOURCE, file), 'utf8'), ts.ScriptTarget.Latest, true))
  const own = new Map(files.map((file) => [file, new Map<string, ts.Expression>()]))
  const exported = new Map<string, ts.Expression>()
  for (const file of files)
    for (const statement of file.statements)
      if (ts.isVariableStatement(statement))
        for (const { name, initializer } of statement.declarationList.declarations)
          if (ts.isIdentifier(name) && initializer) {
            own.get(file)!.set(name.text, initializer)
            if (statement.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword))
              exported.set(name.text, initializer)
          }
  // The value an identifier stands for, where it is one of the constants a tool's text and inputs are made of.
  const constant = (node: ts.Identifier) => {
    const { parent } = node
    if (ts.isPropertyAccessExpression(parent) && parent.name === node) return undefined
    if (ts.isPropertyAssignment(parent) && parent.name === node) return undefined
    return own.get(node.getSourceFile())!.get(node.text) ?? exported.get(node.text)
  }

  // `input.shape.source` takes one input of another schema, not all of them.
  const pickedInput = (node: ts.Node) => {
    if (!ts.isPropertyAccessExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return undefined
    const { expression, name } = node.expression
    const from = name.text === 'shape' && ts.isIdentifier(expression) ? constant(expression) : undefined
    let found: ts.Expression | undefined
    const find = (part: ts.Node): void => {
      if (ts.isPropertyAssignment(part) && part.name.getText() === node.name.text) found ??= part.initializer
      else ts.forEachChild(part, find)
    }
    if (from) find(from)
    return found
  }

  const tools: ListedTool[] = []
  for (const file of files) {
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && /(?:\.registerTool|^tool)$/.test(node.expression.getText(file))) {
        const [name, ...rest] = node.arguments
        if (name && ts.isStringLiteralLike(name)) {
          const tool: ListedTool = {
            name: name.text,
            file: relative(SOURCE, join(SOURCE, file.fileName)),
            texts: [],
            inputs: [],
          }
          const seen = new Set<ts.Expression>()
          const omitted = new Set<string>()
          const read = (part: ts.Node): void => {
            // The handler is code, not something an agent reads; `z` helpers inside an input stay.
            if (ts.isArrowFunction(part) || ts.isFunctionExpression(part)) return
            if (ts.isStringLiteralLike(part) || ts.isTemplateHead(part) || ts.isTemplateMiddleOrTemplateTail(part))
              tool.texts.push(part.text)
            if (ts.isPropertyAssignment(part))
              // `.omit({ x: true })` takes an input away.
              if (part.initializer.kind === ts.SyntaxKind.TrueKeyword) omitted.add(part.name.getText())
              else tool.inputs.push(part.name.getText())
            const schema = pickedInput(part)
            if (schema) return read(schema)
            const value = ts.isIdentifier(part) ? constant(part) : undefined
            if (value && !seen.has(value)) {
              seen.add(value)
              read(value)
            }
            ts.forEachChild(part, read)
          }
          rest.filter((argument) => !ts.isArrowFunction(argument)).forEach(read)
          tools.push({ ...tool, inputs: tool.inputs.filter((input) => !omitted.has(input)) })
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
  }
  return tools
}

it('calls a code folder a repository in every tool an agent sees', () => {
  const tools = listedTools()
  // Enough that a change to how tools are registered cannot leave this test reading nothing.
  expect(tools.length).toBeGreaterThan(140)
  const wrong = tools.flatMap(({ name, file, texts, inputs }) => {
    const found = [
      ...(currentToolName(name) !== name ? ['its name is an old one'] : []),
      ...inputs.filter((input) => /^projects?(?:Ids?|Names?)?$/i.test(input)).map((input) => `input ${input}`),
      ...texts.flatMap((text) => codeFolder(text) ?? []),
    ]
    return found.map((what) => `${name} (${file}): ${what}`)
  })
  expect(wrong).toEqual([])
  expect(tools.map(({ name }) => name).filter((name) => /project/.test(name))).toEqual([
    'project_instructions',
    'project_start',
  ])
})

it('calls it a repository in the guides too, without explaining an old meaning', () => {
  for (const text of [THREADS_GUIDE, threadStartDescription(8), CHAT_APP_GUIDANCE, IN_APP_CHAT_GUIDANCE]) {
    expect(codeFolder(text)).toBeUndefined()
    expect(text).not.toMatch(/project (?:still )?means/)
  }
})

it('would catch the old wording', () => {
  for (const text of ['Narrow by project name', 'Pass project to choose one', 'List the projects here', 'projectId'])
    expect(codeFolder(text), text).toBeDefined()
  expect(codeFolder("in a project, its Context's repositories")).toBeUndefined()
  expect(currentToolCall('project_list', {}).name).toBe('repository_list')
})
