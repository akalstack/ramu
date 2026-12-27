import { useEffect, useRef } from 'react'
import { Platform, View } from 'react-native'
import { Stack } from 'expo-router'
import type { SearchBarCommands } from 'react-native-screens'
import { space, useTheme } from '../theme'
import { ListSearch } from './ListSearch'
import { useInDetailPane } from './paneContext'
import type { SheetSearchProps } from './NativeSheet'

/**
 * The app's one search control; sheets supply their own native toolbar.
 * `bottom` (default) is the iOS 26 bottom search bar, for screens whose content is a plain list.
 * `header` is a search button in the navigation bar that expands in place, for screens with their own bottom actions
 * (a commit box, a composer), so the two never stack over each other. Android shows its header search either way.
 * Beside a list on a wide window a screen draws its own header, so this draws its own field there too, where it stands:
 * a native search bar would bring the navigation bar back, empty, over both panes.
 */
export function BottomSearch({
  value,
  onChangeText,
  placeholder,
  label = placeholder,
  onSubmit,
  inputOnly = false,
  placement = 'bottom',
}: SheetSearchProps & { inputOnly?: boolean; placement?: 'bottom' | 'header' }) {
  const { c } = useTheme()
  const inPane = useInDetailPane()
  const search = useRef<SearchBarCommands>(null)
  useEffect(() => {
    search.current?.setText(value)
  }, [value])
  if (!inputOnly && !inPane && Platform.OS !== 'web')
    return (
      <>
        <Stack.SearchBar
          ref={search}
          placeholder={placeholder}
          headerIconColor={c.text}
          textColor={c.text}
          hintTextColor={c.text2}
          tintColor={c.accent}
          autoCapitalize="none"
          hideWhenScrolling={false}
          {...(placement === 'header'
            ? { placement: 'integratedButton' as const, allowToolbarIntegration: false }
            : {})}
          onChangeText={(event) => onChangeText(event.nativeEvent.text)}
          onCancelButtonPress={() => onChangeText('')}
          onClose={() => onChangeText('')}
          onSearchButtonPress={onSubmit}
        />
        {Platform.OS === 'ios' && placement === 'bottom' ? (
          <Stack.Toolbar placement="bottom">
            <Stack.Toolbar.SearchBarSlot />
          </Stack.Toolbar>
        ) : null}
      </>
    )
  // Inside a sheet or a pane (or on the web) there is no navigation bar to hold the native bar, so this draws the app's
  // search field in its place.
  return (
    <View style={{ paddingHorizontal: space.l, paddingVertical: space.s }}>
      <ListSearch
        value={value}
        onChangeText={onChangeText}
        label={label}
        placeholder={placeholder}
        onSubmit={onSubmit}
        style={{ marginHorizontal: 0, marginTop: 0 }}
      />
    </View>
  )
}
