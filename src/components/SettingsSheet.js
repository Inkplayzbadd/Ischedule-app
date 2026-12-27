import React from 'react';
import {
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { palette, radius, spacing } from '../theme';
import useSwipeDismiss from '../hooks/useSwipeDismiss';

const OPTIONS = [
  { key: 'schedule', label: 'Schedule', icon: 'calendar-outline' },
  { key: 'todos', label: 'Assignments', icon: 'list-outline' },
];

/**
 * Main settings sheet, opened from the hamburger menu's Settings row.
 * Lets the user choose which screen opens first: Schedule or Assignments.
 * Selecting a row saves the choice for the next launch (the current
 * screen does not change). Dismisses via the close button, tapping
 * outside, or swiping the grab handle down.
 */
export default function SettingsSheet({ visible, startView, onSelect, onClose }) {
  const insets = useSafeAreaInsets();
  const { panY, panHandlers } = useSwipeDismiss(onClose, visible);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Animated.View
          style={[styles.sheetAnimated, { transform: [{ translateY: panY }] }]}
        >
          <Pressable
            style={[styles.sheet, { paddingBottom: spacing.xl + insets.bottom }]}
            onPress={() => {}}
          >
            <View {...panHandlers} style={styles.handleWrap}>
              <View style={styles.handle} />
            </View>

            <View style={styles.header}>
              <Text style={styles.heading}>Settings</Text>
              <Pressable
                onPress={onClose}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close settings"
                style={({ pressed }) => [
                  styles.closeButton,
                  pressed && styles.closeButtonPressed,
                ]}
              >
                <Ionicons name="close" size={20} color={palette.textDim} />
              </Pressable>
            </View>

            <Text style={styles.subheading}>Choose what opens first.</Text>

            <Text style={styles.label}>First screen</Text>
            <View style={styles.optionsCard}>
              {OPTIONS.map((option) => {
                const selected = startView === option.key;
                return (
                  <Pressable
                    key={option.key}
                    onPress={() => onSelect(option.key)}
                    accessibilityRole="button"
                    accessibilityLabel={`Open on ${option.label}`}
                    accessibilityState={{ selected }}
                    style={({ pressed }) => [
                      styles.optionRow,
                      pressed && styles.optionRowPressed,
                    ]}
                  >
                    <Ionicons
                      name={option.icon}
                      size={20}
                      color={selected ? palette.text : palette.textDim}
                    />
                    <Text
                      style={[
                        styles.optionText,
                        selected ? styles.optionTextSelected : null,
                      ]}
                    >
                      {option.label}
                    </Text>
                    <View style={styles.optionCheck}>
                      {selected ? (
                        <Ionicons name="checkmark" size={19} color={palette.accentText} />
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  sheetAnimated: {
    width: '100%',
    maxWidth: 640,
  },
  sheet: {
    width: '100%',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: palette.sheetGlass,
    paddingTop: spacing.sm,
    paddingHorizontal: spacing.xl,
  },
  handleWrap: {
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.borderStrong,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
  },
  heading: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: palette.text,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.glass,
    overflow: 'hidden',
  },
  closeButtonPressed: {
    backgroundColor: palette.glassStrong,
  },
  subheading: {
    fontSize: 13,
    color: palette.textDim,
    marginTop: 2,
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
  optionsCard: {
    borderRadius: radius.lg,
    backgroundColor: palette.surface2,
    overflow: 'hidden',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingHorizontal: spacing.md,
  },
  optionRowPressed: {
    opacity: 0.75,
  },
  optionText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: palette.textDim,
  },
  optionTextSelected: {
    color: palette.text,
  },
  optionCheck: {
    width: 22,
    alignItems: 'flex-end',
  },
});
