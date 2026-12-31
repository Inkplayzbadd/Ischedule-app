import React, { useRef, useState } from 'react';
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
import { placeCursorAtEnd } from '../utils/textInputCursor';
import useKeyboardHeight, { scrollToFocusedInput } from '../hooks/useKeyboardHeight';
import {
  blurAccessoryTarget,
  dismissKeyboardIfOpen,
  focusAccessoryTarget,
  syncAccessoryColor,
  syncAccessoryFromField,
} from '../utils/keyboardAccessoryStore';
import useRecentColors from '../hooks/useRecentColors';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { DEFAULT_TODO_COLOR, palette, radius, spacing, paletteLight, useTheme } from '../theme';
import { categoryKey } from '../data/todosRepository';
import ColorPicker from './ColorPicker';
import RingCheckmark from './RingCheckmark';
import useSwipeDismiss from '../hooks/useSwipeDismiss';

/**
 * Bottom sheet for adding a task. A task has a title, a category, and a
 * colour; checking it off and deleting it happen from the board itself.
 */
export default function TodoEditor({
  visible,
  initialCategory = '',
  initialColor = DEFAULT_TODO_COLOR,
  initialTodo = null,
  categories = [],
  onClose,
  onSave,
}) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const closePress = useInstantPress(onClose);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [color, setColor] = useState(DEFAULT_TODO_COLOR);
  const [error, setError] = useState('');
  const isEditing = Boolean(initialTodo);
  const { panY, panHandlers, enter } = useSwipeDismiss(onClose, visible);
  const { record: recordColor } = useRecentColors();
  // sw182: live keyboard height + scroll ref so focused fields
  // can scroll clear of the keyboard (see EventEditor).
  const scrollRef = useRef(null);
  const keyboardHeight = useKeyboardHeight();

  // Colour picks from the keyboard bar's dots: same recent-colour
  // memory as the picker's preset taps, plus the bar highlight sync.
  const handleColorPick = (key) => {
    recordColor(key, { immediate: true });
    setColor(key);
    syncAccessoryColor(key);
  };

  // Seed synchronously on open (during render) — an effect seed
  // flashed the previous values for a frame on open.
  const [wasVisible, setWasVisible] = useState(false);
  if (visible && !wasVisible) {
    setWasVisible(true);
    if (initialTodo) {
      setTitle(initialTodo.title || '');
      setCategory(initialTodo.category || '');
      setColor(initialTodo.color || DEFAULT_TODO_COLOR);
    } else {
      setTitle('');
      setCategory(initialCategory || '');
      setColor(initialColor || DEFAULT_TODO_COLOR);
    }
    setError('');
  } else if (!visible && wasVisible) {
    setWasVisible(false);
  }

  const selectCategory = (item) => {
    setCategory(item.category);
    if (item.colorKey) {
      setColor(item.colorKey);
      syncAccessoryColor(item.colorKey);
    }
    if (error) setError('');
  };

  const handleCategoryChange = (text) => {
    setCategory(text);
    if (error) setError('');
    const match = categories.find(
      (item) => categoryKey(item.category) === categoryKey(text),
    );
    if (match?.colorKey) {
      setColor(match.colorKey);
      syncAccessoryColor(match.colorKey);
    }
  };

  const handleSave = () => {
    if (!title.trim()) {
      setError('Give your assignment a title first.');
      return;
    }
    onSave({
      ...(isEditing ? { id: initialTodo.id } : null),
      title: title.trim(),
      category: category.trim() || 'To-do LIST',
      color,
      completed: isEditing ? Boolean(initialTodo.completed) : false,
    });
  };

  return (
    <Modal
      visible={visible}
      animationType="none"
      transparent
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdropWrap}>
        <Pressable
          style={[StyleSheet.absoluteFillObject, styles.backdrop]}
          onPress={() => {
            if (!dismissKeyboardIfOpen()) onClose();
          }}
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.sheetWrap}
          pointerEvents="box-none"
        >
          <Animated.View
            pointerEvents="box-none"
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
                transformOrigin: '50% 100%',
              },
            ]}
          >
          <View
            style={styles.sheet}
          >
            <BlurView intensity={55} tint="dark" style={styles.sheetBlur} pointerEvents="none" />
            <View {...panHandlers} style={styles.handleWrap}>
              <View style={styles.handle} />
            </View>

            <View style={styles.header}>
              <View style={{ flex: 1 }} />
              <Pressable
                {...closePress}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close assignment editor"
                style={({ pressed }) => [
                  styles.iconButton,
                  pressed && styles.iconButtonPressed,
                ]}
              >
                <Ionicons name="close" size={25} color={palette.textDim} />
              </Pressable>
            </View>

            <ScrollView
              ref={scrollRef}
              style={styles.scroll}
              contentContainerStyle={[
                styles.scrollContent,
                { paddingBottom: spacing.lg + keyboardHeight },
              ]}
              keyboardShouldPersistTaps="handled"
              decelerationRate="normal"
              showsVerticalScrollIndicator
              indicatorStyle="white"
            >
              <Text style={styles.label}>Assignment</Text>
              <TextInput keyboardAppearance="dark" inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                value={title}
                onChangeText={(text) => {
                  setTitle(text);
                  if (error) setError('');
                  syncAccessoryFromField(text);
                }}
                onFocus={(event) => {
                  placeCursorAtEnd(event, title);
                  scrollToFocusedInput(scrollRef, event, 'start');
                  focusAccessoryTarget(
                    (text) => {
                      setTitle(text);
                      setError('');
                    },
                    title,
                    120,
                    { color, onColorChange: handleColorPick },
                  );
                }}
                onBlur={blurAccessoryTarget}
                style={[styles.input, error ? styles.inputError : null]}
                returnKeyType="done"
                onSubmitEditing={handleSave}
                maxLength={120}
                autoFocus
              />

              <Text style={styles.label}>Category</Text>
              <TextInput keyboardAppearance="dark" inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                value={category}
                onChangeText={(text) => {
                  handleCategoryChange(text);
                  syncAccessoryFromField(text);
                }}
                onFocus={(event) => {
                  placeCursorAtEnd(event, category);
                  scrollToFocusedInput(scrollRef, event, 'end');
                  focusAccessoryTarget(handleCategoryChange, category, 40, {
                    color,
                    onColorChange: handleColorPick,
                  });
                }}
                onBlur={blurAccessoryTarget}
                placeholder="To-do LIST"
                placeholderTextColor={palette.textFaint}
                style={styles.input}
                returnKeyType="next"
                maxLength={40}
              />

              {categories.length > 0 ? (
                <View style={styles.categoryChips}>
                  {categories.map((item) => {
                    const selected =
                      categoryKey(category) === categoryKey(item.category);
                    return (
                      <Pressable
                        key={item.key}
                        onPress={() => selectCategory(item)}
                        accessibilityRole="button"
                        accessibilityLabel={`Use ${item.category} category`}
                        accessibilityState={{ selected }}
                        style={({ pressed }) => [
                          styles.categoryChip,
                          selected && styles.categoryChipSelected,
                          pressed && styles.categoryChipPressed,
                        ]}
                      >
                        <Text
                          style={[
                            styles.categoryChipText,
                            selected && styles.categoryChipTextSelected,
                          ]}
                          numberOfLines={1}
                        >
                          {item.category}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              <Text style={styles.label}>Color</Text>
              <ColorPicker value={color} onChange={setColor} />

              {error ? (
                <View style={styles.errorRow}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={14}
                    color={palette.danger}
                  />
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              ) : null}
            </ScrollView>

            <View style={styles.footer}>
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                style={({ pressed }) => [
                  styles.secondaryButton,
                  pressed && styles.secondaryButtonPressed,
                ]}
              >
                <Text style={styles.secondaryButtonText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleSave}
                accessibilityRole="button"
                accessibilityLabel={isEditing ? 'Save changes' : 'Add assignment'}
                style={({ pressed }) => [
                  styles.primaryButton,
                  pressed && styles.primaryButtonPressed,
                ]}
              >
                <RingCheckmark
                  mode="play"
                  play={visible}
                  duration={220}
                  size={26}
                  checkSize={20}
                  ringColor={palette.onAccent}
                  checkColor={palette.onAccent}
                />
                <Text style={styles.primaryButtonText}>{isEditing ? 'Save changes' : 'Add assignment'}</Text>
              </Pressable>
            </View>
          </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  backdropWrap: {
    flex: 1,
  },
  // sw179: sibling fill layer behind the sheet (see
  // TodoCategoryCreator/EventEditor) — never an ancestor
  // Pressable, so taps in a TextInput cannot blur the keyboard.
  backdrop: {
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  sheetWrap: {
    flex: 1,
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
    maxHeight: '92%',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.separator,
    backgroundColor: palette.material,
    paddingTop: spacing.sm,
  },
  sheetAnimated: {
    width: '100%',
    maxWidth: 640,
  },
  handleWrap: {
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  handle: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.separator,
    marginBottom: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.md,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.glass,
    overflow: 'hidden',
  },
  iconButtonPressed: {
    backgroundColor: palette.glassStrong,
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.lg,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: palette.textFaint,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  input: {
    borderRadius: radius.md,
    backgroundColor: palette.surface2,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 15,
    color: palette.text,
    userSelect: 'auto',
  },
  inputError: {
  },
  categoryChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  categoryChip: {
    maxWidth: '100%',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: palette.glass,
  },
  categoryChipSelected: {
    backgroundColor: palette.accent,
  },
  categoryChipPressed: {
    opacity: 0.8,
  },
  categoryChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.textDim,
  },
  categoryChipTextSelected: {
    color: palette.onAccent,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: spacing.lg,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: palette.dangerSoft,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: palette.danger,
  },
  footer: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    backgroundColor: palette.sheetGlassSoft,
  },
  secondaryButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: radius.md,
    backgroundColor: palette.glass,
    overflow: 'hidden',
  },
  secondaryButtonPressed: {
    backgroundColor: palette.glassStrong,
  },
  secondaryButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: palette.textDim,
  },
  primaryButton: {
    flex: 1.6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
    borderRadius: radius.md,
    backgroundColor: palette.accent,
    overflow: 'hidden',
  },
  primaryButtonPressed: {
    backgroundColor: palette.accentDeep,
  },
  primaryButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: palette.onAccent,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
