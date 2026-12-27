import React, { useEffect, useState } from 'react';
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
import { Ionicons } from '@expo/vector-icons';
import { DEFAULT_TODO_COLOR, palette, radius, spacing } from '../theme';
import { categoryKey } from '../data/todosRepository';
import ColorPicker from './ColorPicker';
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
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [color, setColor] = useState(DEFAULT_TODO_COLOR);
  const [error, setError] = useState('');
  const isEditing = Boolean(initialTodo);
  const { panY, panHandlers, enter } = useSwipeDismiss(onClose, visible);

  useEffect(() => {
    if (!visible) return;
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
  }, [visible, initialCategory, initialColor, initialTodo]);

  const selectCategory = (item) => {
    setCategory(item.category);
    if (item.colorKey) setColor(item.colorKey);
    if (error) setError('');
  };

  const handleCategoryChange = (text) => {
    setCategory(text);
    if (error) setError('');
    const match = categories.find(
      (item) => categoryKey(item.category) === categoryKey(text),
    );
    if (match?.colorKey) setColor(match.colorKey);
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
      animationType="slide"
      transparent
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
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
                transformOrigin: '50% 100%',
              },
            ]}
          >
          <Pressable style={styles.sheet} onPress={() => {}}>
            <View {...panHandlers} style={styles.handleWrap}>
              <View style={styles.handle} />
            </View>

            <View style={styles.header}>
              <View style={{ flex: 1 }}>
                <Text style={styles.heading}>{isEditing ? 'Edit assignment' : 'New assignment'}</Text>
                <Text style={styles.subheading}>
                  {isEditing ? 'Update it, then save your changes.' : 'Group it, colour it, then check it off when it’s done.'}
                </Text>
              </View>
              <Pressable
                onPress={onClose}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close assignment editor"
                style={({ pressed }) => [
                  styles.iconButton,
                  pressed && styles.iconButtonPressed,
                ]}
              >
                <Ionicons name="close" size={20} color={palette.textDim} />
              </Pressable>
            </View>

            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.label}>Assignment</Text>
              <TextInput
                value={title}
                onChangeText={(text) => {
                  setTitle(text);
                  if (error) setError('');
                }}
                placeholder="Buy milk, finish slides, call the dentist…"
                placeholderTextColor={palette.textFaint}
                style={[styles.input, error ? styles.inputError : null]}
                returnKeyType="done"
                onSubmitEditing={handleSave}
                maxLength={120}
                autoFocus
              />

              <Text style={styles.label}>Category</Text>
              <TextInput
                value={category}
                onChangeText={handleCategoryChange}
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
                <Ionicons name="checkmark" size={16} color={palette.onAccent} />
                <Text style={styles.primaryButtonText}>{isEditing ? 'Save changes' : 'Add assignment'}</Text>
              </Pressable>
            </View>
          </Pressable>
          </Animated.View>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  sheetWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    maxWidth: 640,
    maxHeight: '92%',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: palette.sheetGlass,
    paddingTop: spacing.sm,
  },
  sheetAnimated: {
    width: '100%',
    maxWidth: 640,
  },
  handleWrap: {
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  handle: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.borderStrong,
    marginBottom: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.md,
  },
  heading: {
    fontSize: 20,
    fontWeight: '700',
    color: palette.text,
    letterSpacing: -0.3,
  },
  subheading: {
    fontSize: 13,
    color: palette.textDim,
    marginTop: 2,
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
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
    paddingHorizontal: 13,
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
    gap: 6,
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
    paddingVertical: 14,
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
    paddingVertical: 14,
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
