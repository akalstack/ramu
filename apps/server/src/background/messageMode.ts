/**
 * How auto reaches a running thread: its starter, and a thread outside its project passing on the person's request (which
 * then follows it), steer, since their messages correct or add to the work underway; a peer queues behind the current
 * turn, so it does not derail the step the thread is on. `now` steers wherever nothing can be sent at once, such as to a
 * message that waits for another thread first.
 */
export function messageMode(
  mode: 'auto' | 'queue' | 'steer' | 'now',
  sender: { follows: boolean; relation?: 'started' | 'starter' | 'following' | 'follower' },
): 'queue' | 'steer' {
  if (mode === 'queue' || mode === 'steer') return mode
  if (mode === 'now') return 'steer'
  return sender.follows || sender.relation === 'started' || sender.relation === 'following' ? 'steer' : 'queue'
}
