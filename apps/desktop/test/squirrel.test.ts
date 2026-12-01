import { expect, it } from 'vitest'
import { squirrelEvent } from '../src/main/squirrel'

const exe = 'C:\\Users\\a\\AppData\\Local\\ramu\\app-1.2.0\\Ramu.exe'
const update = 'C:\\Users\\a\\AppData\\Local\\ramu\\Update.exe'

it('manages shortcuts and quits for Squirrel’s install, update and uninstall runs, and opens otherwise', () => {
  expect(squirrelEvent([exe, '--squirrel-install', '1.2.0'], exe)).toEqual({
    quit: true,
    update: { file: update, args: ['--createShortcut', 'Ramu.exe'] },
  })
  expect(squirrelEvent([exe, '--squirrel-updated', '1.2.0'], exe)?.update?.args).toEqual([
    '--createShortcut',
    'Ramu.exe',
  ])
  expect(squirrelEvent([exe, '--squirrel-uninstall'], exe)?.update?.args).toEqual(['--removeShortcut', 'Ramu.exe'])
  expect(squirrelEvent([exe, '--squirrel-obsolete'], exe)).toEqual({ quit: true })
  expect(squirrelEvent([exe, '--squirrel-firstrun'], exe)).toBeNull()
  expect(squirrelEvent([exe], exe)).toBeNull()
  expect(squirrelEvent([exe, 'ramu://pair?code=1'], exe)).toBeNull()
})
