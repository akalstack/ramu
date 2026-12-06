import { goBackOrHome } from '../runtime/navigation'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { TerminalScreen } from '../components/TerminalScreen'
import { SETUP_CTX } from '../runtime/setupCommand'

/** A terminal outside any chat: a project's folders, a worktree, a project-less chat's folder, or a sign-in shell. */
export default function WorkspaceTerminal() {
  const { computer, ctx, focus } = useLocalSearchParams<{ computer: string; ctx: string; focus?: string }>()
  const router = useRouter()
  const back = () => goBackOrHome(router)
  return (
    <TerminalScreen
      computerId={computer}
      ctx={ctx}
      focus={focus}
      onBack={back}
      // A sign-in shell closes itself once it succeeds; there is nothing left to show.
      onClosed={ctx === SETUP_CTX ? back : undefined}
    />
  )
}
