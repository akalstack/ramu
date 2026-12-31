import { describe, expect, it } from 'vitest'
import { ADDED_LANGUAGES, codeBlockLabel, codeLanguage, dedentCode, languageName } from '../src/workspace/codeLanguage'
import { fileLanguage } from '../src/chat/toolLanguage'

describe('thread code language', () => {
  it('uses explicit language aliases and file extensions before inference', () => {
    expect(codeLanguage('const a = 1', 'python')).toBe('py')
    expect(codeLanguage('', 'src/Button.tsx')).toBe('tsx')
    expect(codeLanguage('const a = 1', 'text')).toBe('txt')
    expect(codeLanguage('', 'dockerfile')).toBe('dockerfile')
  })
  it('knows an added language by its name and its files, with a readable name', () => {
    expect(
      ADDED_LANGUAGES.map(({ id, extensions }) => [codeLanguage('', id), extensions.includes(codeLanguage('', id))]),
    ).toEqual(ADDED_LANGUAGES.map(({ id }) => [codeLanguage('', id), true]))
    expect(codeLanguage('', 'blood')).toBe('blood')
    expect(codeLanguage('', 'src/main.mbt')).toBe('mbt')
    expect(codeBlockLabel('x', 'blood')).toEqual({ label: 'Blood', icon: 'file.blood' })
    expect(languageName('mbt')).toBe('MoonBit')
    expect(fileLanguage('app/main.blood')).toBe('blood')
    expect(codeBlockLabel('all: build', 'make')).toEqual({ label: 'Makefile', icon: 'Makefile' })
  })
  it('detects common unlabeled snippets conservatively', () => {
    expect(codeLanguage('<Button className="h-8" onClick={() => commit()}>Commit</Button>')).toBe('jsx')
    expect(codeLanguage('interface Props { name: string }\n<Button />')).toBe('tsx')
    expect(codeLanguage('const count: number = 1')).toBe('ts')
    expect(codeLanguage('def hello():\n    print("hi")')).toBe('py')
    expect(codeLanguage('{"hello":"world"}')).toBe('json')
    expect(codeLanguage('git status')).toBe('sh')
    expect(codeLanguage('Here is some ordinary text.')).toBe('txt')
  })
})

describe('code block header', () => {
  it('names a file, a lone path or the language', () => {
    expect(codeBlockLabel('x', 'src/app.ts')).toEqual({ label: 'app.ts', icon: 'src/app.ts', title: 'src/app.ts' })
    expect(codeBlockLabel('skills/system/run-workflow/SKILL.md\n')).toEqual({ label: 'Path', icon: 'SKILL.md' })
    expect(codeBlockLabel('/Users/me/.gemini/antigravity-cli/builtin').label).toBe('Path')
    expect(codeBlockLabel('pnpm test', 'sh')).toEqual({ label: 'Shell', icon: 'file.sh' })
    expect(codeBlockLabel('just some words').label).toBe('Text')
    expect(languageName('zig')).toBe('Zig')
    expect(languageName('qml')).toBe('QML')
    expect(codeBlockLabel('x', 'powershell').label).toBe('PowerShell')
    expect(codeBlockLabel('x', 'golang').label).toBe('Go')
  })

  it('drops shared indentation and blank edge lines but keeps relative indentation', () => {
    expect(dedentCode('\n    if (a) {\n      b()\n    }\n\n')).toBe('if (a) {\n  b()\n}')
    expect(dedentCode('   /Users/me/file')).toBe('/Users/me/file')
    expect(dedentCode('a\n  b')).toBe('a\n  b')
  })
})

describe('code block icons match the explorer', () => {
  it('gives a fence the same icon the explorer gives a file of that language', async () => {
    const { fileIconStyle } = await import('../src/workspace/fileIcons')
    const same = (hint: string, file: string) =>
      expect(fileIconStyle(codeBlockLabel('x y', hint).icon)).toEqual(fileIconStyle(file))
    same('sh', 'run.sh')
    same('console', 'run.sh')
    same('powershell', 'build.ps1')
    same('golang', 'main.go')
    same('docker', 'Dockerfile')
    same('patch', 'fix.patch')
    same('dotenv', '.env')
    same('json', 'data.json')
    same('terminal', 'run.sh')
    same('ts', 'a.ts')
    same('python', 'a.py')
    same('dockerfile', 'Dockerfile')
    same('makefile', 'Makefile')
  })
})
