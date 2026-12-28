import { View } from 'react-native'
import { useSay } from '../i18n'
import { ChevronRight, Ellipsis, type LucideIcon } from '../icons'
import { control, font, space, useTheme } from '../theme'
import { SheetOption } from './SheetOptions'
import { T } from './ui'

/**
 * The end of a sheet's short list: how many there are in all, and the way to the page that lists them with its search.
 * A list never unfolds inside the sheet, so the arrow always points to a page.
 */
export function ViewAll({
  total,
  icon = Ellipsis,
  onPress,
}: {
  total: string
  icon?: LucideIcon
  onPress: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  return (
    <SheetOption
      icon={icon}
      title={say('View all')}
      trailing={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
            {total}
          </T>
          <ChevronRight size={control.icon.default} color={c.text2} />
        </View>
      }
      onPress={onPress}
    />
  )
}
