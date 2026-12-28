import { Alert } from 'react-native'
import type { MergeMethod, MissingReview } from '@ramu/shared/types'
import { MERGE_WITHOUT_REVIEW, mergeWithoutReviewAction, mergeWithoutReviewQuestion } from '@ramu/shared/mergeWait'
import type { useSay } from '../i18n'
import { useStore } from '../runtime/store'

/** Merges now, on the pull request's host, the commit the missing review was read for. */
export function useMergeWithoutReview(computerId: string, taskId: string | undefined, repoId: string, url: string) {
  const { invoke } = useStore()
  return async (missing: MissingReview, method: MergeMethod, deleteBranch: boolean) => {
    if (!taskId) return
    const action = mergeWithoutReviewAction(missing, method, deleteBranch)
    await invoke(computerId, 'forge.pullRequestAction', taskId, repoId, url, action)
  }
}

/** Asks once, naming who has not reviewed and where it merges to. An alert shows over a sheet too. */
export function confirmMergeWithoutReview(say: ReturnType<typeof useSay>, missing: MissingReview, merge: () => void) {
  const question = mergeWithoutReviewQuestion(missing)
  Alert.alert(say(MERGE_WITHOUT_REVIEW), say(question.text, question.values), [
    { text: say('Cancel'), style: 'cancel' },
    { text: say(MERGE_WITHOUT_REVIEW), onPress: merge },
  ])
}
