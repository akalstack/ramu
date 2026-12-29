import { expect, it } from 'vitest'
import { isPersonApp, linuxAppPaths, splitEnvironment } from '../src/personApps'

/** One line as `ps -Eww` prints it, with the environment an agent's command passes on. */
const mac = (command: string, environment = '', own = { XPC_SERVICE_NAME: '0' }) =>
  isPersonApp(splitEnvironment(`${command} RAMU_OWNER=s1 PATH=/usr/bin ${environment}`), 'darwin', own)
const opened = 'XPC_SERVICE_NAME=application.com.example.app.1.2'

it('knows an installed Mac app, its helpers and what it brings along as the person’s', () => {
  for (const command of [
    '/Applications/OrbStack.app/Contents/MacOS/OrbStack --internal-cli-background',
    '/Applications/OrbStack.app/Contents/Frameworks/OrbStack Helper.app/Contents/Frameworks/OrbStack Network Helper.app/Contents/MacOS/OrbStack Network Helper --link 0',
    '/Applications/Docker.app/Contents/MacOS/com.docker.backend services',
    '/Users/sari/Applications/Editor.app/Contents/MacOS/Electron /w/app.js',
    '/Volumes/Drive/Applications/Setapp/Notes.app/Contents/MacOS/Notes',
    '/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome http://localhost:5173',
  ])
    expect(mac(command), command).toBe(true)
  const postgres = '/Applications/Postgres.app/Contents/Versions/16/bin/postgres -p 5432'
  expect(mac(postgres, opened)).toBe(true)
  // The agent ran that program itself, from a Ramu that macOS opened.
  expect(mac(postgres, 'XPC_SERVICE_NAME=0')).toBe(false)
  expect(mac(postgres, opened, { XPC_SERVICE_NAME: 'application.com.example.app.1.2' })).toBe(false)
})

it('leaves dev servers, daemons, test browsers and apps from a worktree with their thread', () => {
  for (const command of [
    'node /w/node_modules/vite/bin/vite.js',
    '/w/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron .',
    '/w/dist/mac-arm64/My App.app/Contents/MacOS/My App',
    '/Users/sari/Applications/shop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron .',
    '/Users/sari/Library/Caches/ms-playwright/chromium-1/chrome-mac/Chromium.app/Contents/MacOS/Chromium --headless',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --headless=new --screenshot',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --remote-debugging-pipe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=/var/folders/x/T/profile',
    '/Applications/Firefox.app/Contents/MacOS/firefox -profile /tmp/rust_mozprofile',
    '/Applications/Xcode.app/Contents/Developer/Library/Frameworks/Python3.framework/Versions/3.9/Resources/Python.app/Contents/MacOS/Python -m http.server',
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/java org.gradle.launcher.daemon.bootstrap.GradleDaemon 9',
    // Only its environment names an installed app.
    'nohup ./serve.sh CHROME=/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ])
    expect(mac(command), command).toBe(false)
  // An app's Electron acting as Node runs somebody's script.
  expect(mac('/Applications/Editor.app/Contents/MacOS/Electron /w/serve.js', 'ELECTRON_RUN_AS_NODE=1')).toBe(false)
})

it('knows a Linux host’s installed apps by its menu entries', () => {
  const links: Record<string, string> = {
    '/usr/bin/google-chrome-stable': '/opt/google/chrome/google-chrome',
    '/usr/bin/firefox': '/usr/lib/firefox/firefox',
    gimp: '/usr/bin/gimp-3',
  }
  const paths = linuxAppPaths(
    [
      '[Desktop Entry]\nExec=/usr/share/code/code %F\n[Desktop Action new]\nExec=/usr/share/code/code --new-window',
      '[Desktop Entry]\nExec=/usr/bin/google-chrome-stable %U',
      '[Desktop Entry]\nExec=env MOZ_X=1 /usr/bin/firefox %u',
      '[Desktop Entry]\nExec="/opt/Docker Desktop/bin/docker-desktop"',
      '[Desktop Entry]\nExec=gimp %U',
      '[Desktop Entry]\nExec=env HINT=/x.desktop /snap/bin/spotify %U',
      '[Desktop Entry]\nExec=/usr/bin/python3.12\nTerminal=true',
      '[Desktop Entry]\nExec=/home/sari/shop/node_modules/electron/dist/electron .',
    ],
    (path) => links[path] ?? path,
  )
  expect(paths.sort()).toEqual([
    '/opt/Docker Desktop/bin/',
    '/opt/google/chrome/',
    '/snap/spotify/',
    '/usr/bin/gimp-3',
    '/usr/lib/firefox/',
    '/usr/share/code/',
  ])
  const linux = (executable: string, command = executable, environment = '') =>
    isPersonApp({ executable, command, environment: `RAMU_OWNER=s1\0${environment}` }, 'linux', {}, paths)
  expect(linux('/usr/share/code/code')).toBe(true)
  expect(linux('/opt/google/chrome/chrome')).toBe(true)
  expect(linux('/opt/Docker Desktop/bin/com.docker.backend')).toBe(true)
  expect(linux('/snap/spotify/80/usr/share/spotify/spotify')).toBe(true)
  expect(linux('/usr/bin/gimp-3')).toBe(true)
  expect(linux('/app/bin/zed', 'zed', 'FLATPAK_ID=dev.zed.Zed')).toBe(true)
  expect(linux('/usr/bin/node', 'node server.js')).toBe(false)
  expect(linux('/usr/bin/python3.12', 'python3 -m http.server')).toBe(false)
  expect(linux('/opt/google/chrome/chrome', '/opt/google/chrome/chrome --headless')).toBe(false)
  expect(linux('/w/node_modules/electron/dist/electron', 'electron .')).toBe(false)
  expect(linux('/usr/share/code/code', 'code cli.js', 'ELECTRON_RUN_AS_NODE=1')).toBe(false)
})
