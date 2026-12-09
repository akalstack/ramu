/**
 * How auto reaches a running thread: its starter, and a thread outside its project passing on the person's request (which
 * then follows it), steer, since their messages correct or add to the work underway; a peer queues behind the current
 * turn, so it does not derail the step the thread is on.
 */
export function messageMode(
  mode: 'auto' | 'queue' | 'steer',
  sender: { follows: boolean; relation?: 'started' | 'starter' | 'following' | 'follower' },
): 'queue' | 'steer' {
  if (mode === 'queue' || mode === 'steer') return mode
  return sender.follows || sender.relation === 'started' || sender.relation === 'following' ? 'steer' : 'queue'
}
