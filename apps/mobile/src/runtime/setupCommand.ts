import { useRouter } from 'expo-router'
import { useStore } from './store'
import { showError } from './toast'

/** The host keeps sign-in shells under this name, in its home folder, apart from any project's shells. */
export const SETUP_CTX = 'provider-setup'

/**
 * Runs a sign-in command (a provider's login, `gh auth login`) in a new shell on the host, as the desktop's setup
 * terminal does, and opens the terminal on it so the person can follow its link and answer its prompts. The shell
 * closes itself once the command succeeds, which takes the phone back; `onDone` then reads the new state.
 */
export function useSetupCommand() {
  const store = useStore()
  const router = useRouter()
  return async (computerId: string, command: string | Promise<string | null>) => {
    try {
      const line = await command
      if (!line) return
      const terminal = await store.invoke(computerId, 'term.openSetup', 80, 24)
      await store.invoke(computerId, 'term.write', terminal.id, `${line}${terminal.exitOnSuccess ?? ''}\r`)
      router.push({ pathname: '/terminal', params: { computer: computerId, ctx: SETUP_CTX, focus: terminal.id } })
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error))
    }
  }
}
