import { useEffect, useState } from 'react'
import { View } from 'react-native'
import type { ManagedSkill } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { messageOf, saveSkillDraft, skillDraftProblem, skillName, type SkillDraft } from '../runtime/customize'
import { useStore } from '../runtime/store'
import { font, space } from '../theme'
import { Button, Card, Sheet, T, TextField } from './ui'

/**
 * Write a skill, or edit one of your own, as a full-screen sheet: its name (new skills only), when an agent should use
 * it, and the SKILL.md body in a plain multi-line field. Saving a new one makes it for every agent in every project.
 */
export function SkillEditor({
  hostId,
  draft,
  onClose,
  onSaved,
}: {
  hostId: string
  /** null: closed. */
  draft: SkillDraft | null
  onClose: () => void
  onSaved: (skill: ManagedSkill) => void
}) {
  const say = useSay()
  const store = useStore()
  const [value, setValue] = useState<SkillDraft>(draft ?? { name: '', description: '', content: '' })
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!draft) return
    setValue(draft)
    setTried(false)
    setError('')
  }, [draft])
  const problem = skillDraftProblem(value)
  const save = async () => {
    setTried(true)
    if (problem) return
    setBusy(true)
    setError('')
    try {
      const skill = await saveSkillDraft((method, ...args) => store.invoke(hostId, method, ...args), value)
      onSaved(skill)
    } catch (reason) {
      setError(messageOf(reason))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={!!draft}
      onClose={onClose}
      presentation="screen"
      title={draft?.id ? say('Edit {name}', { name: draft.name }) : say('Write a skill')}
    >
      <View style={{ paddingBottom: space.xl, gap: space.m }}>
        <Card style={{ marginHorizontal: space.l, padding: space.m, gap: space.m }}>
          {draft?.id ? null : (
            <TextField
              label={say('Name')}
              value={value.name}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="release-notes"
              help={say('Short, lowercase, with hyphens. Writing @ and its name runs it as a helper.')}
              onChangeText={(name) => setValue({ ...value, name: skillName(name) })}
            />
          )}
          <TextField
            label={say('When to use it')}
            value={value.description}
            multiline
            placeholder={say('When an agent should use it, in one sentence')}
            onChangeText={(description) => setValue({ ...value, description })}
          />
        </Card>
        <Card style={{ marginHorizontal: space.l, padding: space.m }}>
          <TextField
            label={say('Instructions')}
            value={value.content}
            multiline
            autoCapitalize="sentences"
            placeholder={say('The steps an agent follows, in plain sentences')}
            help={say('The body of its SKILL.md, in Markdown.')}
            style={{ minHeight: 280 }}
            onChangeText={(content) => setValue({ ...value, content })}
          />
        </Card>
        <View style={{ paddingHorizontal: space.l, gap: space.s }}>
          {(tried && problem) || error ? (
            <T size={font.caption} tone="bad" accessibilityLiveRegion="polite">
              {error || say(problem ?? '')}
            </T>
          ) : null}
          <Button size="lg" title={busy ? say('Saving…') : say('Save')} busy={busy} onPress={() => void save()} />
          {draft?.id ? null : (
            <T size={font.caption} tone="text2">
              {say('Every agent gets it in every repository. Learning never changes it.')}
            </T>
          )}
        </View>
      </View>
    </Sheet>
  )
}
