import { installCrashReports } from './problems/reportProblem'
import { LiveWindowView } from './liveView/LiveView'
import { chatMotionVariables } from '@ramu/shared/chat/presentation'
import { proseVariables } from '@ramu/shared/prose'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '@xterm/xterm/css/xterm.css'
import './ui.css'
import './styles.css'
import './chat.css'
import './motion.css'
import './prose.css'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createRoot } from 'react-dom/client'
import { errorText, isOfflineError } from './lib/errors'
import { useCallback, useEffect, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient, invalidateDataOn, recoverDataOn, retryFailedOn } from './dataQueries'
import { hostSyncing } from './workspace/hostSync'
import { bridge } from './ipc'
import { ownHostId } from './hosts'
import { pruneDrafts } from './composer/drafts'
import { installSettingsQueue } from './settings/settingsQueue'
import { installAppearance } from './appearance'
import { installFloatingScrollbars } from './lib/floatingScrollbars'
import { installKeyboardIntent } from './lib/keyboardIntent'
import { installPulseClock } from './lib/pulseClock'
import { installRestingCaret } from './lib/restingCaret'
import { installSelectionDismiss } from './lib/selectionDismiss'
import { installTheme } from './theme/themes'
import { installThemeSync } from './theme/themeSync'
import { App } from './App'
import { ArtifactWindowView } from './pages/ArtifactWindow'
import { HostProvider } from './workspace/HostProvider'
import { StartupScreen } from './Brand'
import { loadWaiting } from './lib/loadLater'
import { ErrorBoundary } from './ErrorBoundary'

for (const [name, value] of Object.entries({ ...chatMotionVariables, ...proseVariables }))
  document.documentElement.style.setProperty(name, value)

function Startup() {
  const [fontsReady, setFontsReady] = useState(false)
  const [appReady, setAppReady] = useState(false)
  const onReady = useCallback(() => {
    // Read by scripts/perf/perf.mjs --startup.
    performance.mark('ramu:ready')
    setAppReady(true)
  }, [])
  useEffect(() => {
    let disposed = false
    void Promise.all([
      document.fonts.load('13px "Geist Variable"'),
      document.fonts.load('600 13px "Geist Variable"'),
      document.fonts.load('13px "Geist Mono Variable"'),
    ])
      .catch(() => undefined)
      .then(() => {
        if (disposed) return
        setFontsReady(true)
      })
    return () => {
      disposed = true
    }
  }, [])
  useEffect(() => {
    // Every host's cached reads go stale on that host's own events (this window may show several hosts' stores).
    const host = (from?: string) => from ?? ownHostId()
    const offs = [
      bridge.on('fs:changed', (_, from) => {
        void invalidateDataOn(host(from), 'files', 'git')
      }),
      // Ref changes (a fetch, a branch made in a terminal) arrive only here, not as file changes.
      bridge.on('git:state', (_, from) => {
        void invalidateDataOn(host(from), 'git')
      }),
      // The agent pushed or ran a `gh pr` command: pull request reads on screen read again now. The diff under review
      // stays as read; newer commits are offered.
      bridge.on('forge:changed', (_, from) => {
        void queryClient.invalidateQueries({
          queryKey: ['ipc', host(from)],
          predicate: ({ queryKey: [, , method] }) =>
            String(method).startsWith('forge.') && method !== 'forge.pullRequestFiles',
        })
      }),
      bridge.on('background:changed', (_, from) => {
        void invalidateDataOn(host(from), 'reviews', 'tasks')
      }),
      bridge.on('agent:event', (_, from) => {
        void invalidateDataOn(host(from), 'agent')
      }),
      bridge.on('background:connection', ({ connected, resumed }, from) => {
        // A connection that resumed was sent what it missed; only a real gap needs everything read again.
        if (connected && !resumed) hostSyncing(host(from), recoverDataOn(host(from)))
        // Reads that failed while it was away have no event coming to correct them.
        else if (connected) void retryFailedOn(host(from))
      }),
    ]
    return () => offs.forEach((off) => off())
  }, [])
  return (
    <StartupScreen ready={fontsReady && appReady} onShown={loadWaiting}>
      <ErrorBoundary scope="app">
        <HostProvider>
          <TooltipProvider delay={350}>
            <App onReady={onReady} />
          </TooltipProvider>
        </HostProvider>
      </ErrorBoundary>
    </StartupScreen>
  )
}

installAppearance()
installTheme()
installThemeSync()
installFloatingScrollbars()
installKeyboardIntent()
installRestingCaret()
installPulseClock()
installSelectionDismiss()

// A call made in the background to a host that went offline (lost, timed out, never sent) is expected, not a crash:
// the views show the host as offline and read again on reconnect. Anything else stays an unhandled rejection.
window.addEventListener('unhandledrejection', (event) => {
  if (isOfflineError(event.reason)) {
    event.preventDefault()
    console.warn('A call to an offline host was dropped:', errorText(event.reason))
  }
})
installCrashReports()

const query = new URLSearchParams(location.search)
const artifactWindow = { host: query.get('host'), artifact: query.get('artifact') }
// Fonts and application data load behind the startup mark, which fades into the app.
if (artifactWindow.host && artifactWindow.artifact) {
  // An artifact's own window: that artifact alone, as its installed app opens it.
  createRoot(document.getElementById('root')!).render(
    <QueryClientProvider client={queryClient}>
      <ErrorBoundary scope="app">
        <TooltipProvider delay={350}>
          <ArtifactWindowView hostId={artifactWindow.host} artifactId={artifactWindow.artifact} />
        </TooltipProvider>
      </ErrorBoundary>
    </QueryClientProvider>,
  )
} else if (query.has('live')) {
  // The live view window: one thread's view and Stop, nothing else of the workspace.
  createRoot(document.getElementById('root')!).render(
    <QueryClientProvider client={queryClient}>
      <ErrorBoundary scope="app">
        <LiveWindowView />
      </ErrorBoundary>
    </QueryClientProvider>,
  )
} else {
  pruneDrafts()
  installSettingsQueue()
  createRoot(document.getElementById('root')!).render(
    <QueryClientProvider client={queryClient}>
      <Startup />
    </QueryClientProvider>,
  )
}
