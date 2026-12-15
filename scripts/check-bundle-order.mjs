// The server and desktop main bundles put every module in one scope, as `var`. A module-level value built from an import
// that the bundle places later is therefore silently `undefined` (an import cycle decides that order), and tests that
// run the source don't see it. This reads the built files and fails on any such use. Run after `pnpm build`.
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const BUNDLES = ['apps/server/dist', 'apps/desktop/out/main']

/**
 * Module-level code that reads a top-level binding before the line that assigns it. Calls of top-level functions and
 * classes are followed; code in other functions runs later and may name anything.
 */
export function earlyUses(code, fileName = 'bundle.js') {
  const source = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const options = { allowJs: true, noLib: true, noResolve: true, target: ts.ScriptTarget.Latest }
  const host = {
    getSourceFile: (name) => (name === fileName ? source : undefined),
    getDefaultLibFileName: () => 'lib.d.ts',
    writeFile: () => {},
    getCurrentDirectory: () => '',
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (name) => name === fileName,
    readFile: () => undefined,
  }
  const checker = ts.createProgram([fileName], options, host).getTypeChecker()

  // Each top-level `var`/`let`/`const`/`class`, by symbol, with where its value is assigned.
  const assigned = new Map()
  const callable = new Map()
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement))
      for (const declaration of statement.declarationList.declarations) {
        const names = []
        const collect = (name) =>
          ts.isIdentifier(name)
            ? names.push(name)
            : name.elements.forEach((element) => !ts.isOmittedExpression(element) && collect(element.name))
        collect(declaration.name)
        for (const name of names) {
          const symbol = checker.getSymbolAtLocation(name)
          const value = declaration.initializer
          // `var x;` assigns nothing here; a later statement does.
          if (value) assigned.set(symbol, statement.pos)
          if (value && (ts.isFunctionLike(value) || ts.isClassExpression(value))) callable.set(symbol, value)
        }
      }
    else if (ts.isClassDeclaration(statement) && statement.name) {
      const symbol = checker.getSymbolAtLocation(statement.name)
      assigned.set(symbol, statement.pos)
      callable.set(symbol, statement)
    } else if (ts.isFunctionDeclaration(statement) && statement.name)
      callable.set(checker.getSymbolAtLocation(statement.name), statement)
  }

  const found = new Map()
  const line = (position) => source.getLineAndCharacterOfPosition(position).line + 1

  /** Walks code that runs at `at`, the position of the top-level statement being evaluated. */
  function run(node, at, followed) {
    if (ts.isFunctionLike(node)) return
    if (ts.isClassLike(node)) {
      // Only `extends`, computed names and static values run when the class is made.
      node.heritageClauses?.forEach((clause) => clause.types.forEach((type) => run(type.expression, at, followed)))
      for (const member of node.members) {
        if (member.name && ts.isComputedPropertyName(member.name)) run(member.name.expression, at, followed)
        const isStatic = ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static
        if (ts.isPropertyDeclaration(member) && isStatic && member.initializer) run(member.initializer, at, followed)
        if (ts.isClassStaticBlockDeclaration(member)) run(member.body, at, followed)
      }
      return
    }
    if (ts.isIdentifier(node)) {
      const symbol = ts.isShorthandPropertyAssignment(node.parent)
        ? checker.getShorthandAssignmentValueSymbol(node.parent)
        : checker.getSymbolAtLocation(node)
      const ready = assigned.get(symbol)
      const writes =
        ts.isBinaryExpression(node.parent) &&
        node.parent.left === node &&
        node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
      if (ready !== undefined && ready > at && !writes)
        found.set(`${node.text}@${line(at)}`, { name: node.text, line: line(at), definedAt: line(ready) })
      return
    }
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      let target = node.expression
      while (ts.isParenthesizedExpression(target)) target = target.expression
      if (ts.isFunctionExpression(target) || ts.isArrowFunction(target)) run(target.body, at, followed)
      else if (ts.isIdentifier(target)) call(checker.getSymbolAtLocation(target), at, followed)
    }
    if (ts.isPropertyAccessExpression(node)) return run(node.expression, at, followed)
    if (ts.isPropertyAssignment(node) && !ts.isComputedPropertyName(node.name))
      return run(node.initializer, at, followed)
    ts.forEachChild(node, (child) => run(child, at, followed))
  }

  function call(symbol, at, followed) {
    const target = callable.get(symbol)
    if (!target || followed.has(target)) return
    followed.add(target)
    if (ts.isClassLike(target)) {
      for (const member of target.members) {
        if (ts.isConstructorDeclaration(member) && member.body) run(member.body, at, followed)
        if (ts.isPropertyDeclaration(member) && member.initializer) run(member.initializer, at, followed)
      }
      for (const clause of target.heritageClauses ?? [])
        for (const type of clause.types)
          if (ts.isIdentifier(type.expression)) call(checker.getSymbolAtLocation(type.expression), at, followed)
    } else if (target.body) run(target.body, at, followed)
  }

  for (const statement of source.statements)
    if (
      !ts.isFunctionDeclaration(statement) &&
      !ts.isImportDeclaration(statement) &&
      !ts.isExportDeclaration(statement)
    )
      run(statement, statement.pos, new Set())
  return [...found.values()]
}

/** Files of one bundle that import each other, where the same trap applies across files. */
export function importCycles(files) {
  // Dynamic `import()` loads after the importer has run, so only static imports and re-exports can form the trap.
  const imports = new Map(
    [...files].map(([name, code]) => [
      name,
      ts
        .createSourceFile(name, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS)
        .statements.filter(
          (node) => (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier,
        )
        .map((node) => join(name, '..', node.moduleSpecifier.text))
        .filter((file) => files.has(file)),
    ]),
  )
  const cycles = []
  const done = new Set()
  const visit = (name, path) => {
    if (path.includes(name)) return void cycles.push([...path.slice(path.indexOf(name)), name])
    if (done.has(name)) return
    imports.get(name).forEach((next) => visit(next, [...path, name]))
    done.add(name)
  }
  imports.forEach((_, name) => visit(name, []))
  return cycles
}

function main() {
  const problems = []
  for (const bundle of BUNDLES) {
    const folder = join(root, bundle)
    const files = new Map(
      readdirSync(folder, { recursive: true })
        .filter((name) => name.endsWith('.js'))
        .map((name) => [join(folder, name), readFileSync(join(folder, name), 'utf8')]),
    )
    if (!files.size) throw new Error(`Nothing to check in ${bundle}. Run pnpm build first.`)
    for (const [path, code] of files)
      for (const use of earlyUses(code, path))
        problems.push(
          `${relative(root, path)}:${use.line} uses ${use.name} before it is assigned (line ${use.definedAt})`,
        )
    for (const cycle of importCycles(files))
      problems.push(`Bundle files import each other: ${cycle.map((path) => relative(root, path)).join(' -> ')}`)
  }
  if (problems.length) {
    console.error(problems.join('\n'))
    console.error('Move the shared value into a module without an import cycle.')
    process.exitCode = 1
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
