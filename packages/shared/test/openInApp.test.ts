import { expect, it } from 'vitest'
import { opensInApp } from '../src/openInApp'

it('opens files that are read, looked at or played', () => {
  for (const name of ['film.mp4', 'report.pdf', 'notes.txt', 'archive.zip', 'page.html', 'a.b/Budget.XLSX'])
    expect(opensInApp(name), name).toBe(true)
})

it('never opens programs, scripts, installers or names that hide what they are', () => {
  for (const name of [
    'Setup.exe',
    'setup.EXE',
    'setup.exe.',
    'setup.exe ',
    'installer.pkg',
    'disk.dmg',
    'run.command',
    'deploy.sh',
    'tool.py',
    'link.lnk',
    'site.webloc',
    'app.desktop',
    'photo.jpg.scr',
    'bin/node',
    '.bashrc',
    '',
  ])
    expect(opensInApp(name), name).toBe(false)
})
