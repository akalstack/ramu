import { View } from 'react-native'
import type { RepositoryChoice } from '@ramu/shared/chatRepositories'
import { useSay } from '../i18n'
import { space } from '../theme'
import { ChoiceRow, Hint, RowLabel } from './SettingRows'
import { Button, Card, Divider, Row, SectionLabel } from './ui'

/** The repositories a person or a group's people may read, each with Remove, and one to add. */
export function RepositoryPicks({
  help,
  picked,
  choices,
  disabled,
  onChange,
}: {
  help: string
  picked: string[]
  choices: RepositoryChoice[]
  disabled: boolean
  onChange: (repositoryId: string, on: boolean) => void
}) {
  const say = useSay()
  const addable = choices.filter(({ id }) => !picked.includes(id))
  const shown = choices.filter(({ id }) => picked.includes(id))
  return (
    <>
      <SectionLabel>{say('Repositories to read')}</SectionLabel>
      <Hint>{help}</Hint>
      <Card style={{ marginHorizontal: space.l, marginTop: space.s }}>
        {shown.map((choice, index) => (
          <View key={choice.id}>
            {index ? <Divider inset={space.l} /> : null}
            <Row>
              <RowLabel title={choice.name} />
              <Button
                size="sm"
                kind="secondary"
                title={say('Remove')}
                accessibilityLabel={say('Remove {0}', { 0: choice.name })}
                disabled={disabled}
                onPress={() => onChange(choice.id, false)}
              />
            </Row>
          </View>
        ))}
        {addable.length ? (
          <>
            {shown.length ? <Divider inset={space.l} /> : null}
            <ChoiceRow
              title={say('Add a repository')}
              value={null}
              options={addable.map((choice) => ({ value: choice.id, label: choice.name }))}
              disabled={disabled}
              onChange={(id) => onChange(String(id), true)}
            />
          </>
        ) : null}
      </Card>
    </>
  )
}
