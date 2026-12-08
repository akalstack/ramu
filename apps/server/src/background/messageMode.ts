/**
 * How auto reaches a running thread: its starter and Ramu's chat steer, since their messages correct or add to the work
 * underway; a peer queues behind the current turn, so it does not derail the step the thread is on.
 */
export function messageMode(
  mode: 'auto' | 'queue' | 'steer',
  sender: { chat: boolean; relation?: 'started' | 'starter' | 'following' | 'follower' },
): 'queue' | 'steer' {
  if (mode === 'queue' || mode === 'steer') return mode
  return sender.chat || sender.relation === 'started' || sender.relation === 'following' ? 'steer' : 'queue'
}
