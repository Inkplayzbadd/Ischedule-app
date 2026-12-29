import React, { useEffect, useRef, useState } from 'react';
import {
  InputAccessoryView,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { BlurView } from 'expo-blur';
import { EVENT_COLORS, colorFor, isHexColor, palette, paletteLight, useTheme } from '../theme';
import {
  applyAccessoryText,
  getAccessoryText,
  setAccessoryColor,
  setAccessoryEditing,
  subscribeAccessory,
} from '../utils/keyboardAccessoryStore';

/**
 * iOS-only keyboard accessory bar pinned to the top of the keyboard.
 * Rendering this accessory at all replaces iOS's predictive-
 * suggestion strip — the spread-out words above the keys — so the
 * keyboard reads like a normal one while typing.
 *
 * The bar carries a live mirror of the focused field: its input
 * shows the field's text, typing in either place updates the other
 * in real time (see keyboardAccessoryStore), and Paste / Copy / Cut
 * operate on that shared text. Every TextInput opts in via
 * inputAccessoryViewID. When the focused field registered a colour
 * context, a row of preset colour dots sits above the bar so the
 * category colour can be picked without dismissing the keyboard.
 * Renders nothing on Android/web (InputAccessoryView is iOS-only).
 */
export const KEYBOARD_DONE_ACCESSORY_ID = 'ischedule-keyboard-done';

export default function KeyboardDoneAccessory() {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const [snapshot, setSnapshot] = useState({
    text: getAccessoryText(),
    maxLength: undefined,
    color: undefined,
    hasColor: false,
  });
  const selectionRef = useRef({ start: 0, end: 0 });

  useEffect(() => subscribeAccessory(setSnapshot), []);

  if (Platform.OS !== 'ios' || !InputAccessoryView) return null;

  const { text, maxLength, color, hasColor } = snapshot;

  const handlePaste = async () => {
    let clip = '';
    try {
      clip = await Clipboard.getStringAsync();
    } catch (e) {
      clip = '';
    }
    if (!clip) return;
    const { start, end } = selectionRef.current;
    const next =
      text.slice(0, start) + clip + text.slice(end);
    selectionRef.current = {
      start: start + clip.length,
      end: start + clip.length,
    };
    applyAccessoryText(next);
  };

  const handleCopy = async () => {
    if (!text) return;
    try {
      await Clipboard.setStringAsync(text);
    } catch (e) {
      // Clipboard unavailable - nothing to copy to.
    }
  };

  const handleCut = async () => {
    await handleCopy();
    selectionRef.current = { start: 0, end: 0 };
    applyAccessoryText('');
  };

  return (
    <InputAccessoryView nativeID={KEYBOARD_DONE_ACCESSORY_ID}>
      <View style={styles.bar}>
        <BlurView
          intensity={70}
          tint="dark"
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        {hasColor ? (
          <View style={styles.colorRow}>
            {EVENT_COLORS.map((item) => {
              const isSelected = color === item.key;
              return (
                <Pressable
                  key={item.key}
                  hitSlop={6}
                  onPress={() => setAccessoryColor(item.key)}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.label} colour`}
                  accessibilityState={{ selected: isSelected }}
                  style={({ pressed }) => [
                    styles.colorDot,
                    { backgroundColor: item.hex },
                    isSelected && styles.colorDotSelected,
                    pressed && styles.colorDotPressed,
                  ]}
                />
              );
            })}
            {isHexColor(color) ? (
              <Pressable
                hitSlop={6}
                onPress={() => setAccessoryColor(color)}
                accessibilityRole="button"
                accessibilityLabel={`Custom colour ${colorFor(color).label}`}
                accessibilityState={{ selected: true }}
                style={({ pressed }) => [
                  styles.colorDot,
                  styles.colorDotSelected,
                  { backgroundColor: color },
                  pressed && styles.colorDotPressed,
                ]}
              />
            ) : null}
          </View>
        ) : null}
        <View style={styles.barRow}>
        <TextInput keyboardAppearance="dark"
          inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
          value={text}
          onChangeText={applyAccessoryText}
          onSelectionChange={(event) => {
            selectionRef.current = event.nativeEvent.selection;
          }}
          onFocus={() => setAccessoryEditing(true)}
          onBlur={() => setAccessoryEditing(false)}
          placeholder="Edit text"
          placeholderTextColor={palette.textFaint}
          style={styles.mirrorInput}
          maxLength={maxLength}
          autoCorrect={false}
          autoCapitalize="none"
          spellCheck={false}
          returnKeyType="done"
          onSubmitEditing={() => Keyboard.dismiss()}
          accessibilityLabel="Edit focused text"
        />
        <Pressable
          hitSlop={8}
          onPress={handlePaste}
          accessibilityRole="button"
          accessibilityLabel="Paste"
        >
          <Text style={styles.action}>Paste</Text>
        </Pressable>
        <Pressable
          hitSlop={8}
          onPress={handleCopy}
          accessibilityRole="button"
          accessibilityLabel="Copy"
        >
          <Text style={styles.action}>Copy</Text>
        </Pressable>
        <Pressable
          hitSlop={8}
          onPress={handleCut}
          accessibilityRole="button"
          accessibilityLabel="Cut"
        >
          <Text style={styles.action}>Cut</Text>
        </Pressable>
        <Pressable
          hitSlop={10}
          onPress={() => Keyboard.dismiss()}
          accessibilityRole="button"
          accessibilityLabel="Done"
        >
          <Text style={styles.done}>Done</Text>
        </Pressable>
        </View>
      </View>
    </InputAccessoryView>
  );
}

// Styled to match iOS's native dark accessory toolbar exactly:
// blurred dark material, hairline top separator, the secondary
// grey fill for the field, system-blue text buttons with a
// semibold Done at the right end.
function createStyles(palette) {
  return StyleSheet.create({
  bar: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: 'rgba(28, 28, 30, 0.55)',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255, 255, 255, 0.15)',
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  // Preset colour dots, shown only while a colour-capable field
  // (a category name field) is focused — the category's colour can
  // be changed right here, without leaving the keyboard.
  colorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 6,
    paddingVertical: 6,
  },
  colorDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  colorDotSelected: {
    borderColor: '#FFFFFF',
  },
  colorDotPressed: {
    opacity: 0.8,
  },
  mirrorInput: {
    flex: 1,
    minWidth: 0,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(120, 120, 128, 0.24)',
    paddingHorizontal: 10,
    fontSize: 15,
    color: palette.text,
  },
  action: {
    color: '#0A84FF',
    fontSize: 16,
    fontWeight: '500',
    paddingHorizontal: 6,
  },
  done: {
    color: '#0A84FF',
    fontSize: 17,
    fontWeight: '600',
    paddingHorizontal: 4,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
