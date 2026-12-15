import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { avatarStack, pullRequestPeople, type PullRequestPerson } from '@ramu/shared/pullRequestPeople'
import type { PullRequestSummary } from '@ramu/shared/types'
import { font, useTheme } from '../theme'
import { useSay } from '../i18n'
import { CommentAvatar } from './CommentAvatar'
import { T } from './ui'

const SIZE = 20

/**
 * Who a pull request belongs to, at the top of its detail, as the desktop shows it: the author's and assignees' faces
 * overlapped (three, then "+N"), then "by <author>". A long press names everyone. Pictures come through the host;
 * without one, initials.
 */
export function PullRequestOwners({
  computerId,
  pr,
}: {
  computerId: string
  pr: Pick<PullRequestSummary, 'author' | 'authorAvatarUrl' | 'assignees'>
}) {
  const say = useSay()
  const { c } = useTheme()
  const [named, setNamed] = useState(false)
  const people = pullRequestPeople(pr)
  if (!people.length) return null
  const { shown, extra } = avatarStack(people)
  const name = (person: PullRequestPerson) =>
    person.role === 'author' ? say('by {0}', { 0: person.login }) : say('Assigned to {0}', { 0: person.login })
  const everyone = people.map(name).join(', ')
  return (
    <Pressable
      accessibilityRole="text"
      accessibilityLabel={everyone}
      onLongPress={() => setNamed((open) => !open)}
      delayLongPress={300}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, minWidth: 0, flexWrap: 'wrap' }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {shown.map((person, index) => (
          <View
            key={person.login}
            style={{
              marginLeft: index ? -6 : 0,
              zIndex: shown.length - index,
              borderRadius: SIZE,
              borderWidth: 1.5,
              borderColor: c.window,
            }}
          >
            <CommentAvatar computerId={computerId} name={person.login} url={person.avatarUrl} size={SIZE} />
          </View>
        ))}
        {extra > 0 ? (
          <View
            style={{
              marginLeft: -6,
              minWidth: SIZE + 3,
              height: SIZE + 3,
              paddingHorizontal: 4,
              borderRadius: SIZE,
              borderWidth: 1.5,
              borderColor: c.window,
              backgroundColor: c.fill,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <T size={font.caption - 2} weight="600" tone="text2">
              {say('+{0}', { 0: extra })}
            </T>
          </View>
        ) : null}
      </View>
      <T size={font.caption} tone="text2" numberOfLines={named ? undefined : 1} style={{ flexShrink: 1 }}>
        {named ? everyone : pr.author ? say('by {0}', { 0: pr.author }) : name(people[0]!)}
      </T>
    </Pressable>
  )
}
