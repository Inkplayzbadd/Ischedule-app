import React from 'react';
import {
  InputAccessoryView,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { palette } from '../theme';

/**
 * iOS-only keyboard accessory: a slim bar pinned to the top of the
 * keyboard with a plain dark-blue "Done" text button at the right
 * (dismisses the keyboard). Rendering this accessory at all replaces
 * iOS's predictive-suggestion strip — the spread-out words above the
 * keys — so the keyboard reads like a normal one while typing.
 * Every TextInput opts in via inputAccessoryViewID. Renders nothing
 * on Android/web.
 */
export const KEYBOARD_DONE_ACCESSORY_ID = 'ischedule-keyboard-done';

export default function KeyboardDoneAccessory() {
  if (Platform.OS !== 'ios' || !InputAccessoryView) return null;
  return (
    <InputAccessoryView nativeID={KEYBOARD_DONE_ACCESSORY_ID}>
      <View style={styles.bar}>
        <Pressable
          hitSlop={10}
          onPress={() => Keyboard.dismiss()}
          accessibilityRole="button"
          accessibilityLabel="Done"
        >
          <Text style={styles.done}>Done</Text>
        </Pressable>
      </View>
    </InputAccessoryView>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 9,
    backgroundColor: '#1C1C1E',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.separator,
  },
  done: {
    color: palette.accent,
    fontSize: 17,
    fontWeight: '600',
  },
});
