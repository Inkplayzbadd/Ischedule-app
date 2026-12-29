import React, { useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KEYBOARD_DONE_ACCESSORY_ID } from './KeyboardDoneAccessory';
import useInstantPress from '../utils/useInstantPress';
import {
  blurAccessoryTarget,
  dismissKeyboardIfOpen,
  focusAccessoryTarget,
  syncAccessoryFromField,
} from '../utils/keyboardAccessoryStore';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import useSwipeDismiss from '../hooks/useSwipeDismiss';
import { BlurView } from 'expo-blur';
import { colorFor, DEFAULT_TODO_COLOR, palette, radius, spacing, paletteLight, useTheme } from '../theme';

/**
 * Quick-add panel that expands from the bottom blue + button: a row
 * of squircle category chips filled with their category colour (the
 * selected one wears a white outline outside it) with the close X
 * pinned to the right end in the selected category's colour, then an
 * input row with an Add button. Adding keeps the panel open with a
 * cleared input so several assignments can be entered in a row; the
 * X or a tap outside dismisses it.
 */
export default function TodoQuickAdd({ visible, categories = [], onClose, onAdd }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const closePress = useInstantPress(onClose);
  const insets = useSafeAreaInsets();
  const [title, setTitle] = useState('');
  const [selectedKey, setSelectedKey] = useState(null);
  const { panY, panHandlers, enter } = useSwipeDismiss(onClose, visible);

  // Reset synchronously on open (during render) — an effect reset
  // flashed the previous input/selection for a frame on open.
  const [wasVisible, setWasVisible] = useState(false);
  if (visible && !wasVisible) {
    setWasVisible(true);
    setTitle('');
    setSelectedKey(categories.length > 0 ? categories[0].key : null);
  } else if (!visible && wasVisible) {
    setWasVisible(false);
  }

  const selected = categories.find((item) => item.key === selectedKey) || null;
  // The close X takes the selected category's colour, like the
  // chips take their own (blue fallback when nothing is selected).
  const selectedHex = colorFor(
    selected?.colorKey || DEFAULT_TODO_COLOR,
  ).hex;
  const canAdd = Boolean(title.trim());

  const handleAdd = async () => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const color = selected?.colorKey || DEFAULT_TODO_COLOR;
    const ok = await onAdd({
      title: trimmed,
      category: selected ? selected.category : 'To-do LIST',
      color,
      completed: false,
    });
    if (ok !== false) {
      setTitle('');
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="none"
      transparent
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <Pressable
        style={styles.backdrop}
        onPress={() => {
          if (!dismissKeyboardIfOpen()) onClose();
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.sheetWrap}
        >
          <Animated.View
            style={[
              styles.sheetAnimated,
              {
                transform: [
                  {
                    translateY: Animated.add(
                      panY,
                      enter.interpolate({
                        inputRange: [0, 1],
                        outputRange: [24, 0],
                      }),
                    ),
                  },
                  {
                    scale: enter.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.94, 1],
                    }),
                  },
                ],
                opacity: enter.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.5, 1],
                }),
                transformOrigin: '100% 100%',
              },
            ]}
          >
          <Pressable
            style={[styles.sheet, { paddingBottom: spacing.lg + insets.bottom }]}
            onPress={() => dismissKeyboardIfOpen()}
          >
            <BlurView intensity={55} tint="dark" style={styles.sheetBlur} pointerEvents="none" />
            <View {...panHandlers} style={styles.handleWrap}>
              <View style={styles.handle} />
            </View>
            {/* Close X shares the category chips' line, at its right
                end (previously it sat on its own line above them). */}
            <View style={styles.categoryRow}>
              {categories.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipsRow}
                style={styles.chipsScroller}
              >
                {categories.map((item) => {
                  const hex = colorFor(item.colorKey || DEFAULT_TODO_COLOR).hex;
                  const isSelected = selectedKey === item.key;
                  return (
                    <View
                      key={item.key}
                      style={[
                        styles.chipRing,
                        isSelected && styles.chipRingSelected,
                      ]}
                    >
                      <Pressable
                        onPress={() => setSelectedKey(item.key)}
                        accessibilityRole="button"
                        accessibilityLabel={`Add to ${item.category}`}
                        accessibilityState={{ selected: isSelected }}
                        style={({ pressed }) => [
                          styles.chip,
                          { backgroundColor: hex },
                          pressed && styles.chipPressed,
                        ]}
                      >
                        <Text style={styles.chipText} numberOfLines={1}>
                          {item.category}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </ScrollView>
              ) : (
                <View style={styles.chipsSpacer} />
              )}
              <Pressable
                {...closePress}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close quick add"
                style={({ pressed }) => [
                  styles.closeButton,
                  { backgroundColor: selectedHex },
                  pressed && styles.closeButtonPressed,
                ]}
              >
                <Ionicons name="close" size={25} color="#FFFFFF" />
              </Pressable>
            </View>

            <View style={styles.inputRow}>
              <TextInput keyboardAppearance="dark" inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                value={title}
                onChangeText={(text) => {
                  setTitle(text);
                  syncAccessoryFromField(text);
                }}
                onFocus={() => focusAccessoryTarget(setTitle, title, 120)}
                onBlur={blurAccessoryTarget}
                placeholder="New assignment"
                placeholderTextColor={palette.textFaint}
                style={styles.input}
                returnKeyType="done"
                onSubmitEditing={handleAdd}
                maxLength={120}
                autoFocus
              />
              <Pressable
                onPress={handleAdd}
                accessibilityRole="button"
                accessibilityLabel="Add assignment"
                accessibilityState={{ disabled: !canAdd }}
                style={({ pressed }) => [
                  styles.addButton,
                  !canAdd && styles.addButtonDisabled,
                  pressed && styles.addButtonPressed,
                ]}
              >
                <Text style={styles.addButtonText}>Add</Text>
              </Pressable>
            </View>
          </Pressable>
          </Animated.View>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
  },
  sheetWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  sheetBlur: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: palette.material,
  },
  sheet: {
    width: '100%',
    maxWidth: 640,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.separator,
    backgroundColor: palette.material,
    paddingTop: spacing.xs,
    paddingHorizontal: spacing.lg,
  },
  sheetAnimated: {
    width: '100%',
    maxWidth: 640,
  },
  handleWrap: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.separator,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  chipsSpacer: {
    flex: 1,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButtonPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.92 }],
  },
  chipsScroller: {
    flex: 1,
    flexGrow: 0,
  },
  chipsRow: {
    gap: spacing.sm,
    paddingRight: spacing.lg,
  },
  // Squircle chips filled with their category colour; the selected
  // chip wears a white outline just outside the squircle (the ring
  // wrapper keeps its size whether selected or not).
  chipRing: {
    padding: 2,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  chipRingSelected: {
    borderColor: '#FFFFFF',
  },
  chip: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  chipPressed: {
    opacity: 0.8,
  },
  chipText: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: '#FFFFFF',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  input: {
    flex: 1,
    minWidth: 0,
    height: 48,
    borderRadius: radius.lg,
    backgroundColor: '#000000',
    paddingHorizontal: spacing.md,
    fontSize: 15,
    color: palette.text,
    userSelect: 'auto',
  },
  addButton: {
    height: 48,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: palette.accent,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  addButtonDisabled: {
    opacity: 0.45,
  },
  addButtonPressed: {
    backgroundColor: palette.accentDeep,
  },
  addButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: palette.onAccent,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
